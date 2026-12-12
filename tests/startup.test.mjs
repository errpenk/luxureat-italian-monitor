import {test} from 'node:test';
import assert from 'node:assert/strict';

test('an unlocked dashboard immediately fetches live data without a saved source or a submit',async t=>{
  const elements=new Map();
  const getElement=id=>{
    if(!elements.has(id))elements.set(id,{value:'',hidden:true,addEventListener(){},classList:{toggle(){}}});
    return elements.get(id);
  };
  const original=new Map();
  for (const key of ['document','localStorage','sessionStorage']) original.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  globalThis.document={getElementById:getElement,addEventListener(){}};
  globalThis.localStorage={getItem:()=>null};
  globalThis.sessionStorage={getItem:key=>key==='luxureat-monitor-auth'?'1':null};
  t.after(()=>{
    for (const [key,descriptor] of original) {
      if(descriptor)Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];
    }
  });
  const requests=[];
  t.mock.method(globalThis,'fetch',url=>{requests.push(url);return new Promise(()=>{});});
  const intervals=[];
  t.mock.method(globalThis,'setInterval',(_fn,ms)=>{intervals.push(ms);return 1;});
  t.mock.method(globalThis,'clearInterval',()=>{});
  await import('../app.js');
  assert.equal(getElement('dashboard').hidden,false);
  assert.deepEqual(requests,['https://luxureat.cn/wp-json/luxureat-monitor/v1/snapshot']);
  assert.equal(getElement('monitor-link').value,'https://luxureat.cn/wp-admin/admin.php?page=baiduseo#/monitor');
  assert.deepEqual(intervals,[300000]);
});
