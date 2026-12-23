import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { teamChatStep } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';

// A Step of an Agent's reply in its Team chat opened (#4530): what it opens to, read from the Bot Chat's session when the Step
// is pressed (lib/team-chat.ts teamChatStep), never carried by the page's messages. The page names the Agent, the reply and the
// Step's place from the end of its list. Whoever may read the Team chat opens it, a Viewer included, as they saw it open live; a Member who
// is not shown the Agent finds nothing. Nothing is kept, and the answer is no-store. A private Conversation's is its own route
// (app/api/conversation-step), which only its person reads.
const file='app/api/team-chat-step/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const counted=(value:string|null)=>value!==null&&/^\d{1,15}$/.test(value)?Number(value):null;

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({state:'missing'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const agent=params.get('agent');
  const message=counted(params.get('reply')); const step=counted(params.get('step'));
  if(!isUuid(company)||!isUuid(agent)||message===null||step===null) return reply({state:'missing'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({state:'notNow'},503);
  if(allowed!=='allowed') return reply({state:'missing'},403);
  const opened=await teamChatStep(db,{company,agent,reply:message,step});
  return reply(opened,opened.state==='found'?200:opened.state==='missing'?404:503);
 } catch { return reply({state:'notNow'},503); }
}
