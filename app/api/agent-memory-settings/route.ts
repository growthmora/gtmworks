import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeAgentMemoryProvider, readAgentMemoryProvider, readAgentMemorySettings } from '@/lib/agent-memory-settings.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What an Agent's Memory tab shows past its notes (#3707, lib/agent-memory-settings.mjs): how its memory works and its
// long-term memory provider, read for any Member who sees the Agent. One provider's fields (`provider`) are read for an
// active Owner alone, who alone sets one up; the database checks that again (is_company_owner). The Owner changes the
// provider in use with POST, its non-secret fields with it; each key of how its memory works is written through
// POST /api/agent-settings, the one write path for an Engine setting.
const file='app/api/agent-memory-settings/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
function refused(state:string) {
 if(state==='invalid') return reply({error:'memorySettingsInvalid'},400);
 if(state==='notAllowed') return reply({error:'memorySettingsNotAllowed'},403);
 if(state==='missing') return reply({error:'memorySettingsNotFound'},404);
 if(state==='notOwn') return reply({error:'memorySettingsShared'},409);
 if(state==='noEngine') return reply({error:'memorySettingsNoEngine'},409);
 // The Engine's own refusal of a provider that is not ready, or one it does not know.
 if(state==='refused') return reply({error:'memoryProviderRefused'},400);
 return reply({error:'memorySettingsFailed'},state==='unreachable'?503:502);
}
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'memorySettingsNotAllowed'},401);
  const query=request.nextUrl.searchParams;
  const company=query.get('company'); const agent=query.get('agent'); const provider=query.get('provider');
  if(!isUuid(company)||!isUuid(agent)) return refused('invalid');
  if(!await routeAllowed(db,file,'GET',company,user.id)) return refused('notAllowed');
  if(provider===null) {
   // `readAt` is when this read started, so the tab lets it stand over a save it held from before (app/settings-saved.ts).
   const readAt=Date.now();
   const read=await readAgentMemorySettings(db,{company,agent});
   return read.state==='found'?reply({...read,readAt}):refused(read.state);
  }
  const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
  if(error||owner!==true) return refused('notAllowed');
  const fields=await readAgentMemoryProvider(db,{company,agent,provider});
  return fields.state==='found'?reply({fields:fields.fields}):refused(fields.state);
 } catch { return reply({error:'memorySettingsFailed'},500); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'memorySettingsNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return refused('notAllowed');
  const raw=await request.text(); if(raw.length>20000) return refused('invalid');
  let body:{company?:unknown,agent?:unknown,provider?:unknown,values?:unknown}|null=null;
  try { const parsed=JSON.parse(raw); body=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null; } catch { body=null; }
  if(!body||!isUuid(body.company)||!isUuid(body.agent)) return refused('invalid');
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return refused('notAllowed');
  const changed=await changeAgentMemoryProvider(db,{company:body.company,agent:body.agent,provider:body.provider,values:body.values});
  return changed.state==='chosen'?reply({active:changed.active}):refused(changed.state);
 } catch { return reply({error:'memorySettingsFailed'},500); }
}
