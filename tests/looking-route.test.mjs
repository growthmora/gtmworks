import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as looking from '../lib/looking.mjs';
import * as uuid from '../lib/uuid.mjs';

// #5081: a person's page says that a chat is on their screen. The real route runs, with only who is signed in and where a
// request came from replaced.
function route(signedIn) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync('app/api/looking/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext}});
 const imports={'next/server':{NextResponse},'@/lib/supabase':{supabase:async()=>({auth:{getUser:async()=>({data:{user:signedIn?{id:signedIn}:null}})}})},
  '@/lib/app-origin.mjs':{crossSiteWrite:headers=>headers.get('sec-fetch-site')==='cross-site'},'@/lib/looking.mjs':looking,'@/lib/uuid.mjs':uuid,
  '@/lib/route-permissions.mjs':{routePermission:async(_db,_file,_method,_company,person)=>person?'allowed':'signedOut'}};
 runInNewContext(outputText,{exports,require:name=>imports[name],JSON,Number});
 return async(body,headers={})=>(await exports.POST(new Request('http://127.0.0.1/api/looking',{method:'POST',headers:{'content-type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)}))).status;
}

test('a page says for the person signed in alone that a chat is on their screen, and that it no longer is',async()=>{
 looking.forgetLooking();
 const sara=randomUUID(), other=randomUUID(), chat=randomUUID(), tab=randomUUID(); const say=route(sara);
 assert.equal(await say({chat,tab,at:1,looking:true,person:other}),204);
 assert.deepEqual([looking.isLooking(sara,chat),looking.isLooking(other,chat)],[true,false]);
 assert.equal(await say({chat,tab,at:2,looking:false}),204);
 assert.equal(looking.isLooking(sara,chat),false);
});

test('nobody signed in, another site, and words of another shape say nothing',async()=>{
 looking.forgetLooking();
 const sara=randomUUID(), chat=randomUUID(), good={chat,tab:randomUUID(),at:1,looking:true}; const say=route(sara);
 assert.equal(await route(null)(good),401);
 assert.equal(await say(good,{'sec-fetch-site':'cross-site'}),403);
 assert.equal(await say(good,{'content-type':'text/plain'}),403);
 for(const bad of ['{',{...good,chat:'x'},{...good,tab:7},{...good,at:1.5},{...good,looking:'yes'},{...good,more:'x'.repeat(500)}]) assert.equal(await say(bad),400);
 assert.equal(looking.isLooking(sara,chat),false);
});
