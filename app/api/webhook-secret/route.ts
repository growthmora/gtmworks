import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { adoptAgentActs } from '@/lib/agent-acts.mjs';
import { companyProfile } from '@/lib/agent-toolsets.mjs';
import { serviceDb } from '@/lib/company-engine.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The secret of a webhook the main Agent made in a chat (#5330, ADR 0078), by the control under its reply: an Administrator of
// that Company copies it once, within the hour (POST), and any Member reads whether it still waits (GET). The Engine holds the
// secret and says when it was given; it passes through here to the one who pressed, is written nowhere and is in no log line.
const file='app/api/webhook-secret/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const copyId=/^[0-9a-f]{32}$/;
const states:Record<string,[string,number]>={gone:['gone',410],older:['agentsOlder',409]};
async function asked(method:'GET'|'POST',company:unknown,copy:unknown) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {refused:reply({error:'notAllowed'},401)};
 if(!isUuid(company)||typeof copy!=='string'||!copyId.test(copy)) return {refused:reply({error:'invalid'},400)};
 if(!await routeAllowed(db,file,method,company as string,user.id)) return {refused:reply({error:'notAllowed'},403)};
 const on=(await companyEngine(company as string,{reader:db}))?.on(companyProfile(company as string));
 return on?{on,person:user.id,company:company as string,copy}:{refused:reply({error:'failed'},502)};
}
const failure=(state:string)=>{ const [error,status]=states[state]??['failed',502]; return reply({error},status); };

export async function GET(request:NextRequest) {
 try {
  const query=request.nextUrl.searchParams; const at=await asked('GET',query.get('company'),query.get('copy'));
  if(at.refused) return at.refused;
  const read=await at.on.plugin.webhookSecret({copy:at.copy});
  return read.state==='waits'||read.state==='gone'?reply({waits:read.state==='waits'}):failure(read.state);
 } catch { return reply({error:'failed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'notAllowed'},403);
  const raw=await request.text(); if(raw.length>500) return reply({error:'invalid'},400);
  let body; try { body=JSON.parse(raw); } catch { return reply({error:'invalid'},400); }
  const at=await asked('POST',body?.company,body?.copy);
  if(at.refused) return at.refused;
  const given=await at.on.plugin.webhookSecret({copy:at.copy,person:at.person});
  if(given.state!=='given') return failure(given.state);
  // The Engine kept the act before it gave the secret; the slow pass writes its line when this cannot.
  await adoptAgentActs(serviceDb(),{company:at.company,from:{on:at.on,session:`secret:${at.copy}`}}).catch(()=>logActionFailure('conversation',new Error('A copied webhook secret was not logged yet')));
  return reply({secret:given.secret});
 } catch { return reply({error:'failed'},502); }
}
