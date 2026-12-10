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
