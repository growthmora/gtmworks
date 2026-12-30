import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { sessionEnded } from '../lib/cookie-session.mjs';
import { signedInPeople as screenPeople } from '../lib/screen-stream.mjs';
import { signedInPeople as boardPeople } from '../lib/board-stream.mjs';
import { signedInPeople as wakePeople } from '../lib/wake-stream.mjs';
import { signedInPeople as whiteboardPeople } from '../lib/whiteboards/stream.mjs';
import { whileAllowed } from '../lib/team-chat-live.mjs';
import { untilMoved } from '../lib/holding.mjs';

// What stays open while a person reads it ends with their right to read it: a private chat's live read asks again, while
// it is open, what let the reader in, and every live read asks whether the session has ended, since the database's API
// takes a signed-out session's token until it runs out.
const require=createRequire(import.meta.url);
const server=require('next/server');
const company='10000000-0000-0000-0000-000000000001', conversation='20000000-0000-0000-0000-000000000001', agent='30000000-0000-0000-0000-000000000001', reader='9a000000-0000-0000-0000-000000000001';

/** The route with a Turn that goes on for as long as it is read; `now` is what the database says of the reader, changed while the read is open. */
function liveRead(now) {
 const stub=new Proxy({},{get:(_,each)=>each==='__esModule'?true:async()=>null});
 const db={auth:{getUser:async()=>({data:{user:{id:reader}}})},rpc:async name=>name==='session_person'?now.session:{data:[],error:null}};
 const forever=async function* (signal) { try { while(!signal.aborted) { await new Promise(resolve=>setImmediate(resolve)); yield {steps:[]}; } } finally { now.letGo=signal.aborted; } };
 const imports={
  'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/supabase-config':{supabaseConfig:{url:'http://db.test',anonKey:'anon'}},
  '@/lib/route-permissions.mjs':{routePermission:async()=>now.permission},'@/lib/uuid.mjs':require('../lib/uuid.mjs'),'@/lib/live-steps.mjs':require('../lib/live-steps.mjs'),
  '@/lib/conversation-access':{readableConversation:async()=>now.chat==='found'?{state:'found',row:{id:conversation,agent_id:agent,hermes_session_id:null,person_id:reader}}:{state:now.chat}},
  '@/lib/engine/handle.mjs':{agentEngine:async()=>now.agent==='found'?{state:'found',agent:{main:false,profile:'ag-1'},engine:{turns:{}}}:{state:now.agent},turnRows:()=>[],turnEnded:()=>false,withShelf:lines=>lines,followSubagents:(_conversation,signal)=>forever(signal)},
  '@/lib/conversation-live.mjs':{turnLines:(_conversation,signal)=>forever(signal)},'@/lib/live-beat.mjs':{withBeat:lines=>lines},
  '@/lib/cookie-session.mjs':{sessionEnded},'@/lib/holding.mjs':{untilMoved},
  // The real one, its check due on every line instead of every half minute.
  '@/lib/team-chat-live.mjs':{whileAllowed:(source,may,options)=>whileAllowed(source,may,{...options,every:0})},
 };
 const {outputText}=ts.transpileModule(readFileSync('app/api/conversation-live/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 runInNewContext(outputText,{exports,require:name=>imports[name]??(name.startsWith('@/')?stub:require(name)),URL,URLSearchParams,Error,Response,ReadableStream,TextEncoder,AbortController,process,setTimeout,clearTimeout});
 return more=>exports.GET(new server.NextRequest(`http://app.test/api/conversation-live?company=${company}&conversation=${conversation}${more}`));
}
const live=()=>({session:{data:{id:reader},error:null},permission:'allowed',chat:'found',agent:'found',letGo:false});
const ends=[['signed out since',{session:{data:null,error:null}}],['removed from the Company',{permission:'refused'}],['no longer the Administrator who may read it',{chat:'missing'}],['no longer shown its Agent',{agent:'missing'}]];
for(const [more,what] of [['','a private chat\'s live read'],['&subagents=1','its sub-agents\' live read']]) {
 for(const [why,change] of ends) test(`${what} ends for a reader ${why}, and lets go of the Turn`,async()=>{
  const now=live(); const answer=await liveRead(now)(more);
  assert.equal(answer.status,200);
  const lines=answer.body.getReader();
  assert.equal((await lines.read()).done,false,'it reads while they may');
  Object.assign(now,change);
  let left=0; let said='';
  for(;;) { const next=await lines.read(); if(next.done) break; said=new TextDecoder().decode(next.value); assert.ok(++left<5,'it goes on'); }
  assert.doesNotMatch(said,/"end"/,'and is not told that the work ended');
  assert.equal(now.letGo,true);
 });
 test(`${what} goes on when the database does not answer`,async()=>{
  const now=live(); const lines=(await liveRead(now)(more)).body.getReader();
  await lines.read();
  Object.assign(now,{session:{data:null,error:{message:'timeout'}},permission:'failed',chat:'failed',agent:'unreachable'});
  for(let line=0;line<10;line++) assert.equal((await lines.read()).done,false);
  await lines.cancel();
 });
}

test('an open Screen and an open board ask whether the session has ended, and a read that fails ends neither',async()=>{
 const at=session=>({company,agent,person:reader,profile:'ag-1',expiresAt:Date.now()+60_000,
  db:{rpc:async name=>name==='session_person'?session:name==='company_app_agents'?{data:[{agent,profile:'ag-1',name:'Ads',main:false}],error:null}:{data:'Mona',error:null},
   from:()=>({select:()=>({eq:()=>({eq:()=>({is:()=>({maybeSingle:async()=>({data:{role:'contributor'},error:null})})})})})})}});
 const over={data:null,error:null}, unread={data:null,error:{message:'timeout'}}, still={data:{id:reader},error:null};
 assert.equal(await boardPeople.access(at(over)),'signedOut');
 assert.deepEqual(await screenPeople.access(at(over)),{level:'signedOut'});
 for(const session of [still,unread]) {
  assert.equal(await boardPeople.access(at(session)),'member');
  assert.equal((await screenPeople.access(at(session))).level,'control');
 }
});

test('an open wake word asks whether the session has ended and whether the Conversation is still theirs, and a read that fails ends neither',async()=>{
 const unread={data:null,error:{message:'timeout'}}, still={data:{id:reader},error:null};
 const at=({session=still,role={data:{role:'contributor'},error:null},row={data:{agent_id:agent,person_id:reader},error:null}}={})=>({company,conversation,agent,person:reader,expiresAt:Date.now()+60_000,
  db:{rpc:async name=>name==='session_person'?session:{data:null,error:null},
   from:table=>({select:()=>({eq:()=>({eq:()=>table==='conversations'?{maybeSingle:async()=>row}:{is:()=>({maybeSingle:async()=>role})}})})})}});
 assert.equal(await wakePeople.access(at()),'ok');
 assert.equal(await wakePeople.access(at({session:{data:null,error:null}})),'signedOut');
 assert.equal(await wakePeople.access(at({session:unread})),'ok');
 assert.equal(await wakePeople.access(at({role:{data:null,error:null}})),'none');
 assert.equal(await wakePeople.access(at({role:{data:{role:'viewer'},error:null}})),'none');
 assert.equal(await wakePeople.access(at({role:unread})),null);
 assert.equal(await wakePeople.access(at({row:unread})),null);
});

test('an open whiteboard asks whether the session has ended, and a read that fails ends nothing',async()=>{
 const at=(session,expiresAt=Date.now()+60_000)=>({person:reader,expiresAt,db:{rpc:async()=>session}});
 const still={data:{id:reader},error:null};
 assert.equal(await whiteboardPeople.ended(at({data:null,error:null})),true);
 assert.equal(await whiteboardPeople.ended(at(still,Date.now()-1)),true);
 assert.equal(await whiteboardPeople.ended(at(still)),false);
 assert.equal(await whiteboardPeople.ended(at({data:null,error:{message:'timeout'}})),false);
});
