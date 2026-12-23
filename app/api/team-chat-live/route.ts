import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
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
// `{moved:true}` ends the stream when another web process holds the watch from here on (#4494): the page reads again, and says
// with `following=1` that it draws an open Turn, whose end it is told if it ended meanwhile.
// no-transform: the server's compression would hold the lines back until enough of them came.
const headers={'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'};
const refuse=(error:string,status:number)=>NextResponse.json({error},{status,headers:{'Cache-Control':'no-store'}});
const encoder=new TextEncoder();
const line=(value:object)=>encoder.encode(`${JSON.stringify(value)}\n`);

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
  const {data:may,error:mayFailed}=await db.rpc('permission_choices',{c:company});
  if(mayFailed) return new Response(line({end:'unreachable'}),{headers});
  const watch=target.engine.teamChat.watch({agent,company});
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
   lines=untilMoved(whileAllowed(withBeat(teamChatLines(agent,ended.signal,((may as PermissionChoice[]|null)??[]).filter(choice=>teamChatChoices.includes(choice)),params.get('following')==='1')),allowed,{refused:finish}));
  } catch (error) { finish(); throw error; }
  return new Response(new ReadableStream({
   async pull(controller) {
    try {
     const next=await lines.next();
     if(next.done) { controller.close(); finish(); return; }
     controller.enqueue(line(next.value as object|LiveBeat));
    } catch { controller.enqueue(line({end:'unreachable'})); controller.close(); finish(); }
   },
   async cancel() { finish(); await lines.return?.(undefined); },
  }),{headers});
 } catch { return refuse('teamChatFailed',500); }
}
