import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing, withNoEngine } from './engine-records.mjs';
import * as sales from '../lib/numbers-sales.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import { crossSiteWrite } from '../lib/app-origin.mjs';
import { isUuid } from '../lib/uuid.mjs';
import { knownZone } from '../lib/time-zone.mjs';
import { parsePeriod } from '../lib/numbers.mjs';

// #4199: the route Numbers asks for the leads, sales and revenue and for the rule they are counted by, asked directly, with
// the real permission table, over the Hermes wire fake: who is given money, who sets the rule, whose profiles the Engine is
// asked through, and what each answer becomes. What the plugin does with the ask is plugin-sales.test.mjs's.
const require=createRequire(import.meta.url);
const server=require('next/server');
const file='app/api/numbers/sales/route.ts';
const one='10000000-0000-4000-8000-000000004199',two='20000000-0000-4000-8000-000000004199';
const people={owner:'30000000-0000-4000-8000-000000000001',manager:'30000000-0000-4000-8000-000000000002',contributor:'30000000-0000-4000-8000-000000000003',viewer:'30000000-0000-4000-8000-000000000004'};
const profiles={[one]:[`co-${one.replaceAll('-','')}`,`ag-${'1'.repeat(32)}`],[two]:[`co-${two.replaceAll('-','')}`,`ag-${'2'.repeat(32)}`]};
const period=(since,until,count)=>({since,until,sales:{state:'read',at:1766455200.5,count,revenue:[{currency:'EGP',value:'171000.5'}]},leads:{state:'read',at:1766455200.5,count:412}});
const first={sales:null,leads:null},own={sales:{filter:'[["state","=","sale"]]',date:'date_order'},leads:{filter:'[]'}};
const answered=(count,rule=first)=>({state:'read',app:'odoo',rule,current:period('2026-12-16','2026-12-22',count),previous:period('2026-12-09','2026-12-15',49)});
const given=(count,rule=first)=>{ const {app:_,...rest}=answered(count,rule); return rest; };
const saved={state:'saved',days:30,sales:57,leads:412};
const fakes={[one]:await engineServing(one),[two]:await engineServing(two)};
after(async()=>{ for(const fake of Object.values(fakes)) await fake.close(); });
for(const [company,count] of [[one,57],[two,9]]) fakes[company].settings.adAnswers={'/gtmworks/sales':()=>answered(count),'/gtmworks/sales/rule':()=>saved};

/** The route as this person's session asks it: a Member of both Companies in the one Role. */
function load(role) {
 const db={auth:{getUser:async()=>({data:{user:role?{id:people[role]}:null}})},
  rpc:async(fn,{c}={})=>fn==='company_engine_target'?{data:[{profile:profiles[c][0],profiles:profiles[c]}],error:null}:{data:null,error:{message:fn}},
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{role},error:null})}; return chain; }};
 const imports={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/numbers-sales.mjs':sales,'@/lib/numbers.mjs':{parsePeriod},'@/lib/uuid.mjs':{isUuid},'@/lib/time-zone.mjs':{knownZone},'@/lib/app-origin.mjs':{crossSiteWrite}};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
 const exports={}; runInNewContext(outputText,{exports,require:asked=>imports[asked],JSON}); return exports;
}
const get=async(role,company=one,more='')=>{ const said=await load(role).GET(new server.NextRequest(`http://app.test/api/numbers/sales?company=${company}${more}`)); return [said.status,await said.json()]; };
const post=async(role,body,headers={'Content-Type':'application/json'})=>{ const said=await load(role).POST(new server.NextRequest('http://app.test/api/numbers/sales',{method:'POST',headers,body:JSON.stringify(body)})); return [said.status,await said.json()]; };
const asked=company=>fakes[company].settings.adAsked;

test('a Contributor and a Viewer are refused the figures and the rule, a Manager the rule, and the Engine is not asked',async()=>{
 for(const role of ['contributor','viewer']) assert.deepEqual(await get(role),[403,{error:'numbersNotAllowed'}],role);
 for(const role of ['manager','contributor','viewer']) assert.deepEqual(await post(role,{company:one,...first}),[403,{error:'numbersNotAllowed'}],role);
 assert.deepEqual([(await get(null))[0],(await post(null,{company:one,...first}))[0]],[401,401]);
 assert.equal(asked(one).length,0);
});

test('an Administrator and a Manager are given the leads, sales and revenue of both periods with the rule in use',async()=>{
 for(const role of ['owner','manager']) assert.deepEqual(await get(role),[200,given(57)]);
 const {settings}=fakes[one]; const kept=settings.adAnswers;
 try { settings.adAnswers={...kept,'/gtmworks/sales':()=>answered(57,own)}; assert.deepEqual(await get('manager'),[200,given(57,own)]); } finally { settings.adAnswers=kept; }
});

test('each Company is asked of its own Engine through its own profiles alone',async()=>{
 const before=[asked(one).length,asked(two).length];
 const [,mine]=await get('owner',one,'&period=30&fresh=1'); const [,theirs]=await get('owner',two);
 assert.deepEqual([mine.current.sales.count,theirs.current.sales.count],[57,9]);
 assert.deepEqual([asked(one).length,asked(two).length],[before[0]+1,before[1]+1]);
 assert.deepEqual(asked(one).at(-1),{path:'/gtmworks/sales',body:{company:profiles[one][0],profiles:profiles[one],days:30,fresh:true}});
 assert.deepEqual(asked(two).at(-1).body,{company:profiles[two][0],profiles:profiles[two],days:7,fresh:false});
});

test('an Administrator\'s rule reaches the Engine as written, and its answer says what it counts or why it was refused',async()=>{
 assert.deepEqual(await post('owner',{company:one,...own}),[200,saved]);
 assert.deepEqual(asked(one).at(-1),{path:'/gtmworks/sales/rule',body:{company:profiles[one][0],profiles:profiles[one],...own}});
 const {settings}=fakes[one]; const kept=settings.adAnswers;
 const answers=[[{state:'refused',part:'sales',why:'odoo',said:'Invalid field'}],[{state:'refused',part:'sales',why:'no_field',field:'x'}],[{...saved,leads:null}],[{state:'no_app'}],
  [{state:'saved'},{state:'unread'}],[{state:'refused',part:'sales',why:'other'},{state:'unread'}],[{state:'odd'},{state:'unread'}]];
 try { for(const [answer,becomes=answer] of answers) { settings.adAnswers={...kept,'/gtmworks/sales/rule':()=>answer}; assert.deepEqual(await post('owner',{company:one,...first}),[200,becomes],JSON.stringify(answer)); } }
 finally { settings.adAnswers=kept; }
});

test('the reader\'s time zone goes to the Engine with an ask and with a rule, and one that is no zone does not (#4341)',async()=>{
 await get('owner',one,'&tz=Africa%2FCairo'); assert.equal(asked(one).at(-1).body.zone,'Africa/Cairo');
 await post('owner',{company:one,...own,tz:'Africa/Cairo'}); assert.equal(asked(one).at(-1).body.zone,'Africa/Cairo');
 for(const tz of ['','Mars/Olympus_Mons','../etc/passwd','x'.repeat(200)]) { assert.equal((await get('owner',one,`&tz=${encodeURIComponent(tz)}`))[0],200); assert.equal('zone' in asked(one).at(-1).body,false,tz); }
 assert.equal((await post('owner',{company:one,...own,tz:7}))[0],200); assert.equal('zone' in asked(one).at(-1).body,false);
});

test('an Engine that fails, answers otherwise or is not there is unread, never a zero, and a part that is not whole leaves the other',async()=>{
 const {settings}=fakes[one]; const kept=settings.adAnswers;
 const say=answer=>{ settings.adAnswers={...kept,'/gtmworks/sales':()=>answer}; return get('owner'); };
 try {
  for(const answer of [{state:'odd'},{},{state:'read'},{...answered(1),current:null},{...answered(1),rule:null},{...answered(1),rule:{sales:{filter:'x'},leads:null}},'text']) assert.deepEqual(await say(answer),[200,{state:'unread'}],JSON.stringify(answer));
  assert.deepEqual(await say({state:'no_app'}),[200,{state:'no_app'}]);
  const whole=answered(1).current;
  for(const part of [{state:'unread'},{...whole.sales,count:'1'},{...whole.sales,count:-1},{...whole.sales,at:null},{...whole.sales,revenue:null},{...whole.sales,revenue:[]},{...whole.sales,revenue:[{currency:'EGP',value:5}]}]) {
   const [,body]=await say({...answered(1),current:{...whole,sales:part}});
   assert.deepEqual([body.current.sales,body.current.leads.count,body.previous.sales.count],[{state:'unread'},412,49],JSON.stringify(part));
  }
  const [,none]=await say({...answered(1),current:{...whole,sales:{...whole.sales,count:0,revenue:[]}}});
  assert.deepEqual([none.current.sales.count,none.current.sales.revenue],[0,[]],'nothing sold is a zero that was read');
 } finally { settings.adAnswers=kept; }
 await withNoEngine(one,async()=>{ assert.deepEqual(await get('owner'),[200,{state:'unread'}]); assert.deepEqual(await post('owner',{company:one,...first}),[200,{state:'unread'}]); });
});

test('a malformed ask and one from another site are refused before the Engine',async()=>{
 const before=asked(one).length;
 assert.equal((await get('owner','nope'))[0],400);
 for(const rule of [{},{sales:null},{sales:{filter:'[]'},leads:null},{sales:5,leads:null},{sales:null,leads:{filter:7}},{sales:null,leads:{filter:'x'.repeat(2001)}}]) assert.equal((await post('owner',{company:one,...rule}))[0],400,JSON.stringify(rule).slice(0,60));
 assert.equal((await post('owner',{company:one,...first},{'Content-Type':'text/plain'}))[0],403);
 assert.equal((await post('owner',{company:one,...first},{'Content-Type':'application/json',Origin:'https://elsewhere.test',Host:'app.test'}))[0],403);
 assert.equal(asked(one).length,before);
});
