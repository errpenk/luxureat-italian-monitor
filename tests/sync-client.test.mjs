import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MONITOR_LINK,recentSummary,resolveMonitorLink,snapshotUrl,validateSnapshot} from '../sync-client.mjs';
function fixture() {
  const series = size => Array.from({length:3},(_,i)=>({label:['Oggi','Ieri','Prima'][i],labels:Array.from({length:size},(_,i)=>String(i)),values:Array(size).fill(0),total:0}));
  const summary={weekVisits:0,weekChina:{visits:0},monthPvEstimated:false,monthVisits:0,monthChina:{visits:0},totalPv:0,totalVisits:0,totalChinaVisits:0,totalFrom:null};
  for (const period of ['today','yesterday','week','month']) for (const metric of ['Pv','Uv','Ips']) summary[period+metric]=0;
  return {schemaVersion:1,timezone:'Asia/Shanghai',updatedAt:'2026-12-12T10:00:00Z',summary,pages:[],monthlyGeo:[],geo:[],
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
  data=fixture(); data.summary.monthPv=5; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.weeklySeries[0].total=12; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.summary.monthPvEstimated=true; assert.throws(()=>validateSnapshot(data));
  data=fixture(); data.summary.todayPv=5; assert.throws(()=>validateSnapshot(data));
});
test('the accepted payload excludes raw identifiers and untrusted colors',()=>{
  const data=fixture(); data.ip='192.0.2.10'; data.cookie='private'; data.dailySeries[0].color='red; background:url(evil)';
  Object.assign(data.summary,{monthPv:3,monthVisits:2,totalPv:3,totalVisits:2,totalFrom:'2026-12-01 01:00:00'});
  data.monthlyGeo=[{region:'Unknown',iso3:null,records:2,pageviews:3,newVisitors:1,uniqueIps:1,ip:'192.0.2.10'}];
  Object.assign(data.geoMeta,{records:2,pageviews:3,uniqueIps:1});
  data.geo=data.monthlyGeo;
  const safe=validateSnapshot(data);
  assert.equal(JSON.stringify(safe).includes('192.0.2.10'),false);
  assert.equal('cookie' in safe,false);
  assert.equal(safe.dailySeries[0].color,'#7c301e');
});
test('monthly geography, retained records and cumulative totals have distinct scopes',()=>{
  const data = fixture();
  Object.assign(data.summary,{monthPv:100,monthVisits:10,monthChina:{visits:6},totalPv:210,
    totalVisits:30,totalChinaVisits:12,totalFrom:'2026-11-16 23:42:18'});
  data.monthlyGeo=[
    {region:'China',iso3:'CHN',records:6,pageviews:10,newVisitors:1,uniqueIps:2},
    {region:'Unknown',iso3:null,records:4,pageviews:90,newVisitors:1,uniqueIps:2}
  ];
  data.totalGeo=[
    {region:'China',iso3:'CHN',records:12,pageviews:20,newVisitors:1,uniqueIps:null},
    {region:'Unknown',iso3:null,records:18,pageviews:190,newVisitors:1,uniqueIps:null}
  ];
  data.updatedAt='2026-11-30T16:30:00Z';
  const {totalGeo,totalGeoMeta}=validateSnapshot(data);
  assert.equal(totalGeoMeta.scope,'total');
  assert.equal(totalGeoMeta.from, data.summary.totalFrom);
  assert.equal(totalGeoMeta.uniqueIps,null);
  assert.equal(totalGeo[0].pageviews,20);
  data.totalGeo[0].records=13;
  assert.throws(()=>validateSnapshot(data));
  data.totalGeo[0].records=12;
  const {summary,geoMeta,geo}=validateSnapshot(data);
  assert.equal(geoMeta.from,'2026-12-01');
  assert.equal(geoMeta.to,'2026-12-01');
  assert.equal(summary.monthChinaVisits,geo[0].records);
  assert.equal(summary.monthVisits,geoMeta.records);
  assert.equal(summary.totalPv,210);
  assert.equal(summary.totalVisits,30);
  assert.equal(summary.totalChinaVisits,12);
  assert.deepEqual(recentSummary({summary,updatedAt:data.updatedAt},Date.parse(data.updatedAt)).summary,summary);
  data.monthlyGeo[0].iso3='ITA';
  assert.throws(()=>validateSnapshot(data));
  data.monthlyGeo[0].iso3='CHN';
  data.summary.totalPv=99;
  assert.throws(()=>validateSnapshot(data));
});
test('only recent same-day Beijing summaries can be displayed during a live refresh',()=>{
  const data=validateSnapshot(fixture());
  const time=Date.parse(data.updatedAt);
  assert.equal(recentSummary({...data,summary:{...data.summary,totalChinaVisits:1}},time),null);
  assert.deepEqual(recentSummary(data,time+299999),{updatedAt:data.updatedAt,summary:data.summary});
  assert.equal(recentSummary(data,time+300000),null);
  assert.equal(recentSummary(data,time-1),null);
  data.updatedAt='2026-12-31T15:59:59Z';
  assert.equal(recentSummary(data,Date.parse(data.updatedAt)+1000),null);
});

test('weekly caption uses weekly visits and survives a summary cache round trip',()=>{
  const data=fixture();
  Object.assign(data.summary,{weekPv:12,weekVisits:7,weekChina:{visits:3,pv:6}});
  data.weeklySeries[0].values[0]=data.weeklySeries[0].total=12;
  const snapshot=validateSnapshot(data);
  assert.equal(snapshot.summary.weekChinaVisits,3);
  assert.equal(snapshot.summary.weekVisits,7);
  assert.deepEqual(recentSummary(snapshot,Date.parse(data.updatedAt)).summary,snapshot.summary);
  data.summary.weekChina.visits=8;
  assert.throws(()=>validateSnapshot(data));
  delete data.summary.weekChina;
  assert.throws(()=>validateSnapshot(data));
});
