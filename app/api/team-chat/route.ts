import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { recordTeamChatWriter, sawTeamChat, sendTeamChat, teamChatPage } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';
import { messageTooLong } from '@/lib/message-length.mjs';

// An Agent's team chat (#1027, ADR 0037): the page reads it (GET) while the Agent is writing, and one person's message
// goes to the Engine's Bot Chat as one Run (POST). The page's own render reads it too; neither keeps a message.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('teamChatNotFound',401);
  const params=request.nextUrl.searchParams;
  const company=params.get('company'); const agent=params.get('agent');
  const offset=Number(params.get('offset')??0);
  const run=params.get('run');
  if(!isUuid(company)||!isUuid(agent)||!Number.isSafeInteger(offset)||offset<0||run!==null&&!/^[\w.:-]{1,200}$/.test(run)) return refuse('teamChatFailed',400);
  if(!await routeAllowed(db,'app/api/team-chat/route.ts','GET',company,user.id)) return refuse('teamChatNotAllowed',403);
  const page=await teamChatPage(db,{company,agent,make:false,offset,...(run?{run}:{})});
  if(page.state==='missing') return refuse('teamChatNotFound',404);
  if(page.state==='failed') return refuse('teamChatFailed',503);
  if(page.state==='unread') return refuse('teamChatUnread',503);
  // The page's read of its newest messages, made only while it is shown, is the reader seeing the chat (#1028).
  if(offset===0) await sawTeamChat(db,{company,agent,readAt:page.readAt});
  return reply({messages:page.record.messages,writing:page.writing,failed:page.failed,more:page.more,nextOffset:page.nextOffset});
 } catch { return refuse('teamChatFailed',500); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('teamChatNotFound',401);
  let body; try { body=await request.json() as Record<string,unknown>; } catch { return refuse('teamChatFailed',400); }
  if(!isUuid(body.company)||!isUuid(body.agent)
   ||!isUuid(body.sendKey)||typeof body.message!=='string'||!body.message.trim())
   return refuse('teamChatFailed',400);
  // Words past the limit have their own answer, the Conversation's (lib/message-length.mjs, #1585).
  if(messageTooLong(body.message)) return refuse('conversationTooLong',400);
  const company=body.company, agent=body.agent;
  if(!await routeAllowed(db,'app/api/team-chat/route.ts','POST',company,user.id)) return refuse('teamChatNotAllowed',403);
  const sent=await sendTeamChat(db,{company,agent,person:user.id,message:body.message,sendKey:body.sendKey});
  if(sent.state==='notFound') return refuse('teamChatNotFound',404);
  if(sent.state==='notAllowed') return refuse('teamChatNotAllowed',403);
  if(sent.state!=='started') return refuse('teamChatFailed',502);
  // The writer's row waits for the Engine's delivery id, which a Run queued behind another turn answers only when its
  // turn starts; it is written after this answer, so the send is not held for the model. A row never written shows the
  // message as a Member's, with no name. The write keeps the sender's own session: the request's cookie client is not
  // read after its answer, so the access token is taken now and given to a client of its own.
  const engine=sent.engine;
  const {data:{session}}=await db.auth.getSession();
  const token=session?.access_token;
  const writer=token?createClient(supabaseConfig.url,supabaseConfig.anonKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}}):db;
  if(engine) after(()=>recordTeamChatWriter(writer,engine,{company,agent,run:sent.run}).catch(()=>{}));
  return reply({state:'started',run:sent.run},202);
 } catch { return refuse('teamChatFailed',500); }
}
