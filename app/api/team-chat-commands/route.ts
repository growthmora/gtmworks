import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { runTeamChatCommand, teamChatArguments, teamChatCommands } from '@/lib/team-chat-commands';
import { keepWriterAfter } from '@/lib/team-chat-writer-row';
import { carriedAsked, carriedJsonChars } from '@/lib/carried-check.mjs';
import { hasThing } from '@/lib/carried-boards.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { messageJsonChars, messageTooLong } from '@/lib/message-length.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// "/" in an Agent's Team chat (#4476, ADR 0090), as app/api/conversation-commands is for a private Conversation. GET: the
// commands and Skills this Member may run there (lib/team-chat-commands.ts), with `since` as that route takes it. POST: a message that begins with "/", run when it
// names one of them, refused with who can run it, or answered `words`, which the page then sends as a message; or, with
// `intent: 'complete'`, what can follow the command typed, with nothing run. The words go in the body, never the address. The
// page names the Agent and what was typed; the chat and the Engine's method are the server's.
const file='app/api/team-chat-commands/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  const params=request.nextUrl.searchParams; const company=params.get('company'); const agent=params.get('agent'); const since=params.get('since');
  if(!isUuid(company)||!isUuid(agent)||since!==null&&!isUuid(since)) return refuse('teamChatCommandFailed',400);
  const allowed=await routePermission(db,file,'GET',company,user.id);
  if(allowed==='failed') return refuse('teamChatCommandsUnread',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  const listed=await teamChatCommands(db,{company,agent,person:user.id},since?{since,signal:request.signal}:undefined);
  if(listed.state==='same') return new NextResponse(null,{status:204,headers:{'Cache-Control':'no-store'}});
  if(listed.state!=='listed') return refuse(listed.error,listed.status);
  return reply({commands:listed.commands.map(({name,description})=>({name,description})),skills:listed.skills,plugins:listed.plugins,version:listed.version});
 } catch { return refuse('teamChatCommandsUnread',500); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return refuse('teamChatNotAllowed',403);
  // The words escaped at worst and 5,000 characters for the other fields (lib/message-length.mjs).
  const raw=await request.text(); if(raw.length>messageJsonChars+5000+carriedJsonChars) return refuse('conversationTooLong',400);
  let body:Record<string,unknown>|null; try { body=JSON.parse(raw) as Record<string,unknown>|null; } catch { return refuse('teamChatCommandFailed',400); }
  if(!body||typeof body!=='object'||!isUuid(body.company)||!isUuid(body.agent)||typeof body.text!=='string'||!body.text.trim()) return refuse('teamChatCommandFailed',400);
  const {company,agent,text,sendKey}=body as {company:string,agent:string,text:string,sendKey?:unknown};
  const completing=body.intent==='complete';
  if(completing?text.length>2000:!isUuid(sendKey)) return refuse('teamChatCommandFailed',400);
  // The board open beside the chat (#5173), by its id; a Task or a node never goes with a command.
  const carry=carriedAsked(body.carry); if(!carry||hasThing(carry)) return refuse('teamChatCommandFailed',400);
  if(messageTooLong(text)) return refuse('conversationTooLong',400);
  const allowed=await routePermission(db,file,'POST',company,user.id);
  if(allowed==='failed') return refuse('teamChatCommandUnreached',503);
  if(allowed!=='allowed') return refuse('teamChatNotAllowed',403);
  if(completing) {
   const completed=await teamChatArguments(db,{company,agent,person:user.id,text});
   return completed.state==='listed'?reply({items:completed.items,from:completed.from}):refuse(completed.error,completed.status);
  }
  let writer:Promise<void>|undefined;
  const ran=await runTeamChatCommand(db,{company,agent,person:user.id,text,sendKey:sendKey as string,...(carry.length?{carry}:{})},(run,engine)=>{ writer=keepWriterAfter(db,engine,{company,agent,run}); });
  await writer;
  return ran.state==='failed'?refuse(ran.error,ran.status):reply(ran);
 } catch { return refuse('teamChatCommandFailed',500); }
}
