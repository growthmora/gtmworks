import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #2064: a Conversation says the Company knowledge its Agent is given as a part of Settings the Engine backs, read after
// the page (ADR 0030), in the knowledge section, so the same Roles read it and the messages never wait on it. The route
// runs with its database, permission check and Engine replaced, as message-length.test.mjs runs its route.
const require=createRequire(import.meta.url);
const server=require('next/server');
const [company,person]=['10000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];
function loadRoute({role='contributor',parts={}}={}) {
 const calls=[];
 const stub=name=>new Proxy({},{get:(_,key)=>key==='__esModule'?true:async(...args)=>{ calls.push([name,String(key),args]); return undefined; }});
 const chain={select:()=>chain,eq:()=>chain,is:()=>chain,order:()=>chain,maybeSingle:async()=>({data:{role}})};
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})},from:()=>chain};
 const given={
  'next/server':server,
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>true},
  '@/lib/company-knowledge-skill.mjs':{readKnowledge:async()=>{ calls.push(['readKnowledge']); return parts===null?{state:'failed',parts:null}:{state:'found',parts}; }},
  '@/lib/company-knowledge.mjs':require('../lib/company-knowledge.mjs'),
  '@/lib/member-roles.mjs':require('../lib/member-roles.mjs'),
  '@/lib/engine/handle.mjs':{inReadScope:work=>work(),readStats:()=>undefined,companyEngine:async()=>null,seenAgents:async()=>undefined},
  '@/lib/settings-part-sections.mjs':require('../lib/settings-part-sections.mjs'),
  '@/lib/uuid.mjs':require('../lib/uuid.mjs'),
  '@/lib/one-request.mjs':require('../lib/one-request.mjs'),
  '@/lib/shared-reads.mjs':require('../lib/shared-reads.mjs'),
  '@/lib/settings-sections.mjs':require('../lib/settings-sections.mjs'),
  // The part's read is measured and its log line written by the real modules (#2477); it has no Engine here to keep one from.
  '@/lib/settings-part-kept.mjs':require('../lib/settings-part-kept.mjs'),
  '@/lib/diagnostics.mjs':require('../lib/diagnostics.mjs'),
 };
 const {outputText}=ts.transpileModule(readFileSync('app/api/settings-parts/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 const load=name=>given[name]??(name.startsWith('@/')?stub(name):require(name));
 runInNewContext(outputText,{exports,require:load,URL,URLSearchParams,Error,Response,Request,Headers,process,performance});
 return {route:exports,calls};
}
const ask=route=>route.GET(new server.NextRequest(`http://app.test/api/settings-parts?company=${company}&part=knowledgePages`));

test('a contributor reads the pages that hold text, in the pages\' order', async () => {
 const {route}=loadRoute({parts:{products:'A workshop on Saturday.',voice:'Warm.'}});
 const answer=await ask(route);
 assert.equal(answer.status,200);
 const body=await answer.json();
 assert.deepEqual(body.data,{state:'found',pages:['voice','products']});
 assert.equal(typeof body.readAt,'number');
});

test('a Viewer is refused the knowledge section, and a read that failed names no page', async () => {
 const viewer=loadRoute({role:'viewer',parts:{voice:'Warm.'}});
 const refused=await ask(viewer.route);
 assert.deepEqual([refused.status,await refused.json()],[403,{error:'settingNotAllowed'}]);
 assert.deepEqual(viewer.calls.filter(([name])=>name==='readKnowledge'),[]);
 const failed=loadRoute({parts:null});
 assert.deepEqual((await (await ask(failed.route)).json()).data,{state:'failed',pages:[]});
});
