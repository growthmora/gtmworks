import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { pressPause as pressedThere } from './fake-hermes-pauses.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { heldNow, keepAgentPauses, keepPauses, pauseByCommand, pressPause } from '../lib/agent-pauses.mjs';
import { pauseOf } from '../lib/agent-paused.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';

// #5938, ADR 0105: a Pause is the Engine's, and gtmworks keeps what it says for the line on every screen. The Engine is the wire fake
// (tests/fake-hermes-pauses.mjs), the database one that records what it is given; what it writes of it is supabase/tests/agent_pauses.sql's.
const company='10000000-0000-0000-0000-000000005938', person='20000000-0000-0000-0000-000000005938';
const main=companyProfile(company), agent=`ag-${'5'.repeat(32)}`;
function database(seq=0) {
 const given=[];
 const row={company_id:company,seq};
 return {given,rpc:async(name,args)=>{ assert.equal(name,'keep_agent_pauses'); given.push(args); row.seq=Math.max(row.seq,...args.said.map(one=>one.seq)); return {data:true,error:null}; },
  from:table=>{ const whole={not:()=>whole,order:()=>whole,range:async()=>({data:[table==='companies'?{id:company}:row],error:null})};
   return {select:()=>({...whole,eq:()=>({maybeSingle:async()=>({data:row,error:null})})})}; }};
}
const served=work=>async()=>{
 const fake=await engineServing(company);
 try {
  for(const name of [main,agent]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  await work({fake,held:async profile=>heldNow(await companyEngine(company),company,profile)});
 } finally { await fake.close(); }
};
const pressed=async(db,asked)=>{ const {state,changed}=await pressPause(db,{company,person,...asked}); return {state,changed}; };
const shown=given=>given.at(-1).standing.map(({scope,person:by,reason})=>({scope,by,reason}));

test('a person pauses the team and one Agent, and each press is given to the database with who and why', served(async({held})=>{
 const db=database();
 assert.deepEqual(await pressed(db,{act:'pause',profile:agent,reason:'Wrong prices'}),{state:'done',changed:true});
 assert.deepEqual(shown(db.given),[{scope:agent,by:person,reason:'Wrong prices'}]);
 assert.deepEqual([await held(agent),await held(main)],[true,false],'another Agent goes on');
 assert.deepEqual(await pressed(db,{act:'pause'}),{state:'done',changed:true});
 assert.deepEqual([await held(agent),await held(main)],[true,true]);
 assert.deepEqual(await pressed(db,{act:'pause'}),{state:'done',changed:false},'pressed twice is one Pause');
 await pressPause(db,{company,person,act:'lift'});
 assert.deepEqual(shown(db.given),[{scope:agent,by:person,reason:'Wrong prices'}],'the Agent\'s own Pause stands after the team\'s is lifted');
 assert.deepEqual(db.given.at(-1).said.map(one=>[one.act,one.scope]),[['pause',agent],['pause','team'],['lift','team']]);
 assert.equal((await pressPause(db,{company,person,act:'pause',profile:`ag-${'6'.repeat(32)}`})).state,'missing');
}));

test('the worker gives the database what the main Agent pressed by itself, from the last line it has, and all of it after an Engine put back from a backup', served(async({fake,held})=>{
 const db=database();
 pressedThere(fake.settings,main,{act:'pause',scope:'team',reason:'Two Agents post the same ad'});
 await keepAgentPauses(db); await keepAgentPauses(db);
 assert.deepEqual(db.given.map(one=>one.said.length),[1,0]);
 assert.deepEqual(shown(db.given),[{scope:'team',by:null,reason:'Two Agents post the same ad'}]);
 assert.deepEqual([await held(agent),await held(main)],[true,false],'the main Agent works on, to put it right');
 const later=database(40); await keepAgentPauses(later);
 assert.equal(later.given[0].said.length,1);
}));

test('an Engine that does not answer leaves what was kept, and a press says it was not taken', served(async({fake})=>{
 const db=database(); await fake.close();
 await keepAgentPauses(db); assert.equal(await keepPauses(db,{company}),false);
 assert.deepEqual(await pressPause(db,{company,person,act:'pause'}),{state:'unreachable'});
 assert.deepEqual(db.given,[]);
}));

test('/pause pauses the team with the words after it as the reason, and "off" lifts it', served(async({held})=>{
 const db=database(), typed=async arg=>{ const said=await pauseByCommand({company,person,name:'/pause',arg,service:db}); assert.equal(said.state,'output',JSON.stringify(said)); return said.output; };
 assert.match(await typed('wrong prices'),/is paused/); assert.equal(shown(db.given)[0].reason,'wrong prices');
 assert.match(await typed(''),/already paused/); assert.equal(await held(agent),true);
 assert.match(await typed('off'),/lifted/); assert.equal(await held(agent),false);
 assert.match(await typed('resume'),/not paused/);
 // An Agent paused by itself is not the team's to lift, and the answer says it still is.
 await pressPause(db,{company,person,act:'pause',profile:agent});
 assert.match(await typed('off'),/team is not paused\. An Agent that was paused by itself stays so/); assert.equal(await held(agent),true);
}));

test('the line names an Agent\'s own Pause before the team\'s, and the main Agent\'s own leaves itself working',()=>{
 const team={agent:null,name:null,person:null,by:null,reason:'r',at:''}, own={...team,agent:'a',person,by:'Mona'};
 assert.equal(pauseOf([team,own],'a'),own); assert.equal(pauseOf([team,own],'b'),team);
 assert.equal(pauseOf([team],'lead',true),undefined); assert.equal(pauseOf([{...team,person}],'lead',true)?.person,person); assert.equal(pauseOf(undefined,'a'),undefined);
});
