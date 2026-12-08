import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import './engine-records.mjs';
import { commentLimit } from '../lib/card-comment-limit.mjs';

// #1745: a Card's comment, answer or Send back reason past 20,000 characters is answered `cardTooLong`, never
// `cardInvalid`, by the routes themselves, before anything reaches the Engine. The real routes run with their database,
// Role check and board read replaced (as message-length.test.mjs runs the Conversation's routes); the over-long text is
// refused before either route asks for a Card, so no Engine record is needed.
const require=createRequire(import.meta.url);
const {NextRequest}=require('next/server');
const company='10000000-0000-0000-0000-000000000001', person='9a000000-0000-0000-0000-000000000001';
// The most raw body a Card text takes: six characters a string unit at worst, plus the fields beside it (guard.ts).
const overEnvelope=commentLimit*6+4096+1;

function loadRoute(file,given={}) {
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})},rpc:async()=>({data:[],error:null})};
 const imports={
  'next/server':require('next/server'),
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/route-permissions.mjs':{routePermission:async()=>'allowed'},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/company-board.mjs':{readCompanyBoard:async()=>({state:'missing',cards:[],main:null,lines:[]})},
  ...given,
 };
 const loadAt=url=>{
  const exports={};
  const {outputText}=ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
  const resolve=name=>{
   if(name in imports) return imports[name];
   if(name.startsWith('@/')) {
    const real=name.slice(2);
    return real.endsWith('.mjs')?require(`../${real}`):loadAt(new URL(`../${real}`,import.meta.url));
   }
   if(name.startsWith('.')) {
    const target=new URL(name,url);
    const found=/\.(ts|tsx|mjs|js)$/.test(target.pathname)?target:new URL(`${target.href}.ts`);
    return found.pathname.endsWith('.mjs')?require(fileURLToPath(found)):loadAt(found);
   }
   return require(name);
  };
  runInNewContext(outputText,{exports,require:resolve,URL,URLSearchParams,Error,Response,Request,Headers,process});
  return exports;
 };
 return loadAt(new URL(`../${file}`,import.meta.url));
}
const post=(route,path,body)=>route.POST(new NextRequest(`http://app.test${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));

test('the comments route answers a comment and an answer past 20,000 characters cardTooLong, and asks no Engine', async () => {
 const route=loadRoute('app/api/board/card/comments/route.ts');
 // 64,001 characters is past the old 64,000-unit envelope check too, and 124,097 is past the text routes' own envelope:
 // both say too long rather than the generic refusal.
 for(const body of ['x'.repeat(commentLimit+1),'x'.repeat(64001),'x'.repeat(overEnvelope)]) for(const answer of [false,true]) {
  const response=await post(route,'/api/board/card/comments',{company,card:'t_00000001',body,answer});
  assert.deepEqual([response.status,await response.json()],[400,{error:'cardTooLong'}]);
 }
 // A text at the limit whose JSON escapes take it past the old 64,000-unit check is not refused as too long.
 const escaped=await post(route,'/api/board/card/comments',{company,card:'t_00000001',body:'\u0001'.repeat(commentLimit)});
 assert.equal(escaped.status,503,'it reaches the Engine check, not an envelope refusal');
});

test('the review route answers a Send back reason past 20,000 characters cardTooLong, and asks no Engine', async () => {
 const route=loadRoute('app/api/board/card/review/route.ts');
 for(const reason of ['x'.repeat(commentLimit+1),'x'.repeat(64001),'x'.repeat(overEnvelope)]) {
  const response=await post(route,'/api/board/card/review',{company,card:'t_00000001',action:'sendBack',reason});
  assert.deepEqual([response.status,await response.json()],[400,{error:'cardTooLong'}]);
 }
});
