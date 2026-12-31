import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #5795: a person's open tabs are kept for them on the install. The real route runs with only its I/O replaced, over rows kept
// as public.keep_open_tabs keeps them (supabase/tests/open_tabs.sql proves that function itself).
const company='c5795000-0000-4000-8000-000000000001', other='c5795000-0000-4000-8000-000000000002';
const sara='a5795000-0000-4000-8000-000000000001', nour='a5795000-0000-4000-8000-000000000002';
const chat='conversations/d5795000-0000-4000-8000-000000000001', made=n=>`e5795000-0000-4000-8000-00000000000${n}`;
const require=createRequire(import.meta.url);
function server({permission='allowed',failing=false}={}) {
 const rows=new Map();
 const as=person=>{
  const db={auth:{getUser:async()=>({data:{user:person?{id:person}:null}})},rpc:async(name,args)=>{
   assert.equal(name,'keep_open_tabs'); if(failing) return {data:null,error:{message:'down'}};
   const key=`${person} ${args.c}`, kept=rows.get(key)??{revision:null,tabs:[]};
   if(args.was===kept.revision) rows.set(key,{revision:args.made,tabs:[...args.tabs]});
   return {data:rows.get(key)??kept,error:null};
  }};
  const exports={}, imports={'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':{routePermission:async(_db,file,method,asked)=>{ assert.deepEqual([file,method],['app/api/open-tabs/route.ts','POST']); return asked===company?permission:'refused'; }}};
  const {outputText}=ts.transpileModule(readFileSync('app/api/open-tabs/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
  runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),Response,Request,Headers});
  const {NextRequest}=require('next/server');
  return async body=>{ const answer=await exports.POST(new NextRequest('http://app.test/api/open-tabs',{method:'POST',body:typeof body==='string'?body:JSON.stringify({company,person,was:null,revision:made(1),tabs:['chat'],...body})})); return {status:answer.status,body:await answer.json()}; };
 };
 return {as,rows};
}

test('a device\'s tabs are kept over the list it last read; over another, it is answered with what is kept and nothing is written (#5795)',async()=>{
 const {as}=server(); const laptop=as(sara), computer=as(sara);
 assert.deepEqual(await laptop({tabs:['chat',chat]}),{status:200,body:{revision:made(1),tabs:['chat',chat]}});
 assert.deepEqual(await computer({revision:made(2),tabs:['chat?new=agent']}),{status:200,body:{revision:made(1),tabs:['chat',chat]}},'a first write from a second device');
 assert.deepEqual(await computer({was:made(1),revision:made(3),tabs:[chat]}),{status:200,body:{revision:made(3),tabs:[chat]}});
 assert.deepEqual((await as(nour)({tabs:[]})).body,{revision:made(1),tabs:[]},'another person has a list of their own');
});

test('only a list of addresses is kept, each one a tab has: a title, a tab with one, or any other page is refused (#5795)',async()=>{
 const {as,rows}=server(); const ask=as(sara);
 for(const tabs of [['Spring brief'],[`${chat} Spring brief`],[{key:chat,title:'Spring brief'}],['settings'],[null],'chat',undefined,Array.from({length:51},()=>'chat')]) assert.equal((await ask({tabs})).status,400,JSON.stringify(tabs));
 for(const wrong of [{company:'pq'},{revision:'1'},{was:7},{was:undefined}]) assert.equal((await ask(wrong)).status,400,JSON.stringify(wrong));
 assert.equal((await ask('no json')).status,400);
 assert.equal(rows.size,0);
});

test('one signed out, a page drawn for another person, one of another Company and a read that failed each keep nothing and are told apart (#5795)',async()=>{
 const {as,rows}=server();
 assert.equal((await as(null)({})).status,401);
 assert.equal((await as(sara)({person:nour})).status,409);
 assert.equal((await as(sara)({company:other})).status,404);
 assert.equal((await server({permission:'failed'}).as(sara)({})).status,503);
 assert.equal((await server({failing:true}).as(sara)({})).status,503);
 assert.equal(rows.size,0);
});
