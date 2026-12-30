import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { boardAsked, boardSeen, carriedAsked, carriedThere, readersOf } from '@/lib/carried-check.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What the board open beside a chat is to it (#5173), for the chip in the chat's box: whether a message sent now names it, or the
// Agent is not on it, who may add it, and whether this person may (lib/carried-check.mjs). `conversation` is a private one's id, a new
// chat's own included; without it the chat is the Agent's Team chat. The send asks all of it again. With no `agent` it is asked of a
// sent message's chip, by whoever reads the chat: whether that board, and the Task or node on it (`thing`), is still there for them.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const asked=request.nextUrl.searchParams, company=asked.get('company'), agent=asked.get('agent'), conversation=asked.get('conversation');
  const board=boardAsked({kind:asked.get('kind'),id:asked.get('board')});
  const thing=asked.get('thing'), sent=agent===null?carriedAsked([{board,...(thing?{thing}:{})}])?.[0]:undefined;
  if(!isUuid(company)||(agent===null?!sent:!isUuid(agent))||conversation!==null&&!isUuid(conversation)||!board) return reply({error:'carriedUnread'},400);
  const allowed=await routePermission(db,'app/api/carried-board/route.ts','GET',company,user.id);
  if(allowed!=='allowed') return reply({error:allowed==='failed'?'carriedUnread':'carriedNotAllowed'},allowed==='failed'?503:403);
  if(sent) return reply({there:await carriedThere(db,{company,person:user.id,ref:sent})});
  if(!isUuid(agent)) return reply({error:'carriedUnread'},400);
  const everyone=await readersOf(db,{company,person:user.id,agent,...(conversation?{conversation}:{})});
  const seen=everyone===undefined?{state:'unread' as const}:await boardSeen(db,{company,person:user.id,agent,everyone,board});
  return seen.state==='unread'?reply({error:'carriedUnread'},502):reply(seen);
 } catch(error) { logActionFailure('carriedBoard',error); return reply({error:'carriedUnread'},500); }
}
