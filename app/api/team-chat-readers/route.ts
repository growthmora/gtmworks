import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { teamChatReaders } from '@/lib/team-chat-mentions.mjs';
import { toldApart } from '@/lib/same-name.mjs';
import { mentionName } from '@/lib/team-chat-marks.mjs';

// The Members a message of an Agent's Team chat may mention (#5084), for its box's "@" list: those who may read the chat now, for one
// who may write in it. `name` is what the box writes after the "@"; `shown` tells two of one name apart by their usernames. The send
// checks each again (lib/team-chat.ts).
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const company=request.nextUrl.searchParams.get('company'), agent=request.nextUrl.searchParams.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return reply({error:'teamChatFailed'},400);
  const allowed=await routePermission(db,'app/api/team-chat-readers/route.ts','GET',company,user.id);
  if(allowed!=='allowed') return reply({error:allowed==='failed'?'teamChatFailed':'teamChatNotAllowed'},allowed==='failed'?503:403);
  const readers=await teamChatReaders(db,{company,agent});
  if(!readers) return reply({error:'teamChatFailed'},502);
  const people=readers.map(({person,name,username})=>({person,written:mentionName(name),name:mentionName(name),username}));
  return reply({readers:toldApart(people).map(({person,written,name:shown})=>({person,name:written,shown}))});
 } catch(error) { logActionFailure('teamChatReaders',error); return reply({error:'teamChatFailed'},500); }
}
