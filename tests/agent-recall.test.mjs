import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentRecallAnswer } from '../lib/agent-recall.mjs';

// ADR 0072: gtmworks's answer to the plugin's ask, which past sessions an Agent may recall in a chat. Which they are is the
// database's (supabase/tests/agent_recall.sql); here, who may ask, for which Company, and what is taken.
const company='0b0e8b52-1111-4222-8333-444455556666', main=`co-${company.replaceAll('-','')}`, agent=`ag-${'a'.repeat(32)}`;
/** @param {string} profile @param {string|null} key @param {any} body */
async function ask(profile,key,body,{data=/** @type {any} */({own:['s-1'],others:[]}),error=/** @type {any} */(null)}={}) {
 const asked=[];
 const rows={select:()=>rows,eq:(/** @type {string} */ _name,/** @type {string} */ value)=>{ rows.found=value===agent?[{company_id:company}]:[]; return rows; },found:/** @type {any[]} */([]),then:(/** @type {any} */ done)=>done({data:rows.found,error:null})};
 const db={from:()=>rows,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ asked.push([name,args]); return {data,error}; }};
 const answer=await agentRecallAnswer(new Request('http://app/api/agent-recall',{method:'POST',headers:{...(key?{authorization:`Bearer ${key}`}:{}),'x-gtmworks-profile':profile},body:typeof body==='string'?body:JSON.stringify(body)}),{db,engine:async id=>({key:id===company?'key-one':'key-two'})});
 return {status:answer.status,body:await answer.json(),asked};
}

test('the Company is the key\'s and the profile\'s, never the ask\'s, and the database is asked with it', async () => {
 for(const profile of [main,agent]) {
  const {status,body,asked}=await ask(profile,'key-one',{sessions:['s-1','s-0'],target:agent,c:'another'});
  assert.deepEqual([status,body],[200,{recall:{own:['s-1'],others:[]}}]);
  assert.deepEqual(asked,[['agent_recall',{c:company,asking:profile,sessions:['s-1','s-0'],target:agent}]]);
 }
 assert.deepEqual((await ask(agent,'key-one',{sessions:[],target:main},{data:null})).body,{recall:null});
});

test('no key, another Company\'s, a profile of nobody, and an ask that is not one are refused before the database is asked', async () => {
 const right={sessions:['s-1'],target:agent};
 for(const [profile,key,body,status] of /** @type {[string,string|null,any,number][]} */([[agent,null,right,401],[agent,'key-two',right,403],[`ag-${'b'.repeat(32)}`,'key-one',right,403],
  [agent,'key-one','{',400],[agent,'key-one','null',400],[agent,'key-one',{sessions:'s-1',target:agent},400],[agent,'key-one',{sessions:['a b'],target:agent},400],[agent,'key-one',{sessions:[],target:'../x'},400],
  [agent,'key-one',{sessions:Array(201).fill('s'),target:agent},400],[agent,'key-one','x'.repeat(65*1024),413]])) {
  const answer=await ask(profile,key,body);
  assert.deepEqual([answer.status,answer.asked],[status,[]],JSON.stringify(body).slice(0,80));
 }
 assert.equal((await ask(agent,'key-one',right,{error:{code:'x'}})).status,503);
});
