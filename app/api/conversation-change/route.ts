import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { conversationChange } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';

// A row of a reply's "files changed" card opened (#5485): the lines the Turn removed and added in that file, read from the
// Engine's session when the row is pressed (lib/conversation-messages/step.ts conversationChange), never carried by the
// page's messages. The page names the Conversation, the reply and the row and place of the file's newest change. Whoever may read the
// Conversation reads it, as its Steps. Nothing is kept, and the answer is no-store.
const file='app/api/conversation-change/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const counted=(value:string|null)=>value!==null&&/^\d{1,15}$/.test(value)?Number(value):null;

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({state:'missing'},401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const conversation=params.get('conversation');
  const message=counted(params.get('reply')); const place=params.get('file');
  if(!isUuid(company)||!isUuid(conversation)||message===null||place===null||!/^\d{1,15}-\d{1,4}$/.test(place)) return reply({state:'missing'},400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return reply({state:'notNow'},503);
  if(allowed!=='allowed') return reply({state:'missing'},403);
  const opened=await conversationChange(db,{company,person:user.id,conversation,reply:message,file:place});
  if(opened.state==='found') return reply(opened);
  return reply(opened,opened.state==='missing'?404:503);
 } catch { return reply({state:'notNow'},503); }
}
