import assert from 'node:assert/strict';
import test from 'node:test';
import { exactlyOnce, refusedWithNothing } from '../scripts/comment-retry-verdict.mjs';

// #3522: the checks of a comment sent again after its answer was lost, each with a passing control and a deliberately
// broken counterexample it must catch, on fixed fixtures: a duplicate, a history entry written twice, a notification told
// twice, attempts answered with different comments, and a refusal that disclosed or wrote something. Missing evidence is
// inconclusive. The same checks judge the real database's counts in tests/plan-board-comment-retry.spec.ts.
const one='00000000-0000-4000-8000-0000000000c1', two='00000000-0000-4000-8000-0000000000c2';
const lostThenAnswered=[{status:/** @type {const} */('lost')},{status:201,comment:one}];

test('a comment sent again after a lost answer passes when it was written, recorded and told once (control)',()=>{
 assert.equal(exactlyOnce({toldEach:1,attempts:lostThenAnswered,durable:{comments:1,history:1,told:1}}).verdict,'pass');
 assert.equal(exactlyOnce({toldEach:1,attempts:Array(6).fill({status:201,comment:one}),durable:{comments:1,history:1,told:1}}).verdict,'pass');
 // Two comments meant (the same words written again on purpose, each with its key) are two.
 assert.equal(exactlyOnce({meant:2,toldEach:0,attempts:[{status:201,comment:one},{status:201,comment:two}],durable:{comments:2,history:2,told:0}}).verdict,'pass');
});

test('a broken fixture is caught: the comment written twice, its history written twice, its notification told twice, or two comments answered',()=>{
 assert.deepEqual(exactlyOnce({toldEach:1,attempts:[{status:201,comment:one},{status:201,comment:two}],durable:{comments:2,history:2,told:2}}),
  {verdict:'fail',reason:'2 comments written for 1 meant (2 attempts)'});
 assert.deepEqual(exactlyOnce({toldEach:1,attempts:lostThenAnswered,durable:{comments:1,history:2,told:1}}),{verdict:'fail',reason:'2 history entries for 1 comment'});
 assert.deepEqual(exactlyOnce({toldEach:1,attempts:lostThenAnswered,durable:{comments:1,history:1,told:2}}),{verdict:'fail',reason:'2 notifications for 1 comment, 1 meant'});
 assert.equal(exactlyOnce({toldEach:0,attempts:[{status:201,comment:one},{status:201,comment:two}],durable:{comments:1,history:1,told:0}}).verdict,'fail');
});

test('a refused attempt passes when it read and wrote nothing (control), and a broken fixture that answered, disclosed or wrote is caught',()=>{
 const counts={comments:1,history:1,told:1};
 assert.equal(refusedWithNothing({attempt:{status:404,body:{error:'notFound'}},before:counts,after:counts}).verdict,'pass');
 assert.equal(refusedWithNothing({attempt:{status:409,body:{error:'requestReused'}},before:counts,after:counts}).verdict,'pass');
 // A removed Member answered with the comment their key wrote: disclosed.
 assert.equal(refusedWithNothing({attempt:{status:201,comment:one,body:{id:one}},before:counts,after:counts}).verdict,'fail');
 assert.equal(refusedWithNothing({attempt:{status:404,body:{id:one}},before:counts,after:counts}).verdict,'fail');
 // Refused, yet another Company's attempt wrote a comment.
 assert.deepEqual(refusedWithNothing({attempt:{status:404,body:{error:'notFound'}},before:counts,after:{...counts,comments:2}}),
  {verdict:'fail',reason:'the refused attempt changed comments: 1 → 2'});
});

test('missing evidence is inconclusive, never a pass',()=>{
 assert.equal(exactlyOnce({toldEach:1,attempts:[],durable:{comments:1,history:1,told:1}}).verdict,'inconclusive');
 assert.equal(exactlyOnce({toldEach:1,attempts:lostThenAnswered,durable:null}).verdict,'inconclusive');
 assert.equal(exactlyOnce({toldEach:1,attempts:lostThenAnswered,durable:/** @type {any} */({comments:1,history:undefined,told:1})}).verdict,'inconclusive');
 assert.equal(refusedWithNothing({attempt:{status:404},before:null,after:{comments:1,history:1,told:1}}).verdict,'inconclusive');
 // Counts with a part missing on both sides would look unchanged: inconclusive, not a pass.
 assert.equal(refusedWithNothing({attempt:{status:404},before:/** @type {any} */({comments:1,told:1}),after:/** @type {any} */({comments:1,told:1})}).verdict,'inconclusive');
});
