import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openOnVisit, openingMayApply } from '../lib/lead-opening.mjs';

// #434: an Owner's visit to Lead asks the database to open the first Conversation only when the Company has a model for
// sure, with Lead's words; a "no" or a read that could not tell asks nothing.
const visit={company:'10000000-0000-0000-0000-000000000001',person:'20000000-0000-0000-0000-000000000001',conversation:'e4340000-0000-0000-0000-000000000001',owner:'Omar Abdo',lead:'Lead',companyName:'RS Learning'};
const service=answer=>{ const calls=[]; return {calls,rpc:async(name,args)=>{ calls.push([name,args]); return answer; }}; };

test('no model, or a read that could not tell, opens nothing and asks the database nothing',async()=>{
 for(const model of [false,null,Promise.resolve(null)]) {
  const db=service({data:'x',error:null});
  assert.equal(await openOnVisit(db,{...visit,model}),null);
  assert.deepEqual(db.calls,[]);
 }
});

test('with a model, Lead\'s opening is written, greeting them by first name, and the Conversation is answered',async()=>{
 const db=service({data:visit.conversation,error:null});
 assert.equal(await openOnVisit(db,{...visit,model:Promise.resolve(true)}),visit.conversation);
 const [[name,args]]=db.calls;
 assert.equal(name,'open_lead_conversation');
 assert.deepEqual({c:args.c,person:args.person,conversation:args.conversation},{c:visit.company,person:visit.person,conversation:visit.conversation});
 assert.match(args.body,/^Hi Omar, I’m Lead\. I run RS Learning’s team of agents,/);
 assert.match(args.body,/1\. What does RS Learning sell\?\n2\. Who buys it\?\n3\. What’s the goal right now\?$/);
 assert.equal(await openOnVisit(service({data:null,error:null}),{...visit,model:true}),null,'a Company not to be opened answers null');
 await assert.rejects(openOnVisit(service({data:null,error:{message:'refused'}}),{...visit,model:true}),/refused/);
});

// #4909: the database says first whether the opening can still apply, so a Company past its first Conversation asks the
// Engine for no model as its new chat opens.
test('the opening may apply only while nothing was written and no one else holds it, and a refused read fails loudly',async()=>{
 const reads=(written,openings,error=null)=>({from:table=>{ assert.equal(table,'conversations'); let asked=openings;
  const query={select:()=>query,eq:()=>query,not:(column,is,value)=>{ assert.deepEqual([column,is,value],['hermes_session_id','is',null]); asked=written; return query; },limit:()=>query,then:(...then)=>Promise.resolve({data:error?null:asked,error}).then(...then)};
  return query; }});
 const mine={person_id:visit.person}, theirs={person_id:'20000000-0000-0000-0000-000000000002'};
 assert.equal(await openingMayApply(reads([],[]),visit),true);
 assert.equal(await openingMayApply(reads([],[mine]),visit),true,'an opening not answered yet is gone back to');
 assert.equal(await openingMayApply(reads([],[theirs]),visit),false);
 assert.equal(await openingMayApply(reads([{id:'c'}],[]),visit),false);
 assert.equal(await openingMayApply(reads([{id:'c'}],[mine]),visit),false);
 await assert.rejects(openingMayApply(reads([],[],{message:'refused'}),visit),/refused/);
});
