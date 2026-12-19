import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameThroughGate, gateHeaders } from '../addons/plan-board/contract.mjs';
import { companyAiHeaders } from '../lib/plan-board-ai.mjs';
import { page, wordsOf } from '../addons/plan-board/pages.mjs';

// #3704: Company-wide AI reaches the Plan board as one header, `x-gtmworks-company-ai: off`, read as `companyAi`.
const key='ab'.repeat(32);
const base={[gateHeaders.key]:key,[gateHeaders.person]:'11111111-1111-4111-8111-111111111111',[gateHeaders.company]:'22222222-2222-4222-8222-222222222222',
 [gateHeaders.role]:'owner',[gateHeaders.prefix]:'/c/rs/plan/addon'};
test('the header is named x-gtmworks-company-ai and AI is on unless it says off',()=>{
 assert.equal(gateHeaders.companyAi,'x-gtmworks-company-ai');
 assert.equal(cameThroughGate(base,key)?.companyAi,true);
 assert.equal(cameThroughGate({...base,[gateHeaders.companyAi]:'off'},key)?.companyAi,false);
 assert.equal(cameThroughGate({...base,[gateHeaders.companyAi]:'on'},key)?.companyAi,true);
});
test('an Agent route carries the header only when the database says AI is off',async()=>{
 const ask=data=>({rpc:async(name,args)=>{ assert.equal(name,'company_ai_on'); assert.deepEqual(args,{c:'c'}); return {data,error:null}; }});
 assert.deepEqual(await companyAiHeaders(ask(false),'c'),{'x-gtmworks-company-ai':'off'});
 assert.deepEqual(await companyAiHeaders(ask(true),'c'),{});
 assert.deepEqual(await companyAiHeaders({rpc:async()=>({data:null,error:{message:'down'}})},'c'),{});
 assert.deepEqual(await companyAiHeaders({rpc:async()=>{ throw new Error('x'); }},'c'),{});
});

test('Company AI off reaches the Add-on\'s pages, which offer no AI act or board by AI, and its refusal has its words',()=>{
 const off=cameThroughGate({...base,[gateHeaders.companyAi]:'off'},key);
 assert.ok(off);
 assert.match(page(off,'Boards','<main></main>',true),/<body [^>]*data-company-ai="off"/);
 const on=cameThroughGate(base,key);
 assert.ok(on);
 assert.doesNotMatch(page(on,'Boards','<main></main>',true),/data-company-ai/);
 assert.equal(wordsOf()('actCompanyAiOff'),'Your Company\'s Administrator turned AI off for the Company.');
});
