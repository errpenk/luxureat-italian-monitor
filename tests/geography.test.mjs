import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupGeography,visitPercentage,formatVisitShare} from '../geo.js';

test('Other contains countries below 1%, while exact-1% and Unknown remain separate',()=>{
  const rows=[
    {region:'Major',iso3:'AAA',records:970,pageviews:1940,uniqueIps:100},
    {region:'Threshold',iso3:'BBB',records:10,pageviews:40,uniqueIps:4},
    {region:'Small A',iso3:'CCC',records:8,pageviews:20,uniqueIps:3},
    {region:'Small B',iso3:'DDD',records:9,pageviews:30,uniqueIps:5},
    {region:'Unknown',iso3:null,records:3,pageviews:6,uniqueIps:1}
  ];
  const {minor,visible,detailed}=groupGeography(rows,1000);
  assert.deepEqual(minor.map(r=>r.region),['Small B','Small A']);
  assert.deepEqual(visible.map(r=>r.region),['Major','Threshold','Unknown','Other']);
  const other=visible.at(-1);
  assert.equal(other.records,17);
  assert.equal(other.pageviews,50);
  assert.equal(other.uniqueIps,8);
  assert.ok(Math.abs(other.percentage-1.7)<1e-10);
  assert.equal(detailed.length,rows.length);
  assert.equal(rows.some(r=>r.region==='Other'),false);
});

test('zero visits do not produce invalid percentages or an unnecessary Other row',()=>{
  assert.deepEqual(groupGeography([],0),{detailed:[],minor:[],visible:[]});
  assert.equal(groupGeography([{region:'Unknown',records:0,pageviews:0,uniqueIps:0}],0).visible[0].percentage,0);
});

test('the card and Quota visite display identical rounding',()=>{
  const {visible}=groupGeography([{region:'China',iso3:'CHN',records:53}],84);
  const caption=formatVisitShare(visitPercentage(53,84));
  assert.equal(caption,'63.1%');
  assert.equal(caption,formatVisitShare(visible[0].percentage));
});
