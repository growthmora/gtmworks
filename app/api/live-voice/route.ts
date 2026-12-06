import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { openLiveVoice, readLiveVoice } from '@/lib/live-voice';
import { isUuid } from '@/lib/uuid.mjs';
import { cappedBody } from '@/lib/request-body.mjs';

// A live voice conversation (#1496) in the person's own Conversation (lib/live-voice.ts). GET reads what it runs with;
// POST hands GPT-Live's WebRTC offer to the Engine, which opens the session with the Company's own OpenAI key and answers
// the session's answer, so no key reaches the page. GPT-Live is opened only where an Administrator turned it on: with it
// off, the answer is `off` and nothing is asked of the Engine's GPT-Live route. The offer is passed on once and logged
// nowhere.
const file='app/api/live-voice/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const statusOf={missing:404,notNow:503,failed:502,off:403} as const;

async function person(request:NextRequest,body:{company?:unknown,conversation?:unknown}|null) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {failed:reply({error:'liveVoiceNotAllowed'},401)};
 if(!isUuid(body?.company)||!isUuid(body.conversation)) return {failed:reply({error:'liveVoiceInvalid'},400)};
 const allowed=await routePermission(db,file,request.method,body.company,user.id);
 if(allowed==='failed') return {failed:reply({state:'notNow'},503)};
 if(allowed!=='allowed') return {failed:reply({error:'liveVoiceNotAllowed'},403)};
 return {db,where:{company:body.company as string,conversation:body.conversation as string,person:user.id}};
}

export async function GET(request:NextRequest) {
 try {
  const found=await person(request,Object.fromEntries(request.nextUrl.searchParams));
  if('failed' in found) return found.failed;
  const read=await readLiveVoice(found.db,found.where);
  return read.state==='found'?reply(read.options):reply({state:read.state},statusOf[read.state]);
 } catch { return reply({state:'notNow'},503); }
}

export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'liveVoiceNotAllowed'},403);
  // The offer is read only up to its limit, before anything else, so no request makes the server hold more.
  const raw=await cappedBody(request,80000); if(!raw) return reply({error:'liveVoiceInvalid'},400);
  const body=JSON.parse(new TextDecoder().decode(raw)) as {company?:unknown,conversation?:unknown,sdp?:unknown}|null;
  const found=await person(request,body);
  if('failed' in found) return found.failed;
  const opened=await openLiveVoice(found.db,found.where,{sdp:body?.sdp});
  return opened.state==='opened'?reply({sdp:opened.sdp}):reply({state:opened.state},statusOf[opened.state]);
 } catch { return reply({error:'liveVoiceInvalid'},400); }
}
