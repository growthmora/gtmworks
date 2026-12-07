import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { agentEngine, actOnGoal, followShelf, readShelf, stopProcess } from '@/lib/engine/handle.mjs';
import { turnsOnSocket } from '@/lib/conversation-start.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import type { ShelfView } from '@/lib/engine/turns.mjs';

// The shelf above the box (#1508; spec #1460 A133, A134, B11, B12; ADR 0046 item 6): the Agent's background processes,
// its goal and its to-do list on a private Conversation's session, read from the socket this process holds
// (lib/engine/turns/shelf.mjs), never by the page. GET reads it; with `seen`, the number the last read answered, it waits
// until the shelf changed (a to-do list or a goal the Engine sent, a Turn begun or ended, a process told), at most
// `waitMost`, or `runningWait` while a process runs, since the Engine says no process's end on its socket (section 13 of
// docs/engine-probes/conversation-socket.md), then reads it again. POST acts: Stop on one of its processes, and pause,
// resume or clear on its goal. Only the Conversation's own person: the row is read with their session and named as theirs.
// Nothing of it is stored; dismissing an ended process and hiding the shelf are the person's browser's (app/conversation/
// shelf-store.ts).
const file='app/api/conversation-shelf/route.ts';
const waitMost=20000; const runningWait=3000;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
type Db=Awaited<ReturnType<typeof supabase>>;
type Opened={state:'open'}|{state:'none'|'refused',error:string,status:number};

// The person's own Conversation on a Company whose Turns run on the socket, its session held here.
async function opened(db:Db,company:string,conversation:string,person:string):Promise<Opened> {
 const {data:found}=await db.from('conversations').select('id,agent_id,hermes_session_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle<{id:string,agent_id:string|null,hermes_session_id:string|null}>();
 if(!found) return {state:'refused',error:'conversationNotFound',status:404};
 if(!found.agent_id||!found.hermes_session_id||!await turnsOnSocket(db,company)) return {state:'none',error:'',status:200};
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
  const company=params.get('company'); const conversation=params.get('conversation'); const seenText=params.get('seen');
  const seen=seenText!==null&&/^\d{1,9}$/.test(seenText)?Number(seenText):null;
  if(!isUuid(company)||!isUuid(conversation)||seenText!==null&&seen===null) return reply({error:'conversationFailed'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({error:'conversationFailed'},503);
  if(allowed!=='allowed') return reply({error:'conversationNotAllowed'},403);
  const open=await opened(db,company,conversation,user.id);
  if(open.state==='none') return reply({shelf:null});
  if(open.state==='refused') return reply({error:open.error},open.status);
  let read=await readShelf({conversation});
  if(read.state==='shelf'&&seen===read.seen) {
   const running=read.shelf.processes.some(each=>each.state==='running');
   await followShelf({conversation,seen,wait:running?runningWait:waitMost,signal:request.signal});
   if(request.signal.aborted) return reply({error:'conversationFailed'},499);
   read=await readShelf({conversation});
  }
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
  let body:{company?:unknown,conversation?:unknown,act?:unknown,process?:unknown}|null;
  try { body=JSON.parse(raw); } catch { return reply({error:'conversationFailed'},400); }
  if(!isUuid(body?.company)||!isUuid(body.conversation)) return reply({error:'conversationFailed'},400);
  const act=body.act; const process=typeof body.process==='string'&&/^[\w.-]{1,120}$/.test(body.process)?body.process:null;
  if(act!=='stop'&&act!=='pause'&&act!=='resume'&&act!=='clear'||act==='stop'&&!process) return reply({error:'conversationFailed'},400);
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
  const done=await actOnGoal({conversation:body.conversation,act});
  if(done.state!=='done') return reply({error:'conversationUnreachable'},503);
  return reply({goal:done.goal});
 } catch { return reply({error:'conversationFailed'},500); }
}
