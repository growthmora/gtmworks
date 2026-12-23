import { NextRequest, NextResponse, after } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { settingSaveLine } from '@/lib/diagnostics.mjs';
import { changeCompanySetting, changeCompanySettings, engineSettings, readAgentSettings } from '@/lib/engine-settings.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { applyCompanyArchive } from '@/lib/agent-archive.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Engine settings gtmworks shows and changes (#125). Any active Member reads the listed settings of one Agent (or of
// every Agent); only an active Owner writes one, which lib/engine-settings.mjs checks again on the server and writes
// through the Engine to the Agent's profile, or for the whole Company to each Agent profile and the shared space. A
// setting is never a credential: the reader drops every value whose key ends api_key, and no value is logged here.
// Every Agent learns by itself (#1483, ADR 0062): a learning mode (`mode`) is refused (400) for one Agent and for the
// Company, and either of the Engine's write approvals is a key the managed configuration holds, refused as held (409)
// below. For the whole Company, the default model is applied to every Agent's profile at once and nothing is stored
// (#938, lib/company-apply.mjs): the answer names each Agent's outcome (written, unchanged, refused, unreachable). No
// Agent follows the Company.
// A setting of one Agent's Advanced settings (#1212) is any other the Engine's description publishes for its profile,
// written through the same path: a refused family is refused (403) and a key the managed configuration holds is refused
// (409) here, before any Engine call, whoever asks; the answer's `value` is what the Engine reports after the write.
// The value an Administrator has just changed there is applied to every Agent of the Company with `every: true` and no
// Agent (#1213): the same Company-wide apply as the default model (lib/company-apply.mjs), its
// answer naming each Agent's outcome; a refused family, a held key and a value the description refuses write nothing.
// The model of one of Hermes's side jobs (#1262, lib/side-jobs.mjs) is applied the same way, with `sideJob` and its
// value (provider/model, or null for the Engine's own choice): only its provider and model are written, never its
// address or key, which the write path refuses whoever asks.
const loggedSettings=new Set<unknown>([...engineSettings.map(entry=>entry.key),'archive']);
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
// A value a setting takes: text, a number, yes or no, or a list of text (an Agent's commands it never runs and the sites
// it never opens, #3707), which lib/engine-settings.mjs checks against the setting's own rule before any write.
const settingValue=(value:unknown)=>['string','number','boolean'].includes(typeof value)
 ||Array.isArray(value)&&value.length<=200&&value.every(item=>typeof item==='string'&&item.length<=300);
// The service answers an outcome, and this route decides its status and error code: a refused Role, an Agent not there,
// a shared profile, an Engine away, or a read-back that did not match.
function outcomeReply(result:Record<string,unknown>&{state?:string}) {
 const {state,...body}=result;
 // `savedAt` is when the server finished the write: the page holds the value until it reads itself again after that
 // time (app/settings-saved.ts, #661).
 if(state==='written') return reply({...body,savedAt:Date.now()});
 if(state==='invalid') return reply({error:'settingInvalid',...(body.problem?{problem:body.problem}:{})},400);
 if(state==='notAllowed') return reply({error:'settingNotAllowed'},403);
 if(state==='agentUnknown') return reply({error:'settingAgentUnknown'},404);
 if(state==='noEngine') return reply({error:'settingNoEngine'},409);
 if(state==='shared') return reply({error:'settingAgentShared'},409);
 if(state==='notEnabled') return reply({error:'settingModelNotEnabled'},409);
 if(state==='unknown') return reply({error:'settingUnknown'},400);
 if(state==='installOnly') return reply({error:'settingInstallOnly'},409);
 if(state==='held') return reply({error:'settingHeld'},409);
 if(state==='mismatch') return reply({error:'settingMismatch'},502);
 if(state==='unreachable') return reply({error:'settingFailed'},503);
 return reply({error:'settingFailed'},502);
}
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'settingNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'settingInvalid'},400);
  const agent=request.nextUrl.searchParams.get('agent');
  if(agent!==null&&!isUuid(agent)) return reply({error:'settingInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-settings/route.ts','GET',company,user.id)) return reply({error:'settingNotAllowed'},403);
  // `readAt` is when this read started, so the page lets it stand over a save it held from before (app/settings-saved.ts).
  const readAt=Date.now();
  return reply({...await readAgentSettings(db,{company,agent}),readAt});
 } catch { return reply({error:'settingFailed'},502); }
}
// Each save's steps (#661), written once the answer has gone as one agent_setting_saved line (docs/production-logs.md).
function saveClock() {
 const start=performance.now(); const steps:Record<string,number>={};
 return {steps,mark:(step:string)=>{ steps[step]??=performance.now()-start; }};
}
export async function POST(request:NextRequest) {
 const timing=saveClock(); const seen:{company?:unknown,setting?:unknown}={};
 const answer=await save(request,timing,seen);
 after(()=>{ try { timing.mark('done'); console.log(settingSaveLine({company:seen.company,setting:seen.setting,status:answer.status,steps:timing.steps})); } catch { /* A broken log never breaks a save. */ } });
 return answer;
}
async function save(request:NextRequest,timing:ReturnType<typeof saveClock>,seen:{company?:unknown,setting?:unknown}) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  timing.mark('signIn');
  if(!user) return reply({error:'settingNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'settingNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'settingInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)) return reply({error:'settingInvalid'},400);
  // Only a setting name this route knows reaches the log line; anything else a caller sent is logged as none.
  seen.company=body.company; seen.setting=body.settings!==undefined?'settings':loggedSettings.has(body.setting)?body.setting:null;
  // No learning mode is set any more (#1483): every Agent saves its notes and Skills by itself.
  if(body.mode!==undefined) return reply({error:'settingInvalid'},400);
  if(body.agent!==undefined&&!isUuid(body.agent)) return reply({error:'settingInvalid'},400);
  // A side job's model applied to every Agent (#1262): its name and provider/model, or null to leave it to the Engine.
  // Only its provider and model are ever written; its address and key are not settings this form can name.
  if(body.sideJob!==undefined) {
   seen.setting='side_job';
   if(typeof body.sideJob!=='string'||body.sideJob.length<1||body.sideJob.length>64||!(body.value===null||typeof body.value==='string')
    ||['agent','setting','every','settings'].some(field=>body[field]!==undefined)) return reply({error:'settingInvalid'},400);
   if(!await routeAllowed(db,'app/api/agent-settings/route.ts','POST',body.company,user.id)) return reply({error:'settingNotAllowed'},403);
   timing.mark('allowed');
   const applied=await applyCompanySetting(db,{company:body.company,setting:'sideJob',key:body.sideJob,value:body.value,undo:body.undo});
   if(applied.state!=='applied') return outcomeReply(applied);
   return outcomeReply({state:'written',sideJob:body.sideJob,value:applied.value,agents:applied.agents});
  }
  if(body.every!==undefined&&(body.every!==true||body.agent!==undefined||body.settings!==undefined)) return reply({error:'settingInvalid'},400);
  if(body.settings!==undefined) {
   if(typeof body.settings!=='object'||Array.isArray(body.settings)||!Object.keys(body.settings).length) return reply({error:'settingInvalid'},400);
   for(const [setting,value] of Object.entries(body.settings)) {
    if(typeof setting!=='string'||setting.length>120||setting.length<1||!settingValue(value)) return reply({error:'settingInvalid'},400);
   }
  }
  // `was` (#4246): the lists as the page read them, for a list in `settings` one Administrator changes while another does.
  if(body.was!==undefined&&(body.settings===undefined||!body.was||typeof body.was!=='object'||Array.isArray(body.was)||!Object.entries(body.was).every(([setting,list])=>Array.isArray(list)&&settingValue(list)&&Array.isArray(body.settings[setting])))) return reply({error:'settingInvalid'},400);
  if(body.settings===undefined&&(typeof body.setting!=='string'||body.setting.length>120||body.setting.length<1)) return reply({error:'settingInvalid'},400);
  // Every setting takes a string, number, boolean or a list of text. A model is written through the Engine's profile
  // route, never PUT /api/config (lib/engine-settings.mjs).
  if(body.settings===undefined&&!settingValue(body.value)) return reply({error:'settingInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-settings/route.ts','POST',body.company,user.id)) return reply({error:'settingNotAllowed'},403);
  timing.mark('allowed');
  // A setting of the Advanced settings tab applied to every Agent (#1213), by its Engine key.
  if(body.every===true) {
   const applied=await applyCompanySetting(db,{company:body.company,setting:'advanced',key:body.setting,value:body.value});
   if(applied.state!=='applied') return outcomeReply(applied);
   return outcomeReply({state:'written',setting:body.setting,value:applied.value,agents:applied.agents});
  }
  const companyWide=body.agent===undefined&&body.settings===undefined&&(body.setting==='model'||body.setting==='archive');
  if(companyWide) {
   if(body.setting==='archive') {
    const applied=await applyCompanyArchive(db,{company:body.company,value:body.value});
    if(applied.state!=='applied') return outcomeReply({state:applied.state});
    return outcomeReply({state:'written',value:applied.value,agents:applied.agents});
   }
   const applied=await applyCompanySetting(db,{company:body.company,setting:'defaultModel',value:body.value,undo:body.undo});
   if(applied.state!=='applied') return outcomeReply({state:applied.state==='unknown'?'invalid':applied.state});
   return outcomeReply({state:'written',value:applied.value,agents:applied.agents});
  }
  const result=body.settings!==undefined?await changeCompanySettings(db,{company:body.company,agent:body.agent,settings:body.settings,...(body.was?{was:body.was}:{}),timing})
   :await changeCompanySetting(db,{company:body.company,agent:body.agent,setting:body.setting,value:body.value,timing});
  return outcomeReply(result);
 } catch { return reply({error:'settingFailed'},500); }
}
