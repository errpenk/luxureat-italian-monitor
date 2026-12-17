import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {fixture} from './fixture.mjs';

async function dashboard(t, saved = []) {
  const elements = new Map();
  function element() {
    return {
      value:'', hidden:true, classList:{toggle(){}},
      addEventListener(name,fn){ this[name]=fn; },
      append(){}, replaceChildren(){}, querySelector(){return element();},
      setAttribute(){}, createTHead:element, createTBody:element, insertRow:element, insertCell:element
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  }
  const store = new Map([['luxureat-monitor-auth','1'], ...saved]);
  const globals = {
    document:{...element(),getElementById:get,createElement:element},
    window:{...element(),Plotly:{react:async()=>{}}},
    localStorage:{getItem:()=>null},
    sessionStorage:{getItem:key=>store.get(key)??null,setItem:(key,v)=>store.set(key,v),removeItem:key=>store.delete(key)}
  };
  globals.Plotly = globals.window.Plotly;
  for (const [key,value] of Object.entries(globals)) {
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>original ? Object.defineProperty(globalThis,key,original) : delete globalThis[key]);
  }
  const requests=[];
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse(fixture().updatedAt)});
  t.mock.method(globalThis,'fetch',(url,{signal})=>new Promise((resolve,reject)=>{
    requests.push({url,signal,resolve,reject});
    signal.addEventListener('abort',()=>reject(signal.reason));
  }));
  await import('../app.js?'+encodeURIComponent(t.name));
  return {
    get,requests,store,
    submit:()=>get('sync-form').submit({preventDefault(){}}),
    tick:async ms=>{t.mock.timers.tick(ms);await flush();},
    respond:async (data,status=200)=>{
      requests.at(-1).resolve({ok:status===200,status,json:async()=>data});
      await flush();
    },
    status:()=>get('sync-status').textContent
  };
}

test('unlocked dashboard fetches immediately, ignores duplicate submits and polls every minute',async t=>{
  const d=await dashboard(t);
  assert.equal(d.get('dashboard').hidden,false);
  assert.equal(d.requests[0].url,'https://luxureat.cn/wp-json/luxureat-monitor/v1/snapshot');
  assert.equal(d.get('monitor-link').value,'https://luxureat.cn/wp-admin/admin.php?page=baiduseo#/monitor');
  assert.equal(d.get('sync-submit').disabled,true);
  d.submit(); window.online();
  assert.equal(d.requests.length,1);
  assert.equal(d.requests[0].signal.aborted,false);
  await d.respond(fixture());
  assert.match(d.status(),/Dati aggiornati/);
  assert.equal(d.get('sync-submit').disabled,false);
  await d.tick(59999);
  assert.equal(d.requests.length,1);
  await d.tick(1);
  assert.equal(d.requests.length,2);
  await d.respond(fixture());
  assert.match(d.status(),/cache.*3 secondi/);
  await d.tick(3000);
  assert.equal(d.requests.length,3);
  await d.respond({...fixture(),updatedAt:new Date().toISOString()});
  assert.match(d.status(),/Dati aggiornati/);
});

test('temporary errors retain the report and use 3/10/30 second backoff before regular polling',async t=>{
  const d=await dashboard(t);
  await d.respond(fixture());
  const stamp=d.get('data-updated').textContent;
  assert.ok(stamp);
  d.submit();
  for (const seconds of [3,10,30,60]) {
    const count=d.requests.length;
    await d.respond(null,503);
    assert.match(d.status(),new RegExp('tra '+seconds+' secondi'));
    assert.equal(d.get('data-updated').textContent,stamp);
    assert.equal(d.get('today-pv').textContent,0);
    await d.tick(seconds*1000-1);
    assert.equal(d.requests.length,count);
    await d.tick(1);
    assert.equal(d.requests.length,count+1);
  }
  await d.respond({...fixture(),updatedAt:new Date().toISOString()});
  assert.match(d.status(),/Dati aggiornati/);
  d.submit();
  await d.respond(fixture());
  assert.match(d.status(),/cache/);
  assert.notEqual(d.get('data-updated').textContent,stamp);
});

test('timeout, connectivity recovery and permission denial never leave duplicate timers',async t=>{
  const d=await dashboard(t);
  await d.tick(20000);
  assert.equal(d.requests[0].signal.aborted,true);
  assert.match(d.status(),/Tempo.*3 secondi/);
  window.online();
  await d.respond(null,403);
  assert.match(d.status(),/60 secondi/);
  await d.tick(59999);
  assert.equal(d.requests.length,2);
  await d.tick(1);
  assert.equal(d.requests.length,3);
});

test('reload restores the validated report before the network responds, including on failure',async t=>{
  const {validateSnapshot}=await import('../sync-client.mjs');
  const data=fixture();
  data.updatedAt=new Date(Date.parse(data.updatedAt)-600000).toISOString();
  const saved=[['luxureat-monitor-snapshot-v1',JSON.stringify(validateSnapshot(data))]];
  const d=await dashboard(t,saved);
  assert.match(d.status(),/in corso.*cache/);
  assert.equal(d.get('today-pv').textContent,0);
  assert.match(d.get('daily-chart').innerHTML,/24 ore/);
  d.requests[0].reject(new TypeError('offline'));
  await flush();
  assert.match(d.status(),/ultimi dati.*3 secondi/);
  assert.equal(d.get('data-updated').hidden,false);
  window.online();
  await d.respond(fixture());
  assert.match(d.status(),/Dati aggiornati/);
  await d.tick(3000);
  assert.equal(d.requests.length,2);
});
