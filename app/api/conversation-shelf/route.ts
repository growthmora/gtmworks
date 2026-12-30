import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { agentEngine, actOnGoal, readShelf, stopProcess, stopSubagent } from '@/lib/engine/handle.mjs';
import { subagentId } from '@/lib/turn-cards.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { ShelfView } from '@/lib/engine/turns.mjs';
import { conversationForAct, readableConversation } from '@/lib/conversation-access';

// The shelf above the box (#1508; spec #1460 A133, A134, B11, B12; ADR 0046 item 6): the Agent's background processes,
// its goal, its to-do list and its working sub-agents on a private Conversation's session, read from the socket this process holds
// (lib/engine/turns/shelf.mjs), never by the page. GET reads it and answers at once (#3028): a read held until the shelf
// changed filled the browser's few connections over HTTP/1.1 beside the live streams, so the page reads it again when
// the Turn's live read says it changed (`{shelf}`, withShelf), when a Turn begins or ends, and shortly while a process
// runs, since the Engine says no process's end on its socket (section 13 of docs/engine-probes/conversation-socket.md).
// POST acts: Stop on one of its processes or of its working
// sub-agents (#5412), and pause, resume or clear on its goal. Its owner reads it, or an Administrator of its Company (lib/conversation-access); the acts
// stay its owner's (#3903 opens them).
// Nothing of it is stored; dismissing an ended process and hiding the shelf are the person's browser's (app/conversation/
// shelf-store.ts).
const file='app/api/conversation-shelf/route.ts';
// A tab loaded before #3028 asks with `seen`, the number its last read answered, and asks again as soon as it is answered,
// as its read was held until the shelf changed: its answer waits this long, so it asks at that pace, never in a loop, until
// it is reloaded. The page this release draws sends no `seen` and is answered at once.
const oldTabPace=3000;
const paced=(signal:AbortSignal)=>new Promise<void>(resolve=>{
 const timer=setTimeout(resolve,oldTabPace);
 signal.addEventListener('abort',()=>{ clearTimeout(timer); resolve(); },{once:true});
});
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
type Db=Awaited<ReturnType<typeof supabase>>;
type Opened={state:'open'}|{state:'none'|'refused',error:string,status:number};

// A Conversation the person may read, or (for an act) one of their own, its session held here.
async function opened(db:Db,company:string,conversation:string,person:string,read=false):Promise<Opened> {
 let found:{id:string,agent_id:string|null,hermes_session_id:string|null}|null=null;
 if(read) {
  const got=await readableConversation<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'id,agent_id,hermes_session_id'});
  if(got.state==='found') found=got.row;
 } else {
  const act=await conversationForAct<{id:string,agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'id,agent_id,hermes_session_id'});
  if(act.state==='failed') return {state:'refused',error:'conversationUnread',status:503};
  if(act.state==='found') found=act.row;
 }
 if(!found) return {state:'refused',error:'conversationNotFound',status:404};
 if(!found.agent_id||!found.hermes_session_id) return {state:'none',error:'',status:200};
 const target=await agentEngine(db,{company,agent:found.agent_id,presence:true});
 if(target.state==='missing'||target.state==='profileMissing') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state!=='found') return {state:'refused',error:'conversationUnreachable',status:503};
 // A read never makes a session: one this process holds nothing of yet is resumed, as the sub-agents' read does.
 const open=await target.engine.turns.open({conversation,session:found.hermes_session_id,resumeOnly:true}).catch(()=>({state:'unreachable'} as const));
 if(open.state==='open') return {state:'open'};
 return open.state==='missing'?{state:'none',error:'',status:200}:{state:'refused',error:'conversationUnreachable',status:503};
}

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'conversationNotAllowed'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation');
  if(!isUuid(company)||!isUuid(conversation)) return reply({error:'conversationFailed'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const open=await opened(db,company,conversation,user.id);
  if(open.state==='none') return reply({shelf:null});
  if(open.state==='refused') return reply({error:open.error},open.status);
  if(params.has('seen')) { await paced(request.signal); if(request.signal.aborted) return reply({error:'conversationFailed'},499); }
  const read=await readShelf({conversation});
  if(read.state!=='shelf') return reply({error:'conversationUnreachable'},503);
  return reply({shelf:read.shelf satisfies ShelfView,seen:read.seen});
 } catch { return reply({error:'conversationFailed'},500); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'conversationNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'conversationNotAllowed'},403);
  const raw=await request.text(); if(raw.length>2000) return reply({error:'conversationFailed'},400);
  let body:{company?:unknown,conversation?:unknown,act?:unknown,process?:unknown,subagent?:unknown}|null;
  try { body=JSON.parse(raw); } catch { return reply({error:'conversationFailed'},400); }
  if(!isUuid(body?.company)||!isUuid(body.conversation)) return reply({error:'conversationFailed'},400);
  const act=body.act; const process=typeof body.process==='string'&&/^[\w.-]{1,120}$/.test(body.process)?body.process:null;
  const subagent=typeof body.subagent==='string'&&subagentId.test(body.subagent)?body.subagent:null;
  if(act!=='stop'&&act!=='stopSubagent'&&act!=='pause'&&act!=='resume'&&act!=='clear'||act==='stop'&&!process||act==='stopSubagent'&&!subagent) return reply({error:'conversationFailed'},400);
  const allowed=await routePermission(db,file,'POST',body.company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const open=await opened(db,body.company,body.conversation,user.id);
  if(open.state==='none') return reply({error:'conversationNotFound'},404);
  if(open.state==='refused') return reply({error:open.error},open.status);
  if(act==='stop') {
   const stopped=await stopProcess({conversation:body.conversation,process:process!});
   if(stopped==='notFound') return reply({error:'shelfProcessGone'},404);
   if(stopped==='notOpen'||stopped==='unreachable') return reply({error:'conversationUnreachable'},503);
   return reply({stopped});
  }
  if(act==='stopSubagent') {
   const stopped=await stopSubagent({conversation:body.conversation,subagent:subagent!});
   if(stopped==='notOpen'||stopped==='unreachable') return reply({error:'conversationUnreachable'},503);
   return reply({stopped});
  }
  const done=await actOnGoal({conversation:body.conversation,act});
  if(done.state!=='done') return reply({error:'conversationUnreachable'},503);
  return reply({goal:done.goal});
 } catch { return reply({error:'conversationFailed'},500); }
}
