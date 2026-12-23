import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing, withNoEngine } from './engine-records.mjs';
import * as charts from '../lib/numbers-charts.mjs';
import * as permissions from '../lib/route-permissions.mjs';
import { isUuid } from '../lib/uuid.mjs';
import { knownZone } from '../lib/time-zone.mjs';
import { niceTop, parsePeriod } from '../lib/numbers.mjs';

// #4201: the route Numbers asks for the spend, leads and sales by day and by channel, asked directly, with the real
// permission table, over the Hermes wire fake: who is given them, whose profiles the Engine is asked through, and what each
// answer becomes. What the plugin does with the ask is plugin-charts.test.mjs's.
const require=createRequire(import.meta.url);
const server=require('next/server');
const file='app/api/numbers/charts/route.ts';
const company='10000000-0000-4000-8000-000000004201',other='20000000-0000-4000-8000-000000004201';
const profiles={[company]:[`co-${company.replaceAll('-','')}`,`ag-${'1'.repeat(32)}`],[other]:[`co-${other.replaceAll('-','')}`]};
const span={since:'2026-12-16',until:'2026-12-22'};
const chart=(series,at=1766455200.5)=>({state:'read',at,series});
const spend={...chart([{unit:'EGP',total:'19.50',days:['0','12.50',null,'0','0','0','7'],channels:[{name:'facebook',value:'19.50'}]}]),zones:['America/Los_Angeles',null]};
const leads=chart([{unit:null,total:3,days:[1,0,0,0,0,0,2],channels:[{name:'مجموعة',value:2},{name:null,value:1}]}]);
const fakes={[company]:await engineServing(company),[other]:await engineServing(other)};
after(async()=>{ for(const fake of Object.values(fakes)) await fake.close(); });
const {settings}=fakes[company];
const answers={'/gtmworks/ad-spend/charts':()=>({state:'read',app:'meta-ads',...span,spend}),'/gtmworks/sales/charts':()=>({state:'read',app:'odoo',...span,leads,sales:{state:'unread'}})};
settings.adAnswers=answers;

async function get(role,query=`company=${company}&of=spend`) {
 const db={auth:{getUser:async()=>({data:{user:role?{id:'30000000-0000-4000-8000-000000000001'}:null}})},
  rpc:async(fn,{c}={})=>fn==='company_engine_target'?{data:[{profile:profiles[c][0],profiles:profiles[c]}],error:null}:{data:null,error:{message:fn}},
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{role},error:null})}; return chain; }};
 const imports={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/numbers-charts.mjs':charts,'@/lib/numbers.mjs':{parsePeriod},'@/lib/uuid.mjs':{isUuid},'@/lib/time-zone.mjs':{knownZone}};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
 const exports={}; runInNewContext(outputText,{exports,require:asked=>imports[asked]});
 const said=await exports.GET(new server.NextRequest(`http://app.test/api/numbers/charts?${query}`)); return [said.status,await said.json()];
}

test('a Contributor, a Viewer and a person not signed in are given no chart, and the Engine is not asked',async()=>{
 for(const of of ['spend','sales']) for(const role of ['contributor','viewer']) assert.deepEqual(await get(role,`company=${company}&of=${of}`),[403,{error:'numbersNotAllowed'}],role);
 assert.equal((await get(null))[0],401);
 for(const query of ['of=spend','company=nope&of=spend',`company=${company}`,`company=${company}&of=revenue`]) assert.equal((await get('owner',query))[0],400,query);
 assert.equal(settings.adAsked.length,0);
});

test('an Administrator and a Manager are given each App\'s charts as numbers, a day that could not be read as none',async()=>{
 for(const role of ['owner','manager']) {
  assert.deepEqual(await get(role),[200,{state:'read',...span,spend:{...chart([{unit:'EGP',total:19.5,days:[0,12.5,null,0,0,0,7],channels:[{name:'facebook',value:19.5}]}]),zones:['America/Los_Angeles',null]}}]);
  assert.deepEqual(await get(role,`company=${company}&of=sales&period=30`),[200,{state:'read',...span,leads,sales:{state:'unread'}}]);
 }
 assert.deepEqual(settings.adAsked.at(-1),{path:'/gtmworks/sales/charts',body:{company:profiles[company][0],profiles:profiles[company],days:30}});
 assert.deepEqual(await get('owner',`company=${other}&of=spend`),[200,{state:'no_app'}],'another Company is asked of its own Engine');
 assert.deepEqual(fakes[other].settings.adAsked.map(one=>one.body),[{company:profiles[other][0],profiles:profiles[other],days:7}]);
});

test('both Apps\' charts are asked with the reader\'s time zone (#4341)',async()=>{
 for(const of of ['spend','sales']) { await get('owner',`company=${company}&of=${of}&tz=Africa%2FCairo`); assert.equal(settings.adAsked.at(-1).body.zone,'Africa/Cairo',of); }
});

test('an answer that is not whole, or an Engine that is not there, is unread and never a zero',async()=>{
 const say=async answer=>{ settings.adAnswers={...answers,'/gtmworks/ad-spend/charts':()=>answer}; return (await get('owner'))[1]; };
 const [series]=spend.series;
 try {
  for(const answer of [{},{state:'odd'},{state:'read',spend},'text']) assert.deepEqual(await say(answer),{state:'unread'},JSON.stringify(answer));
  for(const state of ['no_app','pick']) assert.deepEqual(await say({state}),{state});
  for(const part of [null,{state:'unread'},chart([]),chart([null]),chart([{...series,unit:'pounds'}]),chart([{...series,total:null}]),{...spend,at:null}]) assert.deepEqual((await say({state:'read',...span,spend:part})).spend,{state:'unread'},JSON.stringify(part));
  const becomes=async more=>(await say({state:'read',...span,spend:chart([{...series,...more}])})).spend.series[0];
  for(const days of [null,[1,2],Array(7).fill(null),Array(7).fill('x')]) assert.equal((await becomes({days})).days,null,JSON.stringify(days));
  for(const channels of [null,[{name:'x'}],[{name:'x',value:'1,5'}]]) assert.equal((await becomes({channels})).channels,null,JSON.stringify(channels));
 } finally { settings.adAnswers=answers; }
 await withNoEngine(company,async()=>assert.deepEqual(await get('owner'),[200,{state:'unread'}]));
});

test('a chart\'s scale ends on a round number whose half is round too, at or over its highest day',()=>{
 assert.deepEqual([0,1,2,3,7,10,11,57,99,101,1240,20000].map(niceTop),[2,2,2,4,8,10,20,60,100,200,2000,20000]);
 assert.deepEqual([0.4,12.5].map(niceTop),[2,20]);
});
