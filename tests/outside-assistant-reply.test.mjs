import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replyOfTurn } from '../lib/outside-assistant-reply.mjs';

// The page after Turn A (stopped, with words) and a Turn B whose submission was lost or refused.
const asked=(turn,extra={})=>({author:'person',turn,...extra});
const replied=(turn,extra={})=>({author:'agent',turn,body:`reply ${turn}`,...extra});

test('with no Turn followed, the newest reply is the answer', () => {
 const read=replyOfTurn([asked('1'),replied('1'),asked('2'),replied('2')]);
 assert.deepEqual(read.turn.map(message=>message.turn),['2']);
 assert.equal(read.unbound,undefined);
});

test('a Turn is answered by its own message\'s reply, found by its Run or its row', () => {
 const page=[asked('1',{run:'a',row:3}),replied('1'),asked('2',{run:'b',row:7}),replied('2')];
 assert.deepEqual(replyOfTurn(page,{run:'a'}).turn.map(message=>message.turn),['1']);
 assert.deepEqual(replyOfTurn(page,{run:'zzz',row:7}).turn.map(message=>message.turn),['2']);
});

test('a Turn that took a message and has no reply gets none, never an earlier Turn\'s stopped one', () => {
 const page=[asked('1',{run:'a',row:3}),replied('1',{stopped:true}),asked('2',{run:'b',row:7})];
 const read=replyOfTurn(page,{run:'b',row:7});
 assert.deepEqual(read.turn,[]);
 assert.equal(read.stopped,false);
 assert.equal(read.cut,false);
});

test('a Turn whose message is not in the page is unbound, with no reply', () => {
 const page=[asked('1',{run:'a',row:3}),replied('1',{cut:true})];
 const read=replyOfTurn(page,{run:'lost',row:9});
 assert.equal(read.unbound,true);
 assert.deepEqual(read.turn,[]);
 assert.equal(read.cut,false);
});

test('stopped and cut are kept apart', () => {
 assert.deepEqual(replyOfTurn([asked('1'),replied('1',{stopped:true})]).stopped,true);
 const cut=replyOfTurn([asked('1'),replied('1',{cut:true})]);
 assert.equal(cut.cut,true);
 assert.equal(cut.stopped,false);
});

test('a Turn that was steered is answered by the reply under its steer, not the empty steered message before it', () => {
 // The page draws the work before a steer as an empty steered message of the Turn, and the reply under the steer's own page-turn.
 const page=[asked('1',{run:'a',row:3}),replied('1',{body:'',steered:true}),asked('2',{row:5,steer:true}),replied('2',{body:'the answer',files:[{key:'f'}]}),asked('3',{run:'c',row:9}),replied('3')];
 const read=replyOfTurn(page,{run:'a',row:3});
 assert.deepEqual(read.turn.map(message=>message.body),['the answer']);
 // The next message of the person's, no steer, ends the Turn's page-turns.
 assert.deepEqual(replyOfTurn(page,{run:'c'}).turn.map(message=>message.turn),['3']);
 // A steered Turn stopped before it replied has no reply of its own beyond the steer's.
 const stopped=replyOfTurn([asked('1',{run:'a'}),replied('1',{body:'',steered:true}),asked('2',{steer:true}),replied('2',{stopped:true})],{run:'a'});
 assert.equal(stopped.stopped,true);
});

test('a Turn that handed work to a background sub-agent awaits the Agent\'s answer to its result (#3400)', () => {
 // The interim line carries the sub-agent's card; the Engine's own Turn that answers its result is drawn as the Agent's, with no
 // message of the person's before it (the Engine's row of the result is not drawn).
 const dispatched=[asked('1',{run:'a',row:3}),replied('1',{body:'the critic is reading it',subagents:[{id:'sa-1',state:'working'}]})];
 const waiting=replyOfTurn(dispatched,{run:'a',row:3});
 assert.equal(waiting.awaiting,true);
 // The sub-agent ended, its result not answered yet: still awaiting.
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:new Date().toISOString(),subagents:[{id:'sa-1',state:'done'}]})],{run:'a'}).awaiting,true);
 // One whose answer never came, ten minutes on, is not waited for any more (the Team chat's rule, lib/team-chat.ts delegationOpen);
 // a sub-agent still working is, as the page draws it working.
 const old=new Date(Date.now()-11*60*1000).toISOString();
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:old,subagents:[{id:'sa-1',state:'done'}]})],{run:'a'}).awaiting,undefined);
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:old,subagents:[{id:'sa-1',state:'working'}]})],{run:'a'}).awaiting,true);
 // The Agent's answer to the result ends the wait, and it is the Turn's reply.
 const answered=replyOfTurn([...dispatched,replied('r',{body:'the final report'})],{run:'a',row:3});
 assert.equal(answered.awaiting,undefined);
 assert.deepEqual(answered.turn.map(message=>message.body),['the final report']);
 // So with no Turn named.
 assert.equal(replyOfTurn(dispatched).awaiting,true);
 assert.equal(replyOfTurn([...dispatched,replied('r')]).awaiting,undefined);
});

test('a sub-agent that ran past ten minutes is still awaited once it ends: the ten minutes count from its end (#3400)', () => {
 const twelveAgo=new Date(Date.now()-12*60*1000).toISOString();
 // Dispatched twelve minutes ago, ended after eleven: one minute since it ended.
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:twelveAgo,subagents:[{id:'sa-1',state:'done',seconds:660}]})],{run:'a'}).awaiting,true);
 // Ended after one: eleven minutes since, no longer awaited.
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:twelveAgo,subagents:[{id:'sa-1',state:'done',seconds:60}]})],{run:'a'}).awaiting,undefined);
});

test('the ten minutes count from when the Engine stored the result, not the reply\'s time and its seconds (#3400)', () => {
 const twentyAgo=new Date(Date.now()-20*60*1000).toISOString();
 const elevenAgo=new Date(Date.now()-11*60*1000).toISOString();
 const oneAgo=new Date(Date.now()-60*1000).toISOString();
 // The interim line written long after the sub-agent began: its seconds would count twice, the stored time does not.
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:oneAgo,subagents:[{id:'sa-1',state:'done',seconds:1200,endedAt:elevenAgo}]})],{run:'a'}).awaiting,undefined);
 assert.equal(replyOfTurn([asked('1',{run:'a'}),replied('1',{created_at:twentyAgo,subagents:[{id:'sa-1',state:'done',seconds:1,endedAt:oneAgo}]})],{run:'a'}).awaiting,true);
});

test('a Turn that ended with nothing to say is told so, never as unanswered nor by an earlier Turn\'s reply (#4679)', () => {
 const page=[asked('1',{run:'a'}),replied('1',{body:'the plan'}),asked('2',{run:'b',silent:true})];
 for(const of of [{run:'b'},undefined]) assert.deepEqual(replyOfTurn(page,of),{turn:[],stopped:false,cut:false,silent:true});
 assert.equal(replyOfTurn(page,{run:'a'}).silent,undefined);
});
