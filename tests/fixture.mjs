export function fixture() {
  const series = size => Array.from({length:3},(_,i)=>({label:['Oggi','Ieri','Prima'][i],labels:Array.from({length:size},(_,i)=>String(i)),values:Array(size).fill(0),total:0}));
  const summary={weekVisits:0,weekChina:{visits:0},monthPvEstimated:false,monthVisits:0,monthChina:{visits:0},totalPv:0,totalVisits:0,totalChinaVisits:0,totalFrom:null};
  for (const period of ['today','yesterday','week','month']) for (const metric of ['Pv','Uv','Ips']) summary[period+metric]=0;
  return {schemaVersion:1,timezone:'Asia/Shanghai',updatedAt:'2026-12-12T10:00:00Z',summary,pages:[],monthlyGeo:[],geo:[],
    dailySeries:series(24),weeklySeries:series(7),geoMeta:{from:null,to:null,scope:'retained',records:0,pageviews:0,uniqueIps:0,excludedIpCount:0,databaseBuild:'2026-12-01'}};
}
