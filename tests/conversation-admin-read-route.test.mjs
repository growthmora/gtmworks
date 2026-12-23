import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { registerHooks } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { isUuid } from '../lib/uuid.mjs';

// #3902: the Conversation read routes let an Administrator read another Member's and another Administrator's Conversation,
// and refuse a Manager, a Contributor and a Viewer not the owner (404, as for a Conversation that is not theirs today).
registerHooks({resolve(specifier,context,next) {
 return specifier==='server-only'?{url:'data:text/javascript,export {};',shortCircuit:true}:next(specifier,context);
}});
const access=await import('../lib/conversation-access.ts');
const require=createRequire(import.meta.url);
const server=require('next/server');

const company='10000000-0000-4000-8000-000000000001';
const people={owner:'20000000-0000-4000-8000-000000000001',admin2:'20000000-0000-4000-8000-000000000002',manager:'20000000-0000-4000-8000-000000000003',contributor:'20000000-0000-4000-8000-000000000004',viewer:'20000000-0000-4000-8000-000000000005',otherContributor:'20000000-0000-4000-8000-000000000006'};
const roles={[people.owner]:'owner',[people.admin2]:'owner',[people.manager]:'manager',[people.contributor]:'contributor',[people.viewer]:'viewer',[people.otherContributor]:'contributor'};
const memberChat='c3902000-0000-4000-8000-000000000001',adminChat='c3902000-0000-4000-8000-000000000002';
const chats=[
 {id:memberChat,company_id:company,person_id:people.contributor,agent_id:'a3902000-0000-4000-8000-000000000001',agent_name:'Lead',hermes_session_id:'s-member',lead_opening:false,created_at:'2026-12-20T10:00:00Z'},
 {id:adminChat,company_id:company,person_id:people.admin2,agent_id:'a3902000-0000-4000-8000-000000000001',agent_name:'Lead',hermes_session_id:'s-admin',lead_opening:false,created_at:'2026-12-20T10:00:00Z'},
];

function loadRoute(caller,permission='allowed') {
 const db={auth:{getUser:async()=>({data:{user:caller?{id:caller}:null}})},
  rpc:async(name,args)=>{
   if(name==='is_company_owner') return {data:roles[caller]==='owner'&&args.c===company,error:null};
   return {data:null,error:{message:`unexpected ${name}`}};
  },
  from:table=>{
   const filter={table,filters:[]};
   const chain={select:()=>chain,eq:(column,value)=>{filter.filters.push([column,value]);return chain;},in:()=>chain,order:()=>chain,limit:()=>chain,range:()=>chain,not:()=>chain,
    maybeSingle:async()=>{
     if(table==='companies') return {data:filter.filters.every(([k,v])=>k==='id'&&v===company)?{id:company,name:'RS Learning'}:null,error:null};
     if(table==='conversations') return {data:chats.find(row=>filter.filters.every(([k,v])=>row[k]===v))??null,error:null};
     return {data:null,error:null};
    }};
   return chain;
  }};
 const stub=()=>new Proxy({},{get:(_,key)=>key==='__esModule'?true:async()=>null});
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/conversation-access':access,
  '@/lib/conversation-messages':{conversationMessagesPage:async()=>({state:'found',messages:[{id:1,author:'person',author_name:'Mona',body:'Hello',created_at:'2026-12-21T00:00:00Z'}],nextOffset:1,hasMore:false}),conversationUsage:async()=>({input:1,output:2})},
  '@/lib/conversation-branch':{conversationBranches:async()=>({may:false,complete:true,from:null,branches:[]}),branchConversation:async()=>({state:'refused',error:'conversationFailed',status:500})},
  '@/lib/route-permissions.mjs':{routePermission:async()=>permission},
  '@/lib/uuid.mjs':{isUuid},
  '@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@supabase/supabase-js':{createClient:()=>db},
  '@/lib/attachments.mjs':{attachedLink:()=>null,bodyLengthRefused:()=>false,imageMarkerRefusal:'x',imageMarkerWords:()=>false,maxLinkedChats:1,maxLinks:1,turnFileRefusal:()=>'',turnFilesProblem:()=>null,turnRequestBytes:1},
  '@/lib/outside-assistant.mjs':{assistantMarkRefusal:'x',assistantMarkWords:()=>false},
  '@/lib/conversation-commands.mjs':{attachedCommandRefusal:async()=>null},
  '@/lib/conversation-start.mjs':{takenSend:()=>null},
  '@/lib/conversation-send':{sendToEngine:async()=>({state:'refused',error:'conversationFailed',status:400})},
  '@/lib/conversation-session-marks':{unarchiveOnWrite:async()=>null},
  '@/lib/conversation-steer':{answerConversationTurn:async()=>({error:'questionClosed',status:409}),armConversationRetry:async()=>({error:'conversationNotFound',status:404}),permitConversationTurn:async()=>({error:'permissionClosed',status:409}),steerConversationTurn:async()=>({error:'steerNotRunning',status:409}),stopConversationTurn:async()=>({error:'conversationNotFound',status:404})},
  '@/lib/conversation-react':{reactToReply:async()=>({error:'conversationNotFound',status:404})},
  '@/lib/conversation-rerun':{rerunConversation:async()=>({state:'refused',error:'conversationNotFound',status:404})},
  '@/lib/ready-roles':{isRoleId:()=>false,readyRoleAsk:()=>''},
  '@/lib/message-reactions.mjs':{isReaction:()=>false},
  '@/lib/conversation-links.mjs':{linkable:()=>false},
  '@/lib/message-length.mjs':{messageJsonChars:1000,messageTooLong:()=>false},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/diagnostics.mjs':{logActionFailure:()=>{}},
  '@/lib/engine.mjs':{},
 };
 const {outputText}=ts.transpileModule(readFileSync('app/api/conversations/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 runInNewContext(outputText,{exports,require:name=>imports[name]??(name.startsWith('@/')?stub(name):require(name)),URL,URLSearchParams,Error,Response,Request,Headers,process});
 return exports;
}
const get=(route,person,conversation,intent)=>route.GET(new server.NextRequest(`http://app.test/api/conversations?company=${company}&conversation=${conversation}&intent=${intent}&offset=0&limit=50`));

test('an Administrator reads another Member\'s and another Administrator\'s Conversation, and a Manager, a Contributor and a Viewer are refused 404',async()=>{
 for(const intent of ['read','usage']) {
  for(const [who,chat] of [[people.owner,memberChat],[people.owner,adminChat],[people.admin2,memberChat]]) {
   const response=await get(loadRoute(who),who,chat,intent);
   assert.equal(response.status,200,`${intent}: ${who} reads ${chat}`);
   const body=await response.json();
   if(intent==='read') assert.equal(body.state,'found');
   if(intent==='usage') assert.deepEqual(body.usage,{input:1,output:2});
  }
  for(const who of [people.manager,people.otherContributor,people.viewer]) {
   const response=await get(loadRoute(who),who,memberChat,intent);
   assert.equal(response.status,404,`${intent}: ${roles[who]} ${who} is refused`);
   assert.deepEqual(await response.json(),{error:'conversationNotFound'});
  }
 }
 const own=await get(loadRoute(people.contributor),people.contributor,memberChat,'read');
 assert.equal(own.status,200,'the owner still reads their own Conversation');
});
