import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { stopTeamChat } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A Member stops the Turn running in an Agent's Team chat (#2082, ADR 0041 items 5 and 7). The page names a chat and the act,
// nothing else: the Turn, its generation and the Engine's method are the server's (lib/team-chat.ts stopTeamChat). The Run's
// own stop is not used. Only a Member who may write is let in, a Viewer's POST included in the refusal.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  // A page of another site cannot stop a Member's Turn in their name (as every write route here).
  if(crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
  let body: unknown; try { body=await request.json(); } catch { return refuse('teamChatStopFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('teamChatStopFailed',400);
  const {company: asked,agent: of}=body as Record<string,unknown>;
  if(!isUuid(asked)||!isUuid(of)) return refuse('teamChatStopFailed',400);
  const company=asked, agent=of;
  // Signed out, refused and could not be checked are three answers (#4225): a Role that could not be read refuses nobody.
  const allowed=await routePermission(db,'app/api/team-chat-stop/route.ts','POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatStopFailed',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const stopped=await stopTeamChat(db,{company,agent,person:user.id});
  if(stopped.state==='notFound') return refuse('teamChatNotFound',404);
  if(stopped.state==='notAllowed') return refuse('teamChatNotAllowed',403);
  // A Turn already over, or none open, is the answer the Member wanted: it is not running.
  if(stopped.state==='stopped'||stopped.state==='over'||stopped.state==='none') return reply({state:stopped.state});
  // The place read here and the watch's own latest read overlap without agreeing: the Stop is declined, kept for a press
  // once the live route's next check settles the chat (#3156).
  if(stopped.state==='declined') return refuse('teamChatUnsettled',409);
  return refuse('teamChatStopFailed',stopped.state==='unreachable'?503:502);
 } catch { return refuse('teamChatStopFailed',500); }
}
