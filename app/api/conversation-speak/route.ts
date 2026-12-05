import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { speakConversationReply } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';

// Read aloud on an Agent's reply (#1482): one part of the reply, spoken by the Engine's own speech route with the
// Agent's own voice (lib/conversation-messages.ts speakConversationReply). The page names the Conversation, the reply
// and the part, never the words: they are read from the Engine's session, so only the Conversation's own person hears
// what their Agent said to them. The sound is the Engine's data URL, passed on once with no-store; nothing keeps it and
// no line logs it. With no voice engine the answer says who sets one up: an Administrator is sent to the Agent's
// settings, anyone else is told an Administrator does.
const file='app/api/conversation-speak/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const counted=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'readAloudNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'readAloudNotAllowed'},403);
  const raw=await request.text(); if(raw.length>1000) return reply({error:'readAloudInvalid'},400);
  const body=JSON.parse(raw) as {company?:unknown,conversation?:unknown,reply?:unknown,part?:unknown}|null;
  if(!isUuid(body?.company)||!isUuid(body.conversation)||!counted(body.reply)||!counted(body.part)) return reply({error:'readAloudInvalid'},400);
  const allowed=await routePermission(db,file,'POST',body.company,user.id);
  if(allowed==='failed') return reply({state:'notNow'},503);
  if(allowed!=='allowed') return reply({error:'readAloudNotAllowed'},403);
  const spoken=await speakConversationReply(db,{company:body.company,person:user.id,conversation:body.conversation,reply:body.reply as number,part:body.part as number});
  if(spoken.state==='spoken') return reply(spoken);
  if(spoken.state==='unavailable') {
   const {data:owner,error}=await db.rpc('is_company_owner',{c:body.company});
   return reply({state:'unavailable',admin:!error&&owner===true});
  }
  if(spoken.state==='missing') return reply({state:'missing'},404);
  return reply({state:spoken.state},spoken.state==='notNow'?503:502);
 } catch { return reply({error:'readAloudInvalid'},400); }
}
