import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { keepHeldConversationRuns } from '../lib/conversation-held-runs.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';

// #882 (spec #864): a Run an Engine Conversation's row holds sets its Agent's face working (agent_work), and the live
// read lets it go when its person sees its end. One whose person left while it worked is let go by the worker once the
// Engine says it ended or no longer knows it; one still working, and every Run of an Engine that does not answer, stay.
const rs='10000000-0000-0000-0000-000000000001';
const profile='rs-lead';
const uuidOf=(/** @type {string} */ made)=>made.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
// `session`: the Conversation row's own, read before a Run that ended lets go of what it made.
const database=(/** @type {{company_id:string,conversation:string,profile:string,runs:string[]}[]} */ rows,conversation=null)=>{
 const released=/** @type {{conversation:string,run:string}[]} */([]);
 const adopted=/** @type {any[]} */([]);
 return {released,adopted,
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:conversation,error:null})})})}),
  rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='held_conversation_runs') return {data:rows,error:null};
   if(name==='let_go_conversation_run') { released.push(args); return {data:true,error:null}; }
   if(name==='adopt_engine_agents') { adopted.push(args); return {data:args.profiles.map((one)=>uuidOf(one.profile)),error:null}; }
   return {data:null,error:{message:`unexpected ${name}`}};
  }};
};
const held=(/** @type {string} */ id,/** @type {object} */ state)=>({id,profile,sessionId:'gtmworks-s',session:'gtmworks-s',input:'Plan',reads:0,asked:[],approvals:[],created:1,...state});

test('a held Run that ended, or that the Engine no longer knows, is let go; one still working stays',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.runs.push(/** @type {any} */(held('run_done',{turnStarted:true,liveDone:true})),/** @type {any} */(held('run_working',{turnStarted:true})),/** @type {any} */(held('run_failed',{turnStarted:true,liveFailed:true})));
  const db=database([{company_id:rs,conversation:'c1',profile,runs:['run_done','run_working']},{company_id:rs,conversation:'c2',profile,runs:['run_failed','run_forgotten']}]);
  assert.deepEqual(await keepHeldConversationRuns(db,{health:upkeepSchedule()}),{released:3});
  assert.deepEqual(db.released,[{conversation:'c1',run:'run_done',unfinished:false},{conversation:'c2',run:'run_failed',unfinished:true},{conversation:'c2',run:'run_forgotten',unfinished:false}],'one that failed stays as the unseen Run, for its person\'s next open to say why');
 } finally { await fake.close(); }
});

test('a Run that ended with nobody watching has the Agent it made added before its row lets it go',async()=>{
 const fake=await engineServing(rs);
 try {
  const owner='20000000-0000-0000-0000-000000000001';
  const made='ag-12345678000000000000000000000001';
  fake.settings.bundledPlugin=true;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.profiles.set(made,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:'SEO',description:'Writes the blog for search.'});
  // The Run's session keeps the make tool's answer, as the Engine stores it.
  fake.settings.sessions.set('gtmworks-made',{profile,messages:[{role:'tool',tool_name:'gtmworks_make_agent',content:JSON.stringify({success:true,profile:made})}]});
  fake.settings.runs.push(/** @type {any} */(held('run_made',{turnStarted:true,liveDone:true})));
  const db=database([{company_id:rs,conversation:'c1',profile,runs:['run_made']}],{hermes_session_id:'gtmworks-made',person_id:owner});
  assert.deepEqual(await keepHeldConversationRuns(db,{health:upkeepSchedule()}),{released:1});
  assert.deepEqual(db.adopted,[{c:rs,profiles:[{profile:made,name:'SEO',speciality:'Writes the blog for search.'}],owner}],
   'the Agent the Run made is added naming the person whose Conversation it was');
  assert.deepEqual(db.released,[{conversation:'c1',run:'run_made',unfinished:false}]);
 } finally { await fake.close(); }
});

test('an Engine that does not answer lets go of nothing',async()=>{
 const fake=await engineServing(rs);
 const db=database([{company_id:rs,conversation:'c1',profile,runs:['run_done']}]);
 await fake.close();
 assert.deepEqual(await keepHeldConversationRuns(db,{health:upkeepSchedule()}),{released:0});
 assert.deepEqual(db.released,[]);
});
