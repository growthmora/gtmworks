import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { planBoardServer } from '../addons/plan-board/app.mjs';

// #3418: Settings › Your account's Plan board part reads a person's own Plan board choices through the gate and writes them
// with the Add-on's own PUT. The Add-on's side, without its database: the read answers the four choices the part draws,
// for every Role a person may hold (a Viewer's choices are their own too), and for the person the gate names alone.
const key=randomBytes(32).toString('hex');
let port;
const person='20000000-0000-0000-0000-000000000003', company='10000000-0000-0000-0000-000000000001';
const gate=(over={})=>Object.fromEntries(Object.entries({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'contributor',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs/plan/addon',...over}).filter(([,value])=>value!==undefined));
const asked=[];
const store={
 watch:()=>()=>{},
 settings:async by=>{ asked.push(['settings',by.person,by.company,by.role]); return {colourBlind:true,shortcuts:false,layout:{split:true},aiActs:false,aiAgent:null}; },
 changeSettings:async(by,body)=>{ asked.push(['changeSettings',by.person,body]); return {colourBlind:false,shortcuts:false,aiActs:false,aiAgent:null}; },
};
let addon;
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ addon?.closeAllConnections(); addon?.close(); });
const ask=(path,headers,init={})=>fetch(`http://127.0.0.1:${port}${path}`,{headers,...init});

test('a person reads their own Plan board choices, a Viewer too, with none of the page\'s own state (#3418)',async()=>{
 for(const role of ['contributor','viewer']) {
  asked.length=0;
  const read=await ask('/api/me/settings',gate({'x-gtmworks-role':role}));
  assert.equal(read.status,200,role);
  assert.deepEqual(await read.json(),{colourBlind:true,shortcuts:false,aiActs:false,aiAgent:null},role);
  assert.deepEqual(asked,[['settings',person,company,role]],role);
 }
});

test('a request that did not come through the gate reads nobody\'s choices (#3418)',async()=>{
 asked.length=0;
 const read=await ask('/api/me/settings',gate({'x-gtmworks-gate':'not-the-key'}));
 assert.notEqual(read.status,200);
 assert.deepEqual(asked,[]);
});

test('the same address writes a choice with the Add-on\'s own PUT (#3418)',async()=>{
 asked.length=0;
 const saved=await ask('/api/me/settings',{...gate(),'content-type':'application/json'},{method:'PUT',body:JSON.stringify({colourBlind:false})});
 assert.equal(saved.status,200);
 assert.deepEqual(asked,[['changeSettings',person,{colourBlind:false}]]);
});

// #3462: a write names the person its page was drawn for. A tab left open while someone else signed in on the browser
// sends the earlier person: the Add-on refuses it (409) and keeps nobody's choice; the person signed in keeps theirs.
test('a choice sent for another person than the one signed in is refused and nothing is kept (#3462)',async()=>{
 asked.length=0;
 const other='20000000-0000-0000-0000-000000000009';
 const refused=await ask('/api/me/settings',{...gate(),'content-type':'application/json'},{method:'PUT',body:JSON.stringify({person:other,colourBlind:true})});
 assert.equal(refused.status,409);
 assert.deepEqual(await refused.json(),{error:'settingsOtherPerson'});
 assert.deepEqual(asked,[]);
 const kept=await ask('/api/me/settings',{...gate(),'content-type':'application/json'},{method:'PUT',body:JSON.stringify({person,colourBlind:true})});
 assert.equal(kept.status,200);
 assert.deepEqual(asked,[['changeSettings',person,{colourBlind:true}]]);
});
