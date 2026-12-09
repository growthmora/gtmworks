import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #2064: the newest page of a Conversation's messages carries the Company knowledge's pages that hold text, which every
// reply of the page was given. The pages before it keep the page the browser already drew, so only the newest read asks
// the Engine; a read that failed or holds no page says nothing. The route runs with its database, permission check and
// Engine replaced, as message-length.test.mjs runs it.
const require=createRequire(import.meta.url);
const server=require('next/server');
const [company,conversation,person]=['10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];
function loadRoute({parts}={}) {
 const calls=[];
 const stub=name=>new Proxy({},{get:(_,key)=>key==='__esModule'?true:async(...args)=>{ calls.push([name,String(key),args]); return undefined; }});
 const chain={select:()=>chain,eq:()=>chain,order:()=>chain,maybeSingle:async()=>({data:{id:company,name:'Agents Test'},error:null})};
 const db={auth:{getUser:async()=>({data:{user:{id:person}}}),getSession:async()=>({data:{session:null}})},from:()=>chain,rpc:async()=>({data:true})};
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>true,routePermission:async()=>'allowed'},
  '@/lib/diagnostics.mjs':{logActionFailure:()=>{}},
  '@/lib/conversation-messages':{conversationMessagesPage:async()=>({state:'found',messages:[],nextOffset:0,hasMore:false}),conversationUsage:async()=>null},
  '@/lib/company-knowledge-skill.mjs':{readKnowledge:async()=>{ calls.push(['readKnowledge']); return parts===undefined?{state:'failed',parts:null}:{state:'found',parts}; }},
  '@/lib/engine.mjs':{},
 };
 const real=name=>name.startsWith('@/lib/')&&name.endsWith('.mjs')&&!(name in imports);
 const {outputText}=ts.transpileModule(readFileSync('app/api/conversations/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 const load=name=>imports[name]??(real(name)?require(name.replace(/^@\//,'../')):name.startsWith('@/')?stub(name):require(name));
 runInNewContext(outputText,{exports,require:load,URL,URLSearchParams,Error,Response,Request,Headers,process});
 return {route:exports,calls};
}
const read=(route,offset=0)=>route.GET(new server.NextRequest(`http://app.test/api/conversations?company=${company}&conversation=${conversation}&intent=read&offset=${offset}&limit=50`));

test('the newest page carries the knowledge pages that hold text, in their order', async () => {
 const {route}=loadRoute({parts:{products:'A workshop on Saturday.',voice:'Warm.'}});
 const answer=await read(route);
 assert.equal(answer.status,200);
 assert.deepEqual(await answer.json(),{state:'found',messages:[],nextOffset:0,hasMore:false,knowledge:['voice','products']});
});

test('an older page asks for no knowledge, and a read that holds no page or failed carries none', async () => {
 const older=loadRoute({parts:{voice:'Warm.'}});
 assert.deepEqual(await (await read(older.route,50)).json(),{state:'found',messages:[],nextOffset:0,hasMore:false});
 assert.deepEqual(older.calls.filter(([name])=>name==='readKnowledge'),[]);
 for(const parts of [{},undefined]) assert.ok(!('knowledge' in await (await read(loadRoute({parts}).route)).json()),String(parts));
});
