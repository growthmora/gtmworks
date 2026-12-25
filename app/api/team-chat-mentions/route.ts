import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';

// The signed-in person's own mentions in the Company's Team chats, as the bell lists them (#5084, app/shell-mentions.tsx): who, in
// which Agent's Team chat, at which message and when, never a word of it. One, or every one (`message` null), is marked read or unread
// by them. The database answers and marks the caller's own alone (my_team_chat_mentions, mark_team_chat_mentions); opening a chat
// marks what it shows (open_team_chat).
const file='app/api/team-chat-mentions/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function asked(method:'GET'|'POST',company:unknown) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {refused:reply({error:'signedOut'},401)} as const;
 if(!isUuid(company)) return {refused:reply({error:'mentionsInvalid'},400)} as const;
 const allowed=await routePermission(db,file,method,company,user.id);
 if(allowed!=='allowed') return {refused:reply({error:allowed==='failed'?'mentionsFailed':'mentionsNotAllowed'},allowed==='failed'?503:403)} as const;
 return {db,company} as const;
}
async function answer(db:Awaited<ReturnType<typeof supabase>>,company:string,failed:unknown=null) {
 const {data,error}=failed?{data:null,error:failed}:await db.rpc('my_team_chat_mentions',{c:company});
 if(!error&&data) return reply(data);
 logActionFailure('teamChatMentions',error);
 return reply({error:'mentionsFailed'},502);
}
export async function GET(request:NextRequest) {
 try {
  const from=await asked('GET',request.nextUrl.searchParams.get('company'));
  return 'refused' in from?from.refused:await answer(from.db,from.company);
 } catch(error) { logActionFailure('teamChatMentions',error); return reply({error:'mentionsFailed'},502); }
}
export async function POST(request:NextRequest) {
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'mentionsNotAllowed'},403);
 try {
  const raw=await request.text(); let body=null; if(raw.length<=1000) try { body=JSON.parse(raw); } catch { /* answered below */ }
  const one=body?.message!==null;
  if(typeof body?.read!=='boolean'||one&&(!isUuid(body.agent)||!Number.isSafeInteger(body.message)||body.message<0)) return reply({error:'mentionsInvalid'},400);
  const from=await asked('POST',body.company);
  if('refused' in from) return from.refused;
  const {error}=await from.db.rpc('mark_team_chat_mentions',{c:from.company,is_read:body.read,...(one?{agent:body.agent,message:body.message}:{})});
  return await answer(from.db,from.company,error);
 } catch(error) { logActionFailure('teamChatMentions',error); return reply({error:'mentionsFailed'},502); }
}
