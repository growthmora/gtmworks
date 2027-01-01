import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { keepPauses } from '@/lib/agent-pauses.mjs';
import { actsDue, adoptAgentActs } from '@/lib/agent-acts.mjs';
import type { LiveMade } from '@/lib/made-agents.mjs';
import type { TeamShelf } from '@/lib/engine/turns.mjs';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { sessionEnded } from '@/lib/cookie-session.mjs';
import { withBeat, type LiveBeat } from '@/lib/live-beat.mjs';
import { untilMoved } from '@/lib/holding.mjs';
import { teamChatLines, whileAllowed } from '@/lib/team-chat-live.mjs';
import type { PermissionChoice } from '@/lib/engine.mjs';
import { teamChatChoices } from '@/lib/team-chat';

// An Agent's Team chat watched live (#2081, ADR 0041 items 4 and 8): the open Turn's Steps, thinking and words as they
// happen, one JSON line each, in the lines a private Conversation's live read sends (app/api/conversation-live), and one Turn
// after another until the page goes. Every Member who may read the chat is a reader of the one watch this process holds on
// it: the watch attaches through gtmworks's plugin inside the Agent's Engine when the first reader comes and ends a moment
// after the last goes (lib/engine/turns/watch.mjs). The page never opens the Engine's socket; no frame, method or session
// name comes from it. A Turn's end is a line, after which the page reads the session, which holds the reply. Nothing is kept.
// A beat is written every 20 s with nothing else written (#2512).
// A `{shelf}` line says what goal and loop the chat has now (#5069), null for none: as the read begins, and each time they change.
// In the main Agent's chat a `{made}` line says one of its team tools made or removed an Agent (#4607).
// `{moved:true}` ends the stream when another web process holds the watch from here on (#4494): the page reads again, and says
// with `following=1` that it draws an open Turn, whose end it is told if it ended meanwhile.
// no-transform: the server's compression would hold the lines back until enough of them came.
const headers={'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'};
const refuse=(error:string,status:number)=>NextResponse.json({error},{status,headers:{'Cache-Control':'no-store'}});
const encoder=new TextEncoder();
const line=(value:object)=>encoder.encode(`${JSON.stringify(value)}\n`);

// What the main Agent's team tools did in a Turn an Administrator's message started (#4607), kept as a private Conversation's is
// (lib/agent-acts.mjs): written into the Activity log under the person each act names, and an Agent made or removed told to the
// page at once (`{made}`). Read when a line calls for it (actsDue), and each time the watch attaches: a Turn that ended
// before then is in no line of it.
type Engine=Extract<Awaited<ReturnType<typeof agentEngine>>,{state:'found'}>['engine'];
function teamActs(engine:Engine,company:string) {
 const read=async():Promise<LiveMade|null>=>{
  try {
   const chat=await engine.botChat.held(); if(!('session' in chat)) return null;
   const service=createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
   const [{added,removed}]=await Promise.all([adoptAgentActs(service,{company,from:{on:engine,session:chat.session}}),keepPauses(service,{company}).catch(()=>{ logActionFailure('conversation',new Error('Pause not kept')); })]);
   return added.length||removed.length?{made:added,...(removed.length?{removed}:{})}:null;
  } catch { logActionFailure('conversation',new Error('Main Agent act not logged')); return null; }
 };
 const due=actsDue();
 const after=async(value:object):Promise<LiveMade|null>=>due(value)?read():null;
 return {read,after};
}

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const agent=params.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return refuse('teamChatFailed',400);
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/team-chat-live/route.ts','GET',company,user.id);
  if(allowed==='failed') return refuse('teamChatUnread',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  // Only an Agent the reader is shown, of their own Company: its profile is the one the watch attaches to.
  const target=await agentEngine(db,{company,agent});
  if(target.state==='missing'||target.state==='profileMissing'||target.state==='invalid') return refuse('teamChatNotFound',404);
  if(target.state!=='found') return new Response(line({end:'unreachable'}),{headers});
  // The Permission choices the reader's Role may send (#2083): a card offers only those, as a private Conversation's does.
  // A read that failed is a reader not made, so the page asks again, never cards drawn with no choice to press.
  const [{data:may,error:mayFailed},{data:administrator,error:roleFailed}]=await Promise.all([db.rpc('permission_choices',{c:company}),db.rpc('is_company_owner',{c:company})]);
  if(mayFailed||roleFailed) return new Response(line({end:'unreachable'}),{headers});
  const acts=target.agent.main===true?teamActs(target.engine,company):null;
  // What is told beside a Turn's lines. The shelf is what stands, so the latest told before the stream was made is its first line.
  let shelf:TeamShelf|null|undefined;
  let tell=(value:LiveMade|{shelf:TeamShelf|null})=>{ if('shelf' in value) shelf=value.shelf; };
  const watch=target.engine.teamChat.watch({agent,company},acts?()=>void acts.read().then(made=>{ if(made) tell(made); }):undefined,now=>tell({shelf:now}));
  const ended=new AbortController();
  const finish=()=>{ ended.abort(); watch.leave(); };
  // The reader is let go if the stream cannot be made, so a failure here never leaves a reader on the watch.
  let lines:AsyncIterator<unknown>;
  try {
   // A page gone before the stream was made never fires the event, so it is looked at too: its reader is let go at once.
   request.signal.addEventListener('abort',finish,{once:true});
   if(request.signal.aborted) { finish(); return new Response(null,{status:499}); }
   // The reader's access is read again while the stream stays open, with the checks that admitted it: a Member removed from
   // the Company, or an Agent no longer shown to them, is let go with their reader on the watch (#2691).
   const allowed=async()=>{
    // One signed out since, in another tab or on every device, reads no more though the token is still taken.
    if(await sessionEnded(db,user.id)) return false;
    // Only a refusal ends the reader: a read that failed (the database did not answer) keeps it until the next check.
    if(await routePermission(db,'app/api/team-chat-live/route.ts','GET',company,user.id)==='refused') return false;
    const again=await agentEngine(db,{company,agent});
    // An Agent moved to another profile or Engine has its watch opened again where it is now (#2844), its readers with it.
    if(again.state==='found') again.engine.teamChat.follow(agent);
    return !(again.state==='missing'||again.state==='profileMissing'||again.state==='invalid');
   };
   lines=untilMoved(whileAllowed(withBeat(teamChatLines(agent,ended.signal,((may as PermissionChoice[]|null)??[]).filter(choice=>teamChatChoices.includes(choice)),params.get('following')==='1',administrator===true)),allowed,{refused:finish}));
  } catch (error) { finish(); throw error; }
  return new Response(new ReadableStream({
   start(controller) {
    tell=value=>{ if(!ended.signal.aborted) controller.enqueue(line(value)); };
    if(shelf!==undefined) tell({shelf});
   },
   async pull(controller) {
    try {
     const next=await lines.next();
     if(next.done) { controller.close(); finish(); return; }
     const made=await acts?.after(next.value as object); if(made) controller.enqueue(line(made));
     controller.enqueue(line(next.value as object|LiveBeat));
    } catch { controller.enqueue(line({end:'unreachable'})); controller.close(); finish(); }
   },
   async cancel() { finish(); await lines.return?.(undefined); },
  }),{headers});
 } catch { return refuse('teamChatFailed',500); }
}
