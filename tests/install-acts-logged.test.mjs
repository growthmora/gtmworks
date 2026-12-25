import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptAgentActs, agentRemovalTool, agentSettingTool, giveAppsTool } from '../lib/agent-acts.mjs';
import { actsLoggedOnce } from '../lib/install-acts-logged.mjs';

// #5019: the install proof holds that what the main Agent's tools carried out is in the Activity log. The session's own
// read and the worker's slow check both write it, each act once, so which of them wrote a row says nothing: the real
// reader is run here in each order the two can come, against a stand-in database that keeps one row for an act.
const company='10000000-0000-0000-0000-000000005019', owner='20000000-0000-0000-0000-000000000001', session='install-owner';
const act=(seq,tool,setting,more={})=>({seq,id:String(seq).padStart(32,'0'),tool,session,person:owner,agent_profile:'ag-a5019000000000000000000000000001',
 agent_name:'SEO',setting,old:null,new:null,at:seq,...more});
const acts=[act(1,agentSettingTool,'agent.reasoning_effort',{old:'medium',new:'high'}),act(2,agentSettingTool,'instructions'),
 act(3,giveAppsTool,'given-key',{new:'working'}),act(4,giveAppsTool,'given-signin',{new:'sign_in'}),act(5,agentRemovalTool,'removed')];
const actions={record_main_agent_setting:'agent_setting_changed',record_main_agent_app:'app_connected',record_main_agent_removal:'agent_removed'};
const install=()=>{
 const rows=[];
 const on={plugin:{agentActs:async({after=0})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const service={rpc:async(name,args)=>{
  if(rows.some(row=>row.details.act===args.act)) return {data:false,error:null};
  rows.push({actor_id:args.actor,action:actions[name],details:{act:args.act,...(args.setting?{setting:args.setting}:{}),...(args.app_key?{app:args.app_key}:{})}});
  return {data:true,error:null};
 }};
 return {rows,asSession:()=>adoptAgentActs(service,{company,from:{on,session}}),asWorker:()=>adoptAgentActs(service,{company,engine:{on:()=>on}})};
};

test('the acts are in the log whichever reader wrote them',async()=>{
 for(const [order,wrote,read] of [
  ['the session alone',acts.length,one=>one.asSession()],
  ['the worker first, as in run 51687502304',0,async one=>{ await one.asWorker(); return one.asSession(); }],
  ['the session first',acts.length,async one=>{ const first=await one.asSession(); await one.asWorker(); return first; }],
 ]) {
  const one=install();
  assert.equal((await read(one)).written,wrote,order);
  actsLoggedOnce(acts,one.rows);
 }
 const both=install();
 await Promise.all([both.asWorker(),both.asSession()]);
 actsLoggedOnce(acts,both.rows);
});

test('an act with no row, two rows, another person or another act\'s words fails, naming the act',async()=>{
 const one=install();
 await one.asSession();
 for(const [changed,rows] of [
  ['no row',one.rows.filter(row=>row.details.app!=='given-key')],
  ['two rows',[...one.rows,one.rows[2]]],
  ['another person',one.rows.map(row=>row.details.app==='given-key'?{...row,actor_id:null}:row)],
  ['another action',one.rows.map(row=>row.details.app==='given-key'?{...row,action:'agent_removed'}:row)],
  ['another App',one.rows.map(row=>row.details.app==='given-key'?{...row,details:{...row.details,app:'other'}}:row)],
 ]) assert.throws(()=>actsLoggedOnce(acts,rows),/given-key/,changed);
});

test('no act to look for, or an act of a tool that writes no row of its own, is a fault of the check and fails',()=>{
 assert.throws(()=>actsLoggedOnce([],[]),/no act/);
 assert.throws(()=>actsLoggedOnce([act(6,'gtmworks_make_agent','made')],[]),/gtmworks_make_agent/);
});
