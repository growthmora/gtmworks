import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { messageChars, messageTooLong } from '../lib/message-length.mjs';

// #1585: a message past the limit of one message is answered with its own refusal (`conversationTooLong`), never the
// failed send's, by the Conversation's route, the Team chat's and the typed-command route; and a message within the
// limit is never refused for how its JSON escapes it. The routes run with their database, permission check and Engine
// replaced (as agent-memory.test.mjs runs its routes).
const require=createRequire(import.meta.url);
const server=require('next/server');
const {NextRequest}=server;
const [company,conversation,agent,sendKey,person]=['10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];

// Every module the route names that the test does not give answers with a function whose call is recorded.
function loadRoute(file,given) {
 const calls=[];
 const stub=name=>new Proxy({},{get:(_,key)=>key==='__esModule'?true:async(...args)=>{ calls.push([name,String(key),args]); return given.answers?.[key]?.(...args); }});
 const db={auth:{getUser:async()=>({data:{user:{id:person}}}),getSession:async()=>({data:{session:null}})},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:company,name:'Agents Test'}})})})}),rpc:async()=>({data:true})};
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>true,routePermission:async()=>'allowed'},
  '@/lib/diagnostics.mjs':{logActionFailure:()=>{}},
  ...given.imports,
 };
 const real=name=>name.startsWith('@/lib/')&&name.endsWith('.mjs')&&!(name in imports);
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 const load=name=>imports[name]??(real(name)?require(name.replace(/^@\//,'../')):name.startsWith('@/')?stub(name):require(name));
 runInNewContext(outputText,{exports,require:load,URL,URLSearchParams,Error,Response,Request,Headers,process});
 return {route:exports,calls};
}
// The modules the Conversation's route reads that are TypeScript, or reach the Engine, answer as the test says.
const conversationRoute=()=>loadRoute('app/api/conversations/route.ts',{imports:{
 '@/lib/conversation-start.mjs':{turnsOnSocket:async()=>true},
 '@/lib/conversation-commands.mjs':{attachedCommandRefusal:async()=>null},
 '@/lib/engine.mjs':{},
}, answers:{sendToEngine:()=>({state:'started',run:'run-1'}),unarchiveOnWrite:()=>null,readyRoleAsk:()=>''}});
const post=(route,path,body)=>route.POST(new NextRequest(`http://app.test${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
const sentToEngine=calls=>calls.filter(([,key])=>key==='sendToEngine');

test('the rule: 20,000 characters go, one more does not', () => {
 assert.equal(messageChars,20000);
 assert.equal(messageTooLong('x'.repeat(20000)),false);
 assert.equal(messageTooLong('x'.repeat(20001)),true);
});

test('the Conversation\'s route answers a message of 20,001 characters `conversationTooLong`, and sends nothing', async () => {
 const {route,calls}=conversationRoute();
 const answer=await post(route,'/api/conversations',{company,conversation,sendKey,message:'x'.repeat(messageChars+1)});
 assert.equal(answer.status,400);
 assert.deepEqual(await answer.json(),{error:'conversationTooLong'});
 assert.deepEqual(sentToEngine(calls),[]);
 // A steer, a typed answer (or a part of one) and an edit past the limit say the same, and so does a body past the
 // JSON allowance.
 const long='x'.repeat(messageChars+1);
 for(const body of [{intent:'steer',run:'run-1',text:long},{intent:'answer',run:'run-1',question:'q-1',text:long},
  {intent:'answer',run:'run-1',question:'q-1',parts:[{skip:true},{text:long}]},{intent:'edit',row:3,sendKey,message:long},
  {sendKey,message:'\u0001'.repeat(messageChars*7)}]) {
  const refused=await post(route,'/api/conversations',{company,conversation,...body});
  assert.deepEqual([refused.status,await refused.json()],[400,{error:'conversationTooLong'}],JSON.stringify(body).slice(0,60));
 }
 assert.deepEqual(sentToEngine(calls),[]);
});

test('a message of exactly 20,000 characters of line breaks and double quotes is taken: escaping never refuses it', async () => {
 const {route,calls}=conversationRoute();
 for(const message of ['\n"'.repeat(messageChars/2),'\u0001'.repeat(messageChars)]) {
  calls.length=0;
  const answer=await post(route,'/api/conversations',{company,conversation,sendKey,agent,message,links:Array.from({length:10},(_,i)=>`https://example.com/${'p'.repeat(1900)}/${i}`)});
  assert.equal(answer.status,200,JSON.stringify(await answer.clone().json()));
  assert.deepEqual(await answer.json(),{conversation,run:'run-1',engine:true});
  assert.equal(sentToEngine(calls).length,1);
  assert.equal(sentToEngine(calls)[0][2][2].message,message,'the words reach the Engine as they were written');
 }
});

test('the Team chat\'s route answers a message of 20,001 characters `conversationTooLong`, and sends nothing', async () => {
 const {route,calls}=loadRoute('app/api/team-chat/route.ts',{answers:{sendTeamChat:()=>({state:'started',run:'run-1',engine:null})}});
 const answer=await post(route,'/api/team-chat',{company,agent,sendKey,message:'x'.repeat(messageChars+1)});
 assert.deepEqual([answer.status,await answer.json()],[400,{error:'conversationTooLong'}]);
 assert.deepEqual(calls.filter(([,key])=>key==='sendTeamChat'),[]);
 const taken=await post(route,'/api/team-chat',{company,agent,sendKey,message:'\n"'.repeat(messageChars/2)});
 assert.equal(taken.status,202);
});

test('the typed-command route answers a message of 20,001 characters `conversationTooLong`, and runs nothing', async () => {
 const {route,calls}=loadRoute('app/api/conversation-commands/route.ts',{imports:{'@/lib/conversation-commands.mjs':{runConversationCommand:async(...args)=>{ calls.push(['commands','runConversationCommand',args]); return {state:'words'}; }}}});
 const answer=await post(route,'/api/conversation-commands',{company,conversation,sendKey,text:`/goal ${'x'.repeat(messageChars)}`});
 assert.deepEqual([answer.status,await answer.json()],[400,{error:'conversationTooLong'}]);
 assert.deepEqual(calls,[]);
 const taken=await post(route,'/api/conversation-commands',{company,conversation,sendKey,text:`/goal ${'"'.repeat(messageChars-6)}`});
 assert.deepEqual([taken.status,await taken.json()],[200,{state:'words'}]);
 assert.equal(calls.length,1);
});
