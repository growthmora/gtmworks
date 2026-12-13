import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineRequest } from '../lib/engine/transport.mjs';
import { forgetKept, keptKey, keptRead } from '../lib/settings-part-kept.mjs';

// #3237 (from #3235, #1565): a Settings part's Engine read is the request's own. A browser that leaves the page (a reload,
// a click away) ends the request, and its read's Engine calls end with it: the Engine sees the call closed, and nothing
// is kept for a page that will never ask. The route runs with its database and permission check replaced, as
// conversation-knowledge.test.mjs runs it, and its part reads a held fake Engine through the real transport.
const require=createRequire(import.meta.url);
const server=require('next/server');
const [company,person]=['10000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];
beforeEach(()=>forgetKept());

/** A fake Engine whose every call is held until `release()`; `closed` settles when a held call's connection closes. */
async function heldEngine() {
 const held=[]; let seen; const asked=new Promise(resolve=>{ seen=resolve; });
 let closedOne; const closed=new Promise(resolve=>{ closedOne=resolve; });
 const engine=createServer((request,response)=>{
  held.push(response); seen();
  response.on('close',()=>{ if(!response.writableEnded) closedOne(); });
 });
 await new Promise(resolve=>engine.listen(0,'127.0.0.1',resolve));
 const address=`http://127.0.0.1:${engine.address().port}`;
 const release=()=>{ for(const one of held) if(!one.writableEnded&&!one.destroyed) one.end(JSON.stringify({ok:true})); };
 return {address,asked,closed,release,stop:()=>{ release(); engine.closeAllConnections(); engine.close(); }};
}

function loadRoute(address) {
 const chain={select:()=>chain,eq:()=>chain,is:()=>chain,order:()=>chain,maybeSingle:async()=>({data:{role:'owner'}})};
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})},from:()=>chain};
 const stub=()=>new Proxy({},{get:(_,key)=>key==='__esModule'?true:async()=>undefined});
 const given={
  'next/server':server,
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>true},
  // The knowledge part reads one Engine route through the real transport, and answers what the Engine said.
  '@/lib/company-knowledge-skill.mjs':{readKnowledge:async()=>{ const answer=await engineRequest({address,key:'k'},{path:'/v1/held'}); return {state:'found',parts:await answer.json()}; }},
  '@/lib/company-knowledge.mjs':require('../lib/company-knowledge.mjs'),
  '@/lib/member-roles.mjs':require('../lib/member-roles.mjs'),
  '@/lib/engine/handle.mjs':{inReadScope:work=>work(),companyEngine:async()=>null,seenAgents:async()=>[]},
  '@/lib/company-engine.mjs':{engineOf:async()=>({address})},
  '@/lib/uuid.mjs':require('../lib/uuid.mjs'),
  '@/lib/settings-overlay.mjs':require('../lib/settings-overlay.mjs'),
  '@/lib/settings-part-kept.mjs':require('../lib/settings-part-kept.mjs'),
  '@/lib/settings-part-good.mjs':require('../lib/settings-part-good.mjs'),
  '@/lib/diagnostics.mjs':require('../lib/diagnostics.mjs'),
 };
 const {outputText}=ts.transpileModule(readFileSync('app/api/settings-parts/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 runInNewContext(outputText,{exports,require:name=>given[name]??(name.startsWith('@/')?stub():require(name)),URL,URLSearchParams,Error,Response,Request,Headers,process,performance});
 return exports;
}
const key=address=>keptKey({company,engine:address,person,role:'owner',seen:[],part:'knowledge',days:7});
const ask=(route,signal)=>route.GET(new server.NextRequest(`http://app.test/api/settings-parts?company=${company}&part=knowledge`,signal?{signal}:{}));

test('a read the browser left closes its Engine call, and nothing is kept for it',async()=>{
 const engine=await heldEngine();
 try {
  const route=loadRoute(engine.address); const left=new AbortController();
  const answered=ask(route,left.signal);
  await engine.asked;
  left.abort();
  const closed=await Promise.race([engine.closed.then(()=>true),new Promise(resolve=>setTimeout(resolve,1000,false))]);
  assert.equal(closed,true,'the Engine sees the call closed once the browser left');
  engine.release();
  await answered;
  assert.equal(keptRead(key(engine.address)),null,'a read the browser left is not kept');
 } finally { engine.stop(); }
});

test('a read the browser stays for is answered and kept, as before',async()=>{
 const engine=await heldEngine();
 try {
  const route=loadRoute(engine.address);
  const answered=ask(route,new AbortController().signal);
  await engine.asked; engine.release();
  const body=await (await answered).json();
  assert.deepEqual(body.data,{state:'found',parts:{ok:true}});
  assert.deepEqual(keptRead(key(engine.address))?.data,{state:'found',parts:{ok:true}});
 } finally { engine.stop(); }
});

test('a call a read makes after the browser left is never sent, and the read is not good',async()=>{
 const engine=await heldEngine();
 try {
  const { measuredRead }=await import('../lib/settings-part-kept.mjs');
  const left=new AbortController(); left.abort();
  let asked=false; engine.asked.then(()=>{ asked=true; });
  const read=await measuredRead(()=>engineRequest({address:engine.address,key:'k'},{path:'/v1/held'}).then(()=>'answered',error=>error.cause),{signal:left.signal});
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual([read.value,read.good,asked],['failed',false,false]);
 } finally { engine.stop(); }
});
