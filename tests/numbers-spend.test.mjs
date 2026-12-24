import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing, withNoEngine } from './engine-records.mjs';
import * as spend from '../lib/numbers-spend.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import { crossSiteWrite } from '../lib/app-origin.mjs';
import { isUuid } from '../lib/uuid.mjs';
import { knownZone } from '../lib/time-zone.mjs';
import { moneyDigits, parsePeriod } from '../lib/numbers.mjs';

// #4198: the two routes Numbers asks for the ad spend and the ad accounts, asked directly, with the real permission table,
// over the Hermes wire fake: who is given money, whose profiles the Engine is asked through, and what each answer becomes.
// What the plugin does with the ask is plugin-ad-spend.test.mjs's.
const require=createRequire(import.meta.url);
const server=require('next/server');
const one='10000000-0000-4000-8000-000000004198',two='20000000-0000-4000-8000-000000004198';
const hex=(/** @type {string} */ id)=>id.replaceAll('-','');
const people={owner:'30000000-0000-4000-8000-000000000001',manager:'30000000-0000-4000-8000-000000000002',contributor:'30000000-0000-4000-8000-000000000003',viewer:'30000000-0000-4000-8000-000000000004'};
const profiles={[one]:[`co-${hex(one)}`,`ag-${'1'.repeat(32)}`],[two]:[`co-${hex(two)}`,`ag-${'2'.repeat(32)}`]};
const period=(since,until,value)=>({since,until,state:'read',at:1766455200.5,spend:[{currency:'EGP',value}]});
const answered=value=>({state:'read',app:'meta-ads',current:period('2026-12-16','2026-12-22',value),previous:period('2026-12-09','2026-12-15','100')});
const fakes={[one]:await engineServing(one),[two]:await engineServing(two)};
after(async()=>{ for(const fake of Object.values(fakes)) await fake.close(); });
const accounts={state:'read',partial:false,picked:['1'],accounts:[{id:'1',name:'Shop',business:'Example',currency:'EGP',usable:true,reason:null}]};
for(const [company,value] of [[one,'1234.56'],[two,'9']]) fakes[company].settings.adAnswers={'/gtmworks/ad-spend':()=>answered(value),'/gtmworks/ad-accounts':()=>accounts,'/gtmworks/ad-accounts/pick':()=>({state:'saved'})};

/** The route as this person's session asks it: a Member of both Companies in the one Role. */
function load(name,role) {
 const db={auth:{getUser:async()=>({data:{user:role?{id:people[role]}:null}})},
  rpc:async(fn,{c}={})=>fn==='company_engine_target'?{data:[{profile:profiles[c][0],profiles:profiles[c]}],error:null}:{data:null,error:{message:fn}},
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{role},error:null})}; return chain; }};
 const imports={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/numbers-spend.mjs':spend,'@/lib/numbers.mjs':{parsePeriod},'@/lib/uuid.mjs':{isUuid},'@/lib/time-zone.mjs':{knownZone},'@/lib/app-origin.mjs':{crossSiteWrite}};
 const {outputText}=ts.transpileModule(readFileSync(`app/api/numbers/${name}/route.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext}});
 const exports={}; runInNewContext(outputText,{exports,require:asked=>imports[asked],JSON}); return exports;
}
const get=async(name,role,company=one,more='')=>{ const said=await load(name,role).GET(new server.NextRequest(`http://app.test/api/numbers/${name}?company=${company}${more}`)); return [said.status,await said.json()]; };
const post=async(role,body,headers={'Content-Type':'application/json'})=>{ const said=await load('accounts',role).POST(new server.NextRequest('http://app.test/api/numbers/accounts',{method:'POST',headers,body:JSON.stringify(body)})); return [said.status,await said.json()]; };
const asked=company=>fakes[company].settings.adAsked;

test('a Contributor and a Viewer are refused the spend and the accounts, and the Engine is not asked',async()=>{
 for(const role of ['contributor','viewer']) {
  assert.deepEqual(await get('spend',role),[403,{error:'numbersNotAllowed'}],role);
  assert.deepEqual(await get('accounts',role),[403,{error:'numbersNotAllowed'}],role);
  assert.deepEqual(await post(role,{company:one,accounts:['1']}),[403,{error:'numbersNotAllowed'}],role);
 }
 assert.deepEqual(await get('spend',null),[401,{error:'numbersNotAllowed'}]);
 assert.equal(asked(one).length,0);
});

test('an Administrator and a Manager are given the spend of both periods; only an Administrator the accounts',async()=>{
 for(const role of ['owner','manager']) {
  const [status,body]=await get('spend',role);
  assert.equal(status,200);
  assert.deepEqual(body,{state:'read',current:period('2026-12-16','2026-12-22','1234.56'),previous:period('2026-12-09','2026-12-15','100')});
 }
 assert.deepEqual(await get('accounts','manager'),[403,{error:'numbersNotAllowed'}]);
 assert.deepEqual(await post('manager',{company:one,accounts:['1']}),[403,{error:'numbersNotAllowed'}]);
 assert.deepEqual(await get('accounts','owner'),[200,accounts]);
 assert.deepEqual(await post('owner',{company:one,accounts:['1']}),[200,{state:'saved'}]);
 assert.deepEqual(asked(one).at(-1),{path:'/gtmworks/ad-accounts/pick',body:{company:profiles[one][0],profiles:profiles[one],accounts:['1']}});
 // What the page showed as picked goes with it, so another Administrator's change of another account stays.
 assert.deepEqual(await post('owner',{company:one,accounts:['1'],was:['1','2']}),[200,{state:'saved'}]); assert.deepEqual(asked(one).at(-1).body.was,['1','2']);
 assert.equal((await post('owner',{company:one,accounts:['1'],was:['x']}))[0],400);
});

test('each Company is asked of its own Engine through its own profiles alone',async()=>{
 const before=[asked(one).length,asked(two).length];
 const [,first]=await get('spend','owner',one,'&period=30&fresh=1'); const [,second]=await get('spend','owner',two);
 assert.deepEqual([first.current.spend[0].value,second.current.spend[0].value],['1234.56','9']);
 assert.deepEqual([asked(one).length,asked(two).length],[before[0]+1,before[1]+1]);
 assert.deepEqual(asked(one).at(-1).body,{company:profiles[one][0],profiles:profiles[one],days:30,fresh:true});
 assert.deepEqual(asked(two).at(-1).body,{company:profiles[two][0],profiles:profiles[two],days:7,fresh:false});
});

test('an Engine that fails, answers otherwise or is not there is unread, never a zero',async()=>{
 const {settings}=fakes[one]; const kept=settings.adAnswers;
 const bad=[null,{},{state:'read'},{...answered('1'),current:null},'text'];
 try {
  for(const answer of bad) { settings.adAnswers={...kept,'/gtmworks/ad-spend':()=>answer??{state:'odd'}}; assert.deepEqual(await get('spend','owner'),[200,{state:'unread'}],JSON.stringify(answer)); }
  for(const part of [{state:'unread'},{state:'read',at:1,spend:[]},{state:'read',at:1,spend:[{currency:'EGP',value:0}]}]) {
   settings.adAnswers={...kept,'/gtmworks/ad-spend':()=>({...answered('1'),current:{since:'2026-12-16',until:'2026-12-22',...part}})};
   const [,body]=await get('spend','owner');
   assert.deepEqual([body.current,body.previous.state],[{since:'2026-12-16',until:'2026-12-22',state:'unread'},'read']);
  }
  settings.adAnswers={...kept,'/gtmworks/ad-accounts':()=>({state:'read'}),'/gtmworks/ad-accounts/pick':()=>({})};
  assert.deepEqual(await get('accounts','owner'),[200,{state:'unread'}]);
  assert.deepEqual(await post('owner',{company:one,accounts:['1']}),[200,{state:'unread'}]);
  for(const state of ['no_app','pick']) { settings.adAnswers={...kept,'/gtmworks/ad-spend':()=>({state})}; assert.deepEqual(await get('spend','owner'),[200,{state}]); }
 } finally { settings.adAnswers=kept; }
 await withNoEngine(one,async()=>assert.deepEqual(await get('spend','owner'),[200,{state:'unread'}]));
});

test('a malformed ask and one from another site are refused before the Engine',async()=>{
 const before=asked(one).length;
 assert.equal((await get('spend','owner','nope'))[0],400);
 for(const picked of ['1',['act_1'],[1],Array(501).fill('1')]) assert.equal((await post('owner',{company:one,accounts:picked}))[0],400);
 assert.equal((await post('owner',{company:one,accounts:['1']},{'Content-Type':'text/plain'}))[0],403);
 assert.equal((await post('owner',{company:one,accounts:['1']},{'Content-Type':'application/json',Origin:'https://elsewhere.test',Host:'app.test'}))[0],403);
 assert.equal(asked(one).length,before);
});

test('an amount under 100 keeps its cents, so a small spend is never shown as 0',()=>{
 assert.deepEqual([0,0.4,99.99,100,1234.56].map(value=>moneyDigits(value,'EGP')),[0,2,2,0,0]);
 // A currency with no decimals, or with three, is written with its own; a part of one is still never a zero.
 assert.deepEqual([[57,'JPY'],[0.4,'JPY'],[12.345,'KWD'],[0.345,'KWD'],[-5,'USD'],[5,'not one'],[5,undefined]].map(([value,currency])=>moneyDigits(value,currency)),[0,2,3,3,2,2,2]);
});

test('the spend is asked with the reader\'s time zone (#4341)',async()=>{
 assert.equal((await get('spend','owner',one,'&tz=Africa%2FCairo'))[0],200);
 assert.equal(fakes[one].settings.adAsked.at(-1).body.zone,'Africa/Cairo');
});
