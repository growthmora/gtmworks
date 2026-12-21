import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #3980: the projects read names the reader the page was drawn for, so a read for another session is refused as the
// sidebar's poll is, never kept under this reader's key. The real route runs with only its I/O replaced (as
// sidebar-view-route.test.mjs does).
const company='c3980000-0000-4000-8000-000000000001';
const other='c3980000-0000-4000-8000-000000000002';
const omar='a3980000-0000-4000-8000-000000000001', sara='a3980000-0000-4000-8000-000000000002', nour='a3980000-0000-4000-8000-000000000003';
const require=createRequire(import.meta.url);
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return exports;
}

// The server: `members` the Companies each person is a Member of; the projects read is counted, never touched by a
// refused request.
function server({members={[omar]:[company],[sara]:[company]}}={}) {
 const calls=[];
 const client=person=>({auth:{getUser:async()=>({data:{user:person?{id:person}:null}})}});
 const browser=(person,drawnFor=person)=>{
  const {NextRequest}=require('next/server');
  const route=load('app/api/projects/route.ts',{
   '@/lib/supabase':{supabase:async()=>client(person)},
   '@/lib/route-permissions.mjs':{
    routeAllowed:async(db,file,method,asked,who)=>{ assert.equal(file,'app/api/projects/route.ts'); assert.equal(method,'GET'); return (members[who]??[]).includes(asked); },
   },
   '@/lib/conversation-projects.mjs':{
    sidebarProjects:async(db,{company:asked,person:who})=>{
     calls.push([asked,who]);
     return {agents:[{agent:'a-1',name:'Reach',projects:[{id:'p1',name:'Launch',folder:'launch',color:null,hidden:false,active:false,conversations:[]}]}]};
    },
   },
  });
  const answered=async answer=>({status:answer.status,body:await answer.json()});
  return {
   read:async(at=company)=>answered(await route.GET(new NextRequest(`http://app.test/api/projects?company=${at}&person=${drawnFor}`))),
  };
 };
 return {browser,calls};
}

test('a projects read for another session is refused, and the same request for its own reader answers the projects (#3980)', async () => {
 const {browser,calls}=server();
 const stale=browser(sara,omar);
 assert.deepEqual(await stale.read(),{status:409,body:{error:'readerChanged'}});
 assert.equal(calls.length,0,'a refused read never reached the projects');
 const own=browser(omar);
 const read=await own.read();
 assert.equal(read.status,200);
 assert.deepEqual(read.body,{agents:[{agent:'a-1',name:'Reach',projects:[{id:'p1',name:'Launch',folder:'launch',color:null,hidden:false,active:false,conversations:[]}]}]});
 assert.deepEqual(calls,[[company,omar]]);
 const outsider=browser(nour);
 assert.equal((await outsider.read()).status,403);
 assert.equal(calls.length,1);
 assert.equal((await browser(null).read()).status,401);
 assert.equal((await browser(omar).read(other)).status,403);
});
