import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { reactInTeamChat } from '@/lib/team-chat';
import { isReaction } from '@/lib/message-reactions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A Member puts one of the six reactions on a message of an Agent's Team chat, changes theirs, or takes it off (`reaction` null)
// (#5083). It starts no Turn; the Agent is told with the next message sent there (lib/team-chat.ts reactInTeamChat). The page names
// the message by the number it draws it by; whose it is, and that the chat holds it, the server reads itself.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  // A page of another site cannot react for a Member (as every write route here).
  if(crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
  let body: unknown; try { body=await request.json(); } catch { return refuse('teamChatReactFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('teamChatReactFailed',400);
  const {company,agent,message,reaction}=body as Record<string,unknown>;
  if(!isUuid(company)||!isUuid(agent)||!Number.isSafeInteger(message)||(message as number)<0||reaction!==null&&!isReaction(reaction)) return refuse('teamChatReactFailed',400);
  const allowed=await routePermission(db,'app/api/team-chat-react/route.ts','POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatReactFailed',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const kept=await reactInTeamChat(db,{company,agent,person:user.id,message:message as number,reaction});
  switch(kept.state) {
  case 'kept': return reply({state:'kept'});
  case 'notFound': return refuse('teamChatNotFound',404);
  case 'gone': return refuse('teamChatReactGone',409);
  case 'own': case 'notAllowed': return refuse('teamChatNotAllowed',403);
  default: return refuse('teamChatReactFailed',502);
  }
 } catch { return refuse('teamChatReactFailed',500); }
}
