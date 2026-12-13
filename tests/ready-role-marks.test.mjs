import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { engineServing } from './engine-records.mjs';
import { madeAgentTool } from '../lib/agent-acts.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #3193: the ready-made gallery's marks read how each ask's session ended. An ask the Engine closed with its failed-turn
// boundary (a provider's limit, its restart) made no Agent and never will: it is failed, with the limit's reset when the
// Engine named one, and the Engine's row of the ask to run again; never "asked" forever. One that made an Agent is still
// made.
// The marks import their neighbours without `.ts` and their catalogues as plain JSON, as Next resolves them, and
// `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=(/** @type {URL} */ url)=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true,...(url.pathname.endsWith('.json')?{importAttributes:{type:'json'}}:{})}; }
 return next(specifier,context);
}});
const {readyRoleMarks}=await import('../lib/ready-role-marks.ts');
const {readyRoleAsk}=await import('../lib/ready-roles.ts');

const lead='3b000000-0000-0000-0000-0000000000a1', made='3b000000-0000-0000-0000-0000000000a2';
const failedText='Your request was not processed. Send it again if you still want me to carry it out.';
let companies=0;
// Each test its own Company, so the session list this process keeps per Company is its own.
const companyId=()=>`10000000-0000-0000-0000-${String(++companies).padStart(12,'0')}`;
// Lead's profile is the Company's own (ADR 0014); a made Agent's is an `ag-` one.
const profileOf=(company,kind)=>kind==='co'?companyProfile(company):`ag-${company.replaceAll('-','').slice(0,24)}${'a'.repeat(8)}`;

// The reader's database: their Conversations with Lead, newest first, and the Agents they see.
function database(company,conversations,{agents=[]}={}) {
 const query={select:()=>query,eq:()=>query,not:()=>query,order:()=>query,limit:async()=>({data:conversations,error:null})};
 return {from:()=>query,rpc:async(name)=>name==='company_app_agents'
  ?{data:[{agent:lead,name:'Lead',profile:profileOf(company,'co'),main:true},...agents],error:null}:{data:null,error:{message:name}}};
}
const at=Date.UTC(2026,11,13,5,4,51)/1000;
const ask=(role,id=7)=>({role:'user',content:readyRoleAsk('en',role,'RS Learning'),id,timestamp:at});
const failedRow=surface=>({role:'assistant',content:failedText,display_kind:'failed_turn',timestamp:at+2,...(surface?{display_metadata:{error:'429',error_surface:surface}}:{})});

test('an ask the Engine ended on its failed-turn boundary reads failed, with the provider\'s limit and its reset when named',async()=>{
 const company=companyId();
 const fake=await engineServing(company);
 try {
  const resets=at+18*3600;
  fake.settings.sessions.set('20261213_050451_f2a4bd',{profile:profileOf(company,'co'),messages:[ask('meta'),failedRow({layer:'provider',code:'rate_limit',retryable:true,resets_at:resets})]});
  fake.settings.sessions.set('20261212_050708_4de4ff',{profile:profileOf(company,'co'),messages:[ask('hook',3),failedRow(null)]});
  const db=database(company,[{id:'c-meta',hermes_session_id:'20261213_050451_f2a4bd'},{id:'c-hook',hermes_session_id:'20261212_050708_4de4ff'}]);
  const marks=await readyRoleMarks(/** @type {any} */(db),{company,lead});
  assert.deepEqual(marks.meta,{state:'failed',conversation:'c-meta',row:7,at:(at+2)*1000,cause:'rateLimit',resetsAt:resets*1000});
  assert.deepEqual(marks.hook,{state:'failed',conversation:'c-hook',row:3,at:(at+2)*1000},'a restart\'s boundary names no cause');
 } finally { await fake.close(); }
});

test('an ask whose session made an Agent still reads made, and one answered after a failure reads asked',async()=>{
 const company=companyId();
 const fake=await engineServing(company);
 try {
  const agentProfile=profileOf(company,'ag');
  // The make tool answered, and a later try of a reply failed: the Agent was made all the same.
  fake.settings.sessions.set('20261213_060000_aaaaaa',{profile:profileOf(company,'co'),messages:[ask('meta'),
   {role:'tool',tool_name:madeAgentTool,content:JSON.stringify({success:true,profile:agentProfile}),timestamp:at+1},failedRow(null)]});
  // A failure the person's next message moved past: the Conversation goes on, and opens as asked.
  fake.settings.sessions.set('20261213_060100_bbbbbb',{profile:profileOf(company,'co'),messages:[ask('writer'),failedRow(null),
   {role:'user',content:'Try once more please',id:9,timestamp:at+5},{role:'assistant',content:'On it.',timestamp:at+6}]});
  const db=database(company,[{id:'c-meta',hermes_session_id:'20261213_060000_aaaaaa'},{id:'c-writer',hermes_session_id:'20261213_060100_bbbbbb'}],
   {agents:[{agent:made,name:'Mona',profile:agentProfile,main:false}]});
  const marks=await readyRoleMarks(/** @type {any} */(db),{company,lead});
  assert.deepEqual(marks.meta,{state:'made',conversation:'c-meta',agent:made,name:'Mona'});
  assert.deepEqual(marks.writer,{state:'asked',conversation:'c-writer'});
 } finally { await fake.close(); }
});

test('a failed turn that closed a later message of the person\'s, not the ask, reads asked',async()=>{
 const company=companyId();
 const fake=await engineServing(company);
 try {
  fake.settings.sessions.set('20261213_070000_cccccc',{profile:profileOf(company,'co'),messages:[ask('coder'),{role:'assistant',content:'Which repository?',timestamp:at+1},
   {role:'user',content:'The website one',id:11,timestamp:at+3},failedRow(null)]});
  const marks=await readyRoleMarks(/** @type {any} */(database(company,[{id:'c-coder',hermes_session_id:'20261213_070000_cccccc'}])),{company,lead});
  assert.deepEqual(marks.coder,{state:'asked',conversation:'c-coder'});
 } finally { await fake.close(); }
});
