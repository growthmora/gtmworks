import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { actOnTeamShelf, isShelfAct, stopTeamShelfSubagent, subagentStop } from '@/lib/team-chat-shelf';
import { subagentId } from '@/lib/turn-cards.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A Member pauses, resumes or ends the goal or the loop of an Agent's Team chat (#5069, ADR 0097). The page names the Agent, one
// of six acts and when the goal or loop it is for was set (`setAt`), so it never falls on one that took its place, and nothing else: the chat and the Engine's method are the server's (lib/team-chat-shelf.ts, which reads the Role
// again for the act). Or it names one working sub-agent of the chat to stop (`subagent.stop`, #5412). A Viewer's POST is refused here. The shelf itself is on the chat's live read (app/api/team-chat-live).
const file='app/api/team-chat-shelf/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const isTime=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const refuse=(error:string,status:number)=>reply({error},status);

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  if(crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
  let body:unknown; try { body=await request.json(); } catch { return refuse('teamChatShelfFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('teamChatShelfFailed',400);
  const {company,agent,act,setAt=null,subagent=null,...other}=body as Record<string,unknown>;
  const child=act===subagentStop&&typeof subagent==='string'&&subagentId.test(subagent)?subagent:null;
  if(!isUuid(company)||!isUuid(agent)||(child===null&&(!isShelfAct(act)||subagent!==null))||(setAt!==null&&!isTime(setAt))||Object.keys(other).length) return refuse('teamChatShelfFailed',400);
  const allowed=await routePermission(db,file,'POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatShelfFailed',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  if(child!==null) {
   const stopped=await stopTeamShelfSubagent(db,{company,agent,person:user.id,subagent:child});
   return stopped.state==='done'?reply({stopped:stopped.stopped,shelf:stopped.shelf}):refuse(stopped.error,stopped.status);
  }
  if(!isShelfAct(act)) return refuse('teamChatShelfFailed',400);
  const done=await actOnTeamShelf(db,{company,agent,person:user.id,act,setAt});
  return done.state==='done'?reply({shelf:done.shelf}):refuse(done.error,done.status);
 } catch { return refuse('teamChatShelfFailed',500); }
}
