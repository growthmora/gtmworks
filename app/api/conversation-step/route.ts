import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { conversationStep } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';

// A Step of a reply opened (#1475, spec #1460 B6): its arguments, its raw answer and the parts a person copies, read from
// the Engine's session when the Step is pressed (lib/conversation-messages.ts conversationStep), never carried by the
// page's messages, which stay as light as before. The page names the Conversation, the reply and the Step's place in its
// list; only the Conversation's own person reads it. Nothing is kept, and the answer is no-store.
const file='app/api/conversation-step/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const counted=(value:string|null)=>value!==null&&/^\d{1,15}$/.test(value)?Number(value):null;

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({state:'missing'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation');
  const message=counted(params.get('reply')); const step=counted(params.get('step'));
  if(!isUuid(company)||!isUuid(conversation)||message===null||step===null) return reply({state:'missing'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({state:'notNow'},503);
  if(allowed!=='allowed') return reply({state:'missing'},403);
  const opened=await conversationStep(db,{company,person:user.id,conversation,reply:message,step});
  if(opened.state==='found') return reply(opened);
  return reply(opened,opened.state==='missing'?404:503);
 } catch { return reply({state:'notNow'},503); }
}
