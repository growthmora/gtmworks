import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// #4225: every route of a chat tells signed out, refused and could not be checked apart. A page open after its session ended
// used to read "not found", and a Role whose read failed was told as "your role cannot".
const require=createRequire(import.meta.url);
const server=require('next/server');
const company='10000000-0000-0000-0000-000000000001'; const conversation='20000000-0000-0000-0000-000000000001';
const agent='30000000-0000-0000-0000-000000000001'; const key='40000000-0000-0000-0000-000000000001';

// Every module the route names that the test does not give is one whose calls are recorded, so a refused act reaches none.
function load(file,{user=true,permission='allowed',unread=false}) {
 const calls=[];
 const stub=name=>new Proxy({},{get:(_,each)=>each==='__esModule'?true:async()=>{ calls.push(`${name} ${String(each)}`); return null; }});
 const db={auth:{getUser:async()=>({data:{user:user?{id:'9a000000-0000-0000-0000-000000000001'}:null}}),getSession:async()=>({data:{session:null}})},
  from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>unread?{data:null,error:{message:'timeout'}}:{data:{id:company,name:'Agents Test'},error:null}})})})};
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/route-permissions.mjs':{routePermission:async()=>permission},
  '@/lib/uuid.mjs':require('../lib/uuid.mjs'),
  '@/lib/one-request.mjs':require('../lib/one-request.mjs'),
  '@/lib/message-length.mjs':require('../lib/message-length.mjs'),
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/diagnostics.mjs':{logActionFailure:()=>{}},
  '@/lib/attachments.mjs':require('../lib/attachments.mjs'),
  '@/lib/carried-boards.mjs':require('../lib/carried-boards.mjs'),
  '@/lib/carried-check.mjs':(({carriedAsked,boardAsked,carriedJsonChars})=>new Proxy({carriedAsked,boardAsked,carriedJsonChars},{get:(own,each)=>own[each]??stub('@/lib/carried-check.mjs')[each]}))(require('../lib/carried-check.mjs')),
  '@/lib/message-reactions.mjs':require('../lib/message-reactions.mjs'),
  '@/lib/outside-assistant.mjs':require('../lib/outside-assistant.mjs'),
  '@/lib/team-chat':new Proxy({teamChatChoices:['once','session','deny']},{get:(own,each)=>own[each]??stub('@/lib/team-chat')[each]}),
 };
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 runInNewContext(outputText,{exports,require:name=>imports[name]??(name.startsWith('@/')?stub(name):require(name)),URL,URLSearchParams,Error,Response,Request,Headers,ReadableStream,TextEncoder,AbortController,process,setTimeout,clearTimeout,setInterval,clearInterval});
 return {route:exports,calls};
}
const posted=(path,body)=>route=>route.POST(new server.NextRequest(`http://app.test${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
const read=path=>route=>route.GET(new server.NextRequest(`http://app.test${path}`));
const acts=[
 ['app/api/conversations/route.ts','a message',posted('/api/conversations',{company,conversation,sendKey:key,message:'Hello'}),'conversationUnchecked','conversationNotAllowed'],
 ['app/api/conversation-live/route.ts','a Conversation\'s live read',read(`/api/conversation-live?company=${company}&conversation=${conversation}`),'conversationUnchecked','conversationNotAllowed'],
 ['app/api/conversation-commands/route.ts','a typed command',posted('/api/conversation-commands',{company,conversation,sendKey:key,text:'/usage'}),'conversationFailed','conversationNotAllowed'],
 ['app/api/team-chat/route.ts','a Team chat\'s read',read(`/api/team-chat?company=${company}&agent=${agent}`),'teamChatUnread','teamChatNotAllowed'],
 ['app/api/team-chat/route.ts','a Team chat\'s message',posted('/api/team-chat',{company,agent,sendKey:key,message:'Hello'}),'teamChatFailed','teamChatNotAllowed'],
 ['app/api/team-chat-commands/route.ts','a Team chat\'s commands',read(`/api/team-chat-commands?company=${company}&agent=${agent}`),'teamChatCommandsUnread','teamChatNotAllowed'],
 ['app/api/team-chat-commands/route.ts','a command typed in a Team chat',posted('/api/team-chat-commands',{company,agent,sendKey:key,text:'/plan'}),'teamChatCommandUnreached','teamChatNotAllowed'],
 ['app/api/team-chat-live/route.ts','a Team chat\'s live read',read(`/api/team-chat-live?company=${company}&agent=${agent}`),'teamChatUnread','teamChatNotAllowed'],
 ['app/api/team-chat-stop/route.ts','a Team chat\'s Stop',posted('/api/team-chat-stop',{company,agent}),'teamChatStopFailed','teamChatNotAllowed'],
 ['app/api/team-chat-react/route.ts','a reaction in a Team chat',posted('/api/team-chat-react',{company,agent,message:7,reaction:'good'}),'teamChatReactFailed','teamChatNotAllowed'],
 ['app/api/team-chat-readers/route.ts','who may be mentioned in a Team chat',read(`/api/team-chat-readers?company=${company}&agent=${agent}`),'teamChatFailed','teamChatNotAllowed'],
 ['app/api/team-chat-mentions/route.ts','a person\'s mentions',read(`/api/team-chat-mentions?company=${company}`),'mentionsFailed','mentionsNotAllowed'],
 ['app/api/team-chat-mentions/route.ts','a mention marked read',posted('/api/team-chat-mentions',{company,read:true,message:null}),'mentionsFailed','mentionsNotAllowed'],
 ['app/api/team-chat-answer/route.ts','an answer to a Team chat\'s card',posted('/api/team-chat-answer',{company,agent,prompt:'q-1',parts:[{text:'Yes'}]}),'teamChatAnswerFailed','teamChatNotAllowed'],
 ['app/api/carried-board/route.ts','the board beside a chat',read(`/api/carried-board?company=${company}&agent=${agent}&kind=kanban&board=default`),'carriedUnread','carriedNotAllowed'],
];
for(const [file,what,ask,unchecked,refused] of acts) test(`${what}: signed out, could not be checked and refused are three answers, and none of them acts`,async()=>{
 for(const [as,status,error] of [[{user:false},401,'signedOut'],[{permission:'failed'},503,unchecked],[{permission:'refused'},403,refused]]) {
  const {route,calls}=load(file,as);
  const answer=await ask(route);
  assert.equal(answer.status,status);
  assert.deepEqual(await answer.json(),{error});
  assert.deepEqual(calls,[]);
 }
});

test('a Company whose read failed is not told as not found',async()=>{
 const {route,calls}=load('app/api/conversations/route.ts',{unread:true});
 const answer=await posted('/api/conversations',{company,conversation,sendKey:key,message:'Hello'})(route);
 assert.equal(answer.status,503);
 assert.deepEqual(await answer.json(),{error:'conversationUnchecked'});
 assert.deepEqual(calls,[]);
});
