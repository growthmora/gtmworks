import { after, NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeCompanyApp } from '@/lib/company-apps.mjs';
import { agentToolItems, agentToolTest, companyAppItems, companyAppTest } from '@/lib/company-app-items';
import { i18n } from '@/lib/i18n.mjs';
import { inReadScope, readStats, seenAgents } from '@/lib/engine/handle.mjs';
import type { ScopeStats } from '@/lib/engine/read-scope.mjs';
import { engineOf } from '@/lib/company-engine.mjs';
import { appsWithin, keepRead, keptKey, keptRead, measuredRead } from '@/lib/settings-part-kept.mjs';
import { settingsPartReadLine } from '@/lib/diagnostics.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { ownerNames } from '@/lib/company-owners.mjs';
import { readAppHistory } from '@/lib/app-history.mjs';

// The Company's apps (#30): any Member reads them, each with every Agent's state, in the reader's words (null when the
// Engine cannot be read), for the Connect apps sheet and the sidebar's count (#201); with `agent`, that Agent's connected
// tools for its details (#204). An Owner connects one for an Agent (the answer is the vendor's https sign-in page),
// follows or cancels that sign-in, or disconnects one for an Agent or for every Agent. The Agent is named by its id only; the database says which profile is its. lib/company-apps.mjs
// checks the Owner on the server for every step. Nothing from the request is logged; a sign-in the Engine could not
// start is logged once with the app and the Engine's words (#914, app_sign_in_failed), and the answer names only its reason.
// An address a person pastes to finish a sign-in (`finish`, #4621) holds a one-time code: it comes in the body, never in an
// address, and is neither logged nor kept.
//
// The list is kept in the web process's memory as the Settings parts are (#2498, #2477, lib/settings-part-kept.mjs): the
// last good read of it, per Company, Engine, reader, Role, and the Agents the reader sees, until a
// write to the Company's Engine drops it. `kept=1` asks only for that, at once, with no Engine call; each read of the
// list writes a settings_part_read line, part `apps` (docs/production-logs.md).
// The list, the kept list, an app's test and a refusal each name the person they were read for (`person`, #3252, #3262): the request is signed in
// by its cookie, which another tab may have changed, so the browser draws an answer only for the person its tab shows.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
// The kept list is no section of Settings' own: no page is drawn with it, only the browser's store asks for it.
const keptSection='companyApps';
export async function GET(request:NextRequest) {
 const began=performance.now();
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'appsNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'appsInvalid'},400);
  const agent=request.nextUrl.searchParams.get('agent');
  if(agent!==null&&!isUuid(agent)) return reply({error:'appsInvalid'},400);
  // The refusal names whom it refused (#3262), so a tab showing another person does not take it as theirs.
  if(!await routeAllowed(db,'app/api/company-apps/route.ts','GET',company,user.id)) return reply({error:'appsNotAllowed',person:user.id},403);
  // Who may connect one (#4561), for the box a chat shows: whether the reader is an Administrator, and the Administrators' names.
  if(request.nextUrl.searchParams.get('who')==='1') {
   const [{data:may,error},who]=await Promise.all([db.rpc('is_company_owner',{c:company}),ownerNames(db,company)]);
   return error?reply({error:'appsFailed'},503):reply({may:may===true,who});
  }
  // One connected app's own test, of one Agent (#770) or of the Company's every Agent (#898): the list reads `checking`
  // until it answers.
  const test=request.nextUrl.searchParams.get('test');
  if(test!==null) { const tested=/^[a-z0-9][a-z0-9_-]{0,63}$/.test(test)?agent?await agentToolTest(company,agent,test):await companyAppTest(company,test):null; return tested?reply({...tested,person:user.id}):reply({error:'appsFailed'},503); }
  // Who added one App and who last signed it in (#2519): the Activity log's own rows, read with the reader's session.
  const history=request.nextUrl.searchParams.get('history');
  if(history!==null) { const read=await readAppHistory(db,{company,app:history}); return read?reply({history:read}):reply({error:'appsFailed'},503); }
    if(agent) return reply(await inReadScope(async()=>({tools:await agentToolItems(company,agent)})));
  // The last good read is the reader's own, for the Agents they see now: no kept read is given or made without both known.
  const [{data:member},seen,record]=await Promise.all([db.from('members').select('role').eq('company_id',company).eq('person_id',user.id).is('removed_at',null).maybeSingle(),seenAgents(db,company),engineOf(company)]);
  const key=seen&&record?keptKey({company,engine:record.address,person:user.id,role:String(member?.role??''),seen,part:'apps'}):null;
  // An Engine read names its calls and its slowest route as a Settings part's does (#3266), so a slow list says what it waited on.
  const written=(source:'engine'|'kept',profiles:number,engine?:ScopeStats,authMs?:number)=>{ try { const ms=performance.now()-began; after(()=>{ try { console.log(settingsPartReadLine({company,part:'apps',ms,profiles,source,engine,authMs})); } catch { /* A broken log never breaks a read. */ } }); } catch { /* Nor does a log that cannot be scheduled. */ } };
  // The browser's first ask for a list it shows nothing of: what was last read, with no Engine call, or nothing kept.
  if(request.nextUrl.searchParams.get('kept')==='1') {
   const entry=key?keptRead(key):null;
   if(!entry) return reply({kept:false});
   written('kept',entry.profiles);
   return reply({...(entry.data as object),readAt:entry.readAt,kept:true,person:user.id});
  }
  const readAt=Date.now();
  // Every Agent's profile is read in one call to the Engine (#2478), kept for this read alone. The read is its request's
  // own, as a Settings part's is (#3237): a browser that left the page ends its Engine calls, and one that left before them
  // asks the Engine nothing (#3784).
  let engine:ScopeStats|undefined;
  const read=await measuredRead(()=>inReadScope(async()=>{ try { return await companyAppItems(company); } finally { engine=readStats(); } }),{signal:request.signal});
  // A list the Engine did not give (null), or one an Engine call inside it did not answer, is no read to keep. Nor is one
  // that names an Agent the key's view does not hold: the list read the Agents it may show itself, so a grant between the
  // two reads must not leave a broader list under the narrower view's key.
  const inView=appsWithin(read.value,seen);
  if(key&&record) keepRead(key,{data:{apps:read.value},readAt,engine:record.address,profiles:read.profiles,good:read.good&&inView,company,person:user.id,section:keptSection});
  written('engine',read.profiles,engine);
  return reply({apps:read.value,person:user.id});
 } catch { return reply({error:'appsFailed'},500); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'appsNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'appsNotAllowed'},403);
  const raw=await request.text(); if(raw.length>32768) return reply({error:'appsInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)) return reply({error:'appsInvalid'},400);
  if(body.agent!==undefined&&!isUuid(body.agent)) return reply({error:'appsInvalid'},400);
  if(!await routeAllowed(db,'app/api/company-apps/route.ts','POST',body.company,user.id)) return reply({error:'appsNotAllowed'},403);
  const result=await changeCompanyApp(db,{company:body.company,agent:body.agent,agents:body.agents,person:user.id,app:body.app,action:body.action,fields:body.fields,token:body.token,keys:body.keys,address:body.address});
  return reply(result.body,result.status);
 } catch { return reply({error:'appsFailed'},500); }
}
