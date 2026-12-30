import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { secretLike } from '@/lib/secret-text.mjs';
import { changeAgentAbout } from '@/lib/agent-about.mjs';
import { changeAgentName, cleanAgentName } from '@/lib/agent-name.mjs';
import { changeAgentInstructions } from '@/lib/agent-instructions.mjs';
import { changeAgentVoice } from '@/lib/agent-voice.mjs';
import { changeAgentEffort } from '@/lib/agent-effort.mjs';
import { changeAgentArchive, validArchive } from '@/lib/agent-archive.mjs';
import { changeCompanySkillEnabled } from '@/lib/company-skills.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// One Agent's settings page (#161, #162, #176, #179, #180): every changed field is saved at once on the Agent's own Engine
// profile. The request runs as the signed-in person; the route accepts an Owner or a Manager, and each field is checked
// again by the database before the Engine is written, then logged. `changes` holds a key per field: `about` is the
// profile's description (check_agent_setting / log_agent_setting); `instructions` is the profile's SOUL.md outside the
// section gtmworks keeps, written by the Owner alone (check_agent_owner_setting); `voice` is the Voice section's values,
// its speaking language, speed and voice (check_agent_setting / log_agent_setting); `effort` is the thinking level, the
// Owner's alone (check_agent_owner_setting / log_engine_setting, with old and new); `archive` is the Engine's own sweep of
// the Agent's idle Conversations, {on, days} (#1470, check_agent_setting / log_agent_setting with Off or the days); and
// `name` is the Agent's name (#1569), its profile's name to show and gtmworks's own, checked before any write and written
// first (check_agent_setting / check_agent_name / rename_agent, which logs the old and new name); `skill:<name>` is one Skill's
// switch, "on" or "off" (hold_agent_change, one row per Skill). Good morning is a Routine since #1030, changed where every
// Routine is. Later fields join with their own checks. Nothing in this body reaches a log, and the Engine's answer is what the page shows.
const skillName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
// The largest body this page may send: How it works can reach the Engine's own 500,000-character son cap, with the rest
// of the draft beside it.
const bodyLimit=600000;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
// A name refused says why, so the page can say it: empty, too long, like a secret, or another Agent's; and a save the
// Engine left unanswered, whose name there may differ from gtmworks's until the next save (unsettled).
const nameRefusals:Record<string,string>={empty:'agentNameEmpty',tooLong:'agentNameTooLong',secret:'agentNameSecret',taken:'agentNameTaken',unsettled:'agentNameUnsettled'};
const refusedName=(state:string)=>nameRefusals[state]?reply({error:nameRefusals[state]},state==='taken'?409:state==='unsettled'?502:400):refused(state);
// Each refusal of a field, as the page's answer: a person not allowed or an Agent not theirs, a malformed or too long
// field or a voice the Engine does not offer, no Engine, or the Engine's own failure.
// `extra` is what was saved before the refusal (the name alone, #2024 review), so the page draws it at once.
const refused=(state:string,extra:object={})=>state==='notOwn'||state==='notAllowed'?reply({error:'agentPageNotAllowed',...extra},403)
 :state==='invalid'||state==='tooLong'||state==='noVoices'||state==='shared'||state==='essential'||state==='needed'?reply({error:'agentPageInvalid',...extra},400)
 :state==='older'?reply({error:'agentsOlder',...extra},409)
 :state==='noEngine'?reply({error:'agentPageNoEngine',...extra},503):reply({error:'agentPageFailed',...extra},502);
export async function POST(request:NextRequest) {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return reply({error:'agentPageNotAllowed'},401);
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'agentPageNotAllowed'},403);
 const raw=await request.text();
 if(!raw.length||raw.length>bodyLimit) return reply({error:'agentPageInvalid'},400);
 let body:{company?:unknown,agent?:unknown,changes?:unknown,was?:unknown}|null=null;
 try { body=JSON.parse(raw) as {company?:unknown,agent?:unknown,changes?:unknown,was?:unknown}|null; } catch { return reply({error:'agentPageInvalid'},400); }
 const changes=body?.changes&&typeof body.changes==='object'&&!Array.isArray(body.changes)?body.changes as Record<string,unknown>:null;
 if(!isUuid(body?.company)||!isUuid(body.agent)||!changes||!Object.keys(changes).length) return reply({error:'agentPageInvalid'},400);
 // `was` (#4292): the texts the page opened on, so a save made over someone else's change since is refused with what is there now.
 const opened=(key:'about'|'instructions')=>{ const texts=body?.was as Record<string,unknown>|null|undefined; return typeof texts?.[key]==='string'?{was:texts[key] as string}:{}; };
 // Every field is read before any write: one malformed key saves nothing.
 const about=typeof changes.about==='string'?changes.about:undefined;
 const agentName=typeof changes.name==='string'?changes.name:undefined;
 const instructions=typeof changes.instructions==='string'?changes.instructions:undefined;
 const effort=typeof changes.effort==='string'?changes.effort:undefined;
 const voice=changes.voice;
 const archive=changes.archive;
 const skills:Record<string,boolean>={};
 for(const [key,value] of Object.entries(changes)) {
  if(key==='about'||key==='name'||key==='instructions'||key==='effort') { if(typeof value!=='string') return reply({error:'agentPageInvalid'},400); continue; }
  if(key==='voice') { if(!value||typeof value!=='object'||Array.isArray(value)) return reply({error:'agentPageInvalid'},400); continue; }
  if(key==='archive') { if(!validArchive(value)) return reply({error:'agentPageInvalid'},400); continue; }
  const name=key.startsWith('skill:')?key.slice(6):null;
  if(!name||!skillName.test(name)||(value!=='on'&&value!=='off')) return reply({error:'agentPageInvalid'},400);
  skills[name]=value==='on';
 }
 if(!await routeAllowed(db,'app/api/agent-page/route.ts','POST',body.company,user.id)) return reply({error:'agentPageNotAllowed'},403);
 // A key pasted into About or How it works is refused here, as the note and Skill writes refuse it, before any write and
 // after the permission check, so a person with no Role cannot make the server read their text (#2019).
 if((about!==undefined&&secretLike(about))||(instructions!==undefined&&secretLike(instructions))) return reply({error:'agentPageInvalid'},400);
 if(agentName!==undefined) { const clean=cleanAgentName(agentName); if(clean.state!=='ok') return refusedName(clean.state); }
 const saved:Record<string,unknown>={}; let sectionChars:number|undefined;
 // A save that changes the Agent's stored prompt (its instructions, a Skill on or off) asks the Conversations already open to
 // rebuild it; one that could not ask is said, so the page does not claim the next message uses it (#2538).
 // Each refresh is profile-wide and asked after its own write, so the last one asked is the one that counts: an earlier
 // failure is covered by a later success, and a later failure leaves its own write unread by the open ones.
 let openKept=false;
 // A field refused after others were written names those (#4220), so the page takes them as saved: the Engine holds them.
 const written=()=>Object.keys(saved).length?{saved}:{};
 try {
  if(agentName!==undefined) {
   const changed=await changeAgentName(db,{company:body.company,agent:body.agent,name:agentName,person:user.id});
   if(changed.state!=='written') return refusedName(changed.state);
   saved.name=changed.name;
  }
  if(about!==undefined) {
   const changed=await changeAgentAbout(db,{company:body.company,agent:body.agent,description:about,...opened('about')});
   if(changed.state==='changed') return reply({error:'agentPageChanged',now:{about:changed.description},...written()},409);
   if(changed.state!=='written') return refused(changed.state,written());
   saved.about=changed.description;
  }
  if(instructions!==undefined) {
   const changed=await changeAgentInstructions(db,{company:body.company,agent:body.agent,instructions,...opened('instructions')});
   if(changed.state==='changed') return reply({error:'agentPageChanged',now:{instructions:changed.instructions},...written()},409);
   if(changed.state!=='written') return refused(changed.state,written());
   saved.instructions=changed.instructions; sectionChars=changed.sectionChars;
   openKept=changed.openKept===true;
  }
  if(effort!==undefined) {
   const changed=await changeAgentEffort(db,{company:body.company,agent:body.agent,effort});
   if(changed.state!=='written') return refused(changed.state,written());
   saved.effort=changed.effort;
  }
  if(voice!==undefined) {
   const changed=await changeAgentVoice(db,{company:body.company,agent:body.agent,voice});
   if(changed.state!=='written') return refused(changed.state,written());
   saved.voice=changed.voice;
  }
  if(archive!==undefined) {
   const changed=await changeAgentArchive(db,{company:body.company,agent:body.agent,archive});
   if(changed.state!=='written') return refused(changed.state,written());
   saved.archive=changed.archive;
  }
  for(const [name,enabled] of Object.entries(skills)) {
   const changed=await changeCompanySkillEnabled(db,{company:body.company,agent:body.agent,name,enabled});
   if(changed.state!=='changed') return refused(changed.state,written());
   saved[`skill:${name}`]=enabled?'on':'off';
   openKept=changed.openKept===true;
  }
  return reply({saved,...(sectionChars===undefined?{}:{sectionChars}),...(openKept?{openKept:true}:{})});
 } catch { return reply({error:'agentPageFailed',...written()},500); }
}
