import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MONITOR_LINK,chinaShares,highestChinaShare,recentSummary,resolveMonitorLink,snapshotUrl,validateSnapshot} from '../sync-client.mjs';
function fixture() {
  const series = size => Array.from({length:3},(_,i)=>({label:['Oggi','Ieri','Prima'][i],labels:Array.from({length:size},(_,i)=>String(i)),values:Array(size).fill(0),total:0}));
  const summary={monthPvEstimated:false};
  for (const period of ['today','yesterday','week','month']) for (const metric of ['Pv','Uv','Ips']) summary[period+metric]=0;
  return {schemaVersion:1,timezone:'Asia/Shanghai',updatedAt:'2026-12-12T10:00:00Z',summary,pages:[],geo:[],
    dailySeries:series(24),weeklySeries:series(7),geoMeta:{from:null,to:null,scope:'retained',records:0,pageviews:0,uniqueIps:0,excludedIpCount:0,databaseBuild:'2026-12-01'}};
}
test('only the exact WordPress monitor origin and page can be connected',()=>{
  assert.equal(snapshotUrl('https://luxureat.cn/wp-admin/admin.php?page=baiduseo#/monitor'),'https://luxureat.cn/wp-json/luxureat-monitor/v1/snapshot');
  for(const url of ['http://luxureat.cn/wp-admin/admin.php?page=baiduseo','https://luxureat.cn.evil.test/wp-admin/admin.php?page=baiduseo','https://luxureat.cn@evil.test/wp-admin/admin.php?page=baiduseo','https://luxureat.cn/wp-admin/admin.php?page=users','https://luxureat.cn:444/wp-admin/admin.php?page=baiduseo']) assert.throws(()=>snapshotUrl(url));
});
test('empty data is a valid zero-traffic snapshot',()=>{
  assert.deepEqual(validateSnapshot(fixture()).geo,[]);
});
test('new browsers and obsolete stored links use the configured live WordPress source',()=>{
  for (const value of [undefined,null,'','https://invalid.test/']) assert.equal(resolveMonitorLink(value),DEFAULT_MONITOR_LINK);
  const saved='https://luxureat.cn/wp-admin/admin.php?page=baiduseo';
  assert.equal(resolveMonitorLink(saved),saved);
});
test('partial, inconsistent, and estimated data are rejected',()=>{
  let data=fixture(); data.summary.todayPv=-1; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.dailySeries[0].values.pop(); assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.geoMeta.pageviews=5; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.weeklySeries[0].total=12; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.summary.monthPvEstimated=true; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.summary.todayPv=5; assert.throws(()=>validateSnapshot(data));
});
test('the accepted payload excludes raw identifiers and untrusted colors',()=>{
  const data=fixture(); data.ip='192.0.2.10'; data.cookie='private'; data.dailySeries[0].color='red; background:url(evil)';
  data.geo=[{region:'Unknown',iso3:null,records:2,pageviews:3,newVisitors:1,uniqueIps:1,ip:'192.0.2.10'}];
  Object.assign(data.geoMeta,{records:2,pageviews:3,uniqueIps:1});
  const safe=validateSnapshot(data);
  assert.equal(JSON.stringify(safe).includes('192.0.2.10'),false);
  assert.equal('cookie' in safe,false);
  assert.equal(safe.dailySeries[0].color,'#7c301e');
});
test('China shares use each corresponding monthly count, with Italian decimal commas',()=>{
  const data = fixture();
  Object.assign(data.summary,{monthPv:200,monthUv:80,monthIps:40,monthChina:{pv:50,uv:35,ips:20,ip:'private'}});
  const summary=validateSnapshot(data).summary;
  assert.deepEqual(chinaShares(summary).map(x=>x.share),['25,0%','43,8%','50,0%']);
  assert.equal('ip' in summary.monthChina,false);
  data.summary.monthChina.uv=81;
  assert.throws(()=>validateSnapshot(data));
});
test('missing China data and zero denominators never produce a misleading percentage',()=>{
  const data=fixture();
  assert.deepEqual(chinaShares(validateSnapshot(data).summary),[]);
  data.summary.monthChina={pv:0,uv:0,ips:0};
  assert.deepEqual(chinaShares(validateSnapshot(data).summary).map(x=>x.share),['—','—','—']);
  data.summary.monthPv=1;
  assert.equal(chinaShares(validateSnapshot(data).summary)[0].share,'0,0%');
});
test('China selects the largest unrounded share independently for each period',()=>{
  const data = fixture();
  Object.assign(data.summary,{
    monthPv:200,monthUv:80,monthIps:40,monthChina:{pv:50,uv:35,ips:20,ip:'private'},
    todayUv:30,todayIps:28,todayVisits:35,todayChina:{pv:0,uv:15,ips:12,visits:20},
    weekUv:8,weekIps:4,weekChina:{pv:0,uv:5,ips:2}
  });
  const summary=validateSnapshot(data).summary;
  assert.equal(highestChinaShare(summary,'yesterday'),null);
  assert.equal(highestChinaShare(summary,'month').share,'50,0%');
  assert.equal(highestChinaShare(summary,'today').share,'57,1%');
  assert.equal(highestChinaShare(summary,'today').label,'delle visite');
  assert.equal(highestChinaShare(summary,'week').label,'dei visitatori unici');
  assert.equal('ip' in summary.monthChina,false);
  data.summary.monthChina.uv=81;
  assert.throws(()=>validateSnapshot(data));
});
test('zero denominators are skipped and rounding happens after selection',()=>{
  const summary = {todayPv:10000,todayUv:5000,todayIps:0,todayVisits:0,
    todayChina:{pv:5001,uv:2500,ips:0,visits:0}};
  assert.equal(highestChinaShare(summary,'today').label,'delle pagine viste');
  assert.equal(highestChinaShare(summary,'today').share,'50,0%');
  summary.todayPv=summary.todayUv=0;
  summary.todayChina.pv=summary.todayChina.uv=0;
  assert.equal(highestChinaShare(summary,'today'),null);
});
test('only recent same-day Beijing summaries can be displayed during a live refresh',()=>{
  const data=fixture();
  const time=Date.parse(data.updatedAt);
  assert.deepEqual(recentSummary(data,time+299999),{updatedAt:data.updatedAt,summary:data.summary});
  assert.equal(recentSummary(data,time+300000),null);
  assert.equal(recentSummary(data,time-1),null);
  data.updatedAt='2026-12-31T15:59:59Z';
  assert.equal(recentSummary(data,Date.parse(data.updatedAt)+1000),null);
});
