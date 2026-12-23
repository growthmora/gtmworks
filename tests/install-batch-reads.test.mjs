import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answeredAsAlone } from '../lib/install-batch-reads.mjs';

// #4147: the install proof holds that the plugin's batch route answers what each of the Engine's routes answers alone.
// Hermes answers a model list it has not kept yet with its built-in one and fetches the live one in a thread of its own,
// so the Engine's own answer can move between the two reads. A stand-in Engine whose answer moves at a chosen read.
const lists='/api/model/options?profile=co-a', settings='/api/config?profile=co-a';
const engine=({moveAt=Infinity,batched=answer=>answer}={})=>{
 const asked={alone:[],batch:[]};
 let reads=0;
 const answer=path=>({status:200,body:path===lists?{models:++reads>=moveAt?['live']:['built-in']}:{model:'fake'}});
 return {asked,
  alone:async path=>{ asked.alone.push(path); return answer(path); },
  batch:async paths=>{ asked.batch.push(paths); return paths.map(path=>({path,...batched(answer(path),path)})); }};
};
const read=(one,over={})=>answeredAsAlone({paths:[settings,lists],alone:one.alone,batch:one.batch,wait:async()=>{},...over});

test('answers that hold still are compared once, each path in the order asked',async()=>{
 const one=engine();
 const answers=await read(one);
 assert.deepEqual(answers.map(answer=>answer.path),[settings,lists]);
 assert.deepEqual(one.asked.batch,[[settings,lists]]);
});

// The list is read alone, in the batch and alone again: reads 1, 2 and 3 of a round.
for(const [when,moveAt] of [['before the batch',2],['between the batch and the read alone, as in run 51197299243',3]])
 test(`a list the Engine finished fetching ${when} is asked again, and it alone`,async()=>{
  const one=engine({moveAt});
  const answers=await read(one);
  assert.deepEqual(one.asked.batch,[[settings,lists],[lists]]);
  assert.deepEqual(answers.map(answer=>answer.path),[settings,lists]);
  assert.deepEqual(answers[1].body,{models:['live']},'the answer kept is the one that was compared');
 });

test('a batch answer that differs while the Engine\'s own holds still fails at once, and is never asked again',async()=>{
 for(const [batched,said] of [[answer=>({...answer,body:{models:['another profile\'s']}}),/the same body as alone/],[answer=>({...answer,status:502}),/the same status as alone/]]) {
  const one=engine({batched:(answer,path)=>path===lists?batched(answer):answer});
  await assert.rejects(read(one),error=>said.test(error.message)&&error.message.includes(lists));
  assert.equal(one.asked.batch.length,1);
 }
});

test('a batch that is wrong after the list moved still fails',async()=>{
 const one=engine({moveAt:3,batched:(answer,path)=>path===lists?{...answer,body:{models:['built-in']}}:answer});
 await assert.rejects(read(one),/the same body as alone/);
 assert.equal(one.asked.batch.length,2);
});

test('a refused route is compared by its status alone',async()=>{
 let at=0;
 const answers=await answeredAsAlone({paths:[lists],alone:async()=>({status:404,body:{at:++at}}),batch:async paths=>paths.map(path=>({path,status:404,body:{}})),wait:async()=>{}});
 assert.equal(answers[0].status,404);
});

test('a batch with an answer missing or out of its place fails',async()=>{
 const one=engine();
 await assert.rejects(read({...one,batch:async paths=>(await one.batch(paths)).slice(1)}),/one answer for each path/);
 await assert.rejects(read({...one,batch:async paths=>(await one.batch(paths)).reverse()}),/one answer for each path/);
});

test('an Engine whose own answer never holds still fails, named, after the rounds it is given',async()=>{
 let at=0, waits=0;
 await assert.rejects(answeredAsAlone({paths:[lists],alone:async()=>({status:200,body:{at:++at}}),batch:async paths=>paths.map(path=>({path,status:200,body:{}})),rounds:4,wait:async()=>{ waits++; }}),
  error=>error.message.includes(lists)&&/4 rounds/.test(error.message));
 assert.equal(waits,3);
});
