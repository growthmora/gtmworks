import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { visibleSections } from '@/lib/settings-sections.mjs';
import { companyEngine, inReadScope, readStats, seenAgents } from '@/lib/engine/handle.mjs';
import type { ScopeStats } from '@/lib/engine/read-scope.mjs';
import { engineOf } from '@/lib/company-engine.mjs';
import { keepRead, keptKey, keptRead, measuredRead } from '@/lib/settings-part-kept.mjs';
import { settledRead } from '@/lib/settings-part-good.mjs';
import { sectionOfPart } from '@/lib/settings-part-sections.mjs';
import { settingsPartReadLine } from '@/lib/diagnostics.mjs';
import { readCompanyKeysOut, readCompanySignIns } from '@/lib/company-sign-in.mjs';
import { readCompanyModels } from '@/lib/engine-settings.mjs';
import { readCompanyImages } from '@/lib/image-provider.mjs';
import { companyHasModel, readCompanyKeys } from '@/lib/provider-keys.mjs';
import { readCompanyProviderLimits } from '@/lib/provider-limit';
import { readyRoleMarks } from '@/lib/ready-role-marks';
import { readProviderModels } from '@/lib/provider-models.mjs';
import { readCompanySpeech } from '@/lib/company-speech.mjs';
import { readSavedSignIns } from '@/lib/saved-sign-ins.mjs';
import { readToolKeys } from '@/lib/tool-keys.mjs';
import { readCompanyWebSearch } from '@/lib/web-search.mjs';
import { readCompanyVideo } from '@/lib/video-provider.mjs';
import { managedUsage, usageView } from '@/lib/company-app-items';
import { readAgentUsage } from '@/lib/company-apps.mjs';
import { readCompanyLearning } from '@/lib/company-learning.mjs';
import { readCompanySkillPage } from '@/lib/company-skill-page.mjs';
import { readCompanyRoutines } from '@/lib/agent-routines.mjs';
import { readKnowledge } from '@/lib/company-knowledge-skill.mjs';
import { knowledgePagesOf } from '@/lib/company-knowledge.mjs';
import { readBusinessLines } from '@/lib/business-lines.mjs';
import { readAgentAbout, readAgentAbouts } from '@/lib/agent-about.mjs';
import { readAgentSkills } from '@/lib/company-skills.mjs';
import { readAppSkills } from '@/lib/app-skills.mjs';
import { readAgentToolsets } from '@/lib/agent-engine-tools.mjs';
import { readAgentInstructions } from '@/lib/agent-instructions.mjs';
import { readAgentVoice } from '@/lib/agent-voice.mjs';
import { readAgentArchive, readCompanyArchive } from '@/lib/agent-archive.mjs';
import { readAgentPermissions } from '@/lib/standing-permissions.mjs';
import { readAgentPresence } from '@/lib/agent-presence.mjs';
import { personConversations } from '@/lib/conversation-list';
import { i18n } from '@/lib/i18n.mjs';
import { roleAtLeast, type Role } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { memberRole } from '@/lib/shared-reads.mjs';
import { asOneRequest } from '@/lib/one-request.mjs';

// One part a screen draws from the Engine (#791, #898, ADR 0030), read by the browser after its page is drawn, so no
// screen waits on the Engine: Models' sign-ins, model choices, provider keys, each Provider's models and
// speech-to-text; a new chat's two lines above its box, and its gallery's marks; the tools' keys and backends; the work sandbox, usage, learning, a learned Skill's page, Routines, the Company knowledge text and the Business lines; and
// on an Agent's page its About, Skills, How it works, voice, standing permissions, model choices. The Agents' presence and
// About are read on any screen that shows the Shell. Each
// part is its own request, so one the Engine is slow to answer holds up no other, and the browser sends at most four at
// once (lib/settings-part-queue.mjs); a part that reads every Agent's profile holds a few Engine calls open at most
// (lib/call-gate.mjs, #899). Each part is read by the Roles its section opens for (lib/settings-sections.mjs),
// with the reader's own session, so an Agent the reader is not shown reads as not found. `readAt` is when the read
// started, so a save the page holds from after it stands (app/settings-saved.ts). A part the Engine did not answer comes
// back as its unread shape, and the browser keeps its last good read. So does the web process (#2477,
// lib/settings-part-kept.mjs): `kept=1` asks only for what it last read of the part, at once, and each read writes a
// settings_part_read line (docs/production-logs.md). `since` is when the page the read is for was drawn: the read takes the
// answers of routes another part of that page asked of the Engine since then (lib/engine/read-scope.mjs landedReads, #3216).
// Each answer says in its Server-Timing header what the read spent where (`auth`: the session and the reader's Role; `engine`:
// waiting on the Engine's answers, with how many routes it asked, joined and took as landed, its own calls and its slowest
// call by route, #3266; the batches a write dropped stay in the log line, since a write to another Company's Engine in this
// process drops them too and the reader may not see that Company; `read`: the whole part's read),
// so the time a part waited in the browser's queue, on the Engine and on the server's own work are told apart.
const file='app/api/settings-parts/route.ts';
const skillName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const reply=(body:object,status=200,timing='')=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store',...(timing?{'Server-Timing':timing}:{})}});
const dur=(ms:number)=>Math.max(0,Math.round(ms));
const serverTiming=(auth:number,read:number,engine:ScopeStats|undefined)=>[`auth;dur=${dur(auth)}`,
 ...(engine?[`engine;dur=${dur(engine.engineMs)};desc="asked ${engine.asked} joined ${engine.joined} landed ${engine.landed} calls ${engine.calls}${engine.slowest?` slowest ${engine.slowest} ${dur(engine.slowestMs)}ms`:''}"`]:[]),`read;dur=${dur(read)}`].join(', ');
// The service client the key read settles key holds with (lib/provider-keys.mjs), as the keys route does.
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
type Db=Awaited<ReturnType<typeof supabase>>;
type Ask={db:Db,company:string,role:string,person:string,agent:string,skill:string,days:7|30|90};
// Each part: the least Role it is read by when that is more than its section's (lib/settings-part-sections.mjs: read only by
// a Role that section opens for), whether it needs an Agent (or a Skill), and its read.
const parts:Record<string,{role?:Role,agent?:boolean,skill?:boolean,read:(ask:Ask)=>Promise<unknown>}>={
 signIns:{read:({db,company,role})=>readCompanySignIns(db,{company,owner:roleAtLeast(role,'owner')})},
 // The keys the shared space's and each Agent's pool found out of usage (#2965), and each Agent's cooled model (#3433).
 // It is its own read, asked behind the screen's controls (#3884): the sign-ins draw the accounts without waiting on every
 // Agent's pool and model list, and the quota fills in after; a sign-in read that carried it still can (kept from an older
 // page), and a pool that does not answer still holds back no subscription row (#2997).
 keysOut:{read:({db,company})=>readCompanyKeysOut(db,{company})},
 models:{read:({db,company,role})=>readCompanyModels(db,{company,owner:roleAtLeast(role,'owner')})},
 // What the Agents make images with, one row of that screen: a part of its own, so no model waits for it (#4510).
 images:{read:({db,company})=>readCompanyImages(db,{company})},
 keys:{read:({db,company})=>readCompanyKeys(db,service(),{company})},
 providers:{read:({db,company})=>readProviderModels(db,{company})},
 speech:{read:({db,company})=>readCompanySpeech(db,{company})},
 // The two lines a new chat says above its box (#4909), the first in an empty Conversation too (#4942): whether the Company has any model (#422; `failed` when no read could
 // tell), and each provider whose every account is at its limit (#3997). Only who may write there reads them, as the section says.
 hasModel:{read:async({db,company})=>{ const has=await companyHasModel(db,{company}).catch(()=>null); return has===null?{state:'failed'}:{state:'found',has}; }},
 providerLimits:{read:async({db,company})=>{ const limits=await readCompanyProviderLimits(db,{company}).catch(()=>null); return limits===null?{state:'failed'}:{state:'found',limits}; }},
 // The ready-made roles the reader already asked Lead (`agent`) for, or had an Agent made from (#2983), for the gallery over a new
 // chat (#5784): an Administrator's, as the gallery is.
 roleMarks:{role:'owner',agent:true,read:async({db,company,agent,person})=>({state:'found',marks:await readyRoleMarks(db,{company,lead:agent,person})})},
 // Settings › Tools (#1132, #3707): the keys the Engine's tools use and whether each is set, and what every Agent searches
 // the web and makes videos with. Each was a route of its own that kept nothing and asked the Engine once an Agent (#4405);
 // the changes stay on those routes. `readAt` is the picker's own, for what it applied since. A video backend is its row's
 // own name, which is also its key in the picker.
 savedSignIns:{role:'owner',read:({db,company})=>readSavedSignIns(db,{company})},
 toolKeys:{role:'owner',read:({db,company})=>readToolKeys(db,service(),{company})},
 webSearch:{role:'owner',read:async({db,company})=>{ const readAt=Date.now(); return {...await readCompanyWebSearch(db,{company}),readAt}; }},
 videoBackend:{role:'owner',read:async({db,company})=>{ const readAt=Date.now(); const read=await readCompanyVideo(db,{company});
  return read.state==='found'?{state:read.state,options:read.options.map((name:string)=>({key:name,name})),agents:read.agents,readAt}:{state:read.state}; }},
 // Whether the Company's work sandbox answers (#398), from its own Engine's ssh backend.
 sandbox:{read:async({company})=>{ try { return await (await companyEngine(company))?.on('default')?.files.sandbox()??{state:'unreachable'}; } catch { return {state:'unreachable'}; } }},
 // The Company's auto-archive choice (#3912), read from every Agent's profile: every Role that opens Company reads it,
 // an Administrator alone changes it.
 companyArchive:{read:({db,company})=>readCompanyArchive(db,{company})},
 // The Agents whose Engine profile the Engine no longer holds (#1058): one read for the page and the list that draw them.
 presence:{read:({db,company})=>readAgentPresence(db,{company})},
 // Every Agent's About, from the Engine's own profile list (#2104): one read for every screen that shows one, so a copy
 // gtmworks used to keep is never shown.
 abouts:{read:({db,company})=>readAgentAbouts(db,{company})},
 // The token use of the period of every Company the reader manages (#347, #32).
 usage:{read:({person,days})=>managedUsage(person,days)},
 // One Agent's own usage for its page (#3996): the Agent must be one the reader sees (agentEngine), any Role that sees it.
 agentUsage:{agent:true,read:({db,company,agent,days})=>readAgentUsage(db,{company,agent,days})},
 // The reader's own Conversations with this Agent, for its Activity tab's Conversations section (#4042): each with a
 // session, newest first, from the same personConversations read the lists use. One whose session is still being started has
 // neither title nor options to show: it is left out, and `starting` has the section read the list again until it is there (#5502).
 agentConversations:{agent:true,read:async({db,company,agent,person})=>{
  const {t}=i18n();
  const found=await personConversations(db,company,t,{person}).catch(()=>null);
  if(found===null) return {state:'unread',conversations:[]};
  const chats=found.filter(chat=>chat.agent===agent&&chat.session);
  return {state:'found',conversations:chats.filter(chat=>!chat.starting).map(chat=>({id:chat.id,title:chat.title})),...(chats.some(chat=>chat.starting)?{starting:true}:{})};
 }},
 learning:{read:({db,company})=>readCompanyLearning(db,{company}).catch(()=>({state:'failed',agents:null}))},
 skillPage:{agent:true,skill:true,read:({db,company,agent,skill,person})=>readCompanySkillPage(db,{company,agent,name:skill,person}).catch(()=>null)},
 routines:{read:({db,company})=>readCompanyRoutines(db,{company}).catch(()=>({state:'failed',agents:null}))},
 knowledge:{read:({db,company})=>readKnowledge(db,company).catch(()=>({state:'failed',parts:null}))},
 // The pages that hold text (#2064), drawn under a Conversation's thread as the current Company knowledge its Agent is
 // given: the same section, so the same Roles read it, and the text stays in the Engine.
 knowledgePages:{read:({db,company})=>readKnowledge(db,company).catch(()=>({state:'failed',parts:null})).then(read=>({state:read.state,pages:read.parts?knowledgePagesOf(read.parts):[]}))},
 // The Company's Business lines (#1157), from the business-lines Skill of its shared space, for every Role.
 lines:{read:({db,company})=>readBusinessLines(db,company).catch(()=>({state:'failed',lines:null}))},
 // The Skills of every Agent the reader sees, for the Connect apps search when no App matches (#2515): every Role that
 // sees Agents reads it, a Viewer too, as every Role reads the apps.
 appSkills:{read:({db,company})=>readAppSkills(db,{company})},
 about:{agent:true,read:({db,company,agent})=>readAgentAbout(db,{company,agent})},
 skills:{agent:true,read:({db,company,agent})=>readAgentSkills(db,{company,agent})},
 // The Engine's own tools the Agent's profile has On and Off (#2514), a view only.
 toolsets:{agent:true,read:({db,company,agent})=>readAgentToolsets(db,{company,agent}).catch(()=>({state:'failed',toolsets:null}))},
 how:{agent:true,read:({db,company,agent})=>readAgentInstructions(db,{company,agent})},
 voice:{agent:true,read:({db,company,agent})=>readAgentVoice(db,{company,agent})},
 // Archiving the Agent's idle Conversations (#1470): drawn for a Manager and up only, so no one else reads it.
 archive:{role:'manager',agent:true,read:({db,company,agent})=>readAgentArchive(db,{company,agent})},
 permissions:{agent:true,read:({db,company,agent})=>readAgentPermissions(db,{company,agent}).catch(()=>({state:'failed',permissions:null}))},
 agentModel:{agent:true,read:({db,company,agent,role})=>readCompanyModels(db,{company,agent,owner:roleAtLeast(role,'owner')}).catch(()=>({models:null}))},
};
export const GET=(request:NextRequest)=>asOneRequest(()=>read(request));
async function read(request:NextRequest) {
 const began=performance.now();
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'settingNotAllowed'},401);
  const query=request.nextUrl.searchParams;
  const company=query.get('company'); const name=query.get('part'); const agent=query.get('agent')??''; const skill=query.get('skill')??'';
  const part=name&&Object.hasOwn(parts,name)?parts[name]:null;
  const section=sectionOfPart(name);
  if(!isUuid(company)||!part||!section||(part.agent&&!isUuid(agent))||(part.skill&&!skillName.test(skill))) return reply({error:'settingInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'settingNotAllowed'},403);
  const {data:member}=await memberRole(db,company,user.id);
  const role=String(member?.role??'');
  if(!visibleSections(role).some(([key])=>key===section)||(part.role&&!roleAtLeast(role,part.role))) return reply({error:'settingNotAllowed'},403);
  const days=query.get('period')==='90'?90:query.get('period')==='30'?30:7;
  // The last good read is the reader's own, for the Agents they see now: no kept read is given or made without both known.
  // Usage is read of every Company the reader manages, so what they see of all of them stands for it, not this one alone.
  const [seen,record]=await Promise.all([name==='usage'?usageView(user.id):seenAgents(db,company),engineOf(company)]);
  const key=seen&&record?keptKey({company,engine:record.address,person:user.id,role,seen,part:name!,agent,skill,days}):null;
  const written=(source:'engine'|'kept',profiles:number,engine?:ScopeStats,authMs?:number)=>{ try { const ms=performance.now()-began; after(()=>{ try { console.log(settingsPartReadLine({company,part:name!,ms,profiles,source,engine,authMs})); } catch { /* A broken log never breaks a read. */ } }); } catch { /* Nor does a log that cannot be scheduled. */ } };
  // The browser's first ask for a part it shows nothing of: what was last read, with no Engine call, or nothing kept.
  if(query.get('kept')==='1') {
   const entry=key?keptRead(key):null;
   if(!entry) return reply({kept:false});
   written('kept',entry.profiles);
   return reply({data:entry.data,readAt:entry.readAt,kept:true});
  }
  const askedAt=Date.now();
  const since=Number(query.get('since'));
  const authed=performance.now();
  // The Engine reads of a part for every Agent are asked of gtmworks's plugin in one call (#2478), kept for this read alone.
  let engine:ScopeStats|undefined;
  // The read is this request's own (#3237): a browser that leaves the page ends its Engine calls, and a read it left is not kept.
  const read=await measuredRead(()=>inReadScope(async()=>{ try { return await part.read({db,company,role,person:user.id,agent,skill,days}); } finally { engine=readStats(); } },{since}),{signal:request.signal});
  // Kept only when good in its part's own shape, as the browser judges it (lib/settings-part-good.mjs, #2997): a read whose
  // sign-ins are unknown never replaces the last good one, and a stopped Engine's answer is definite though its call failed.
  const settled=settledRead(name!,read.value,read.good);
  // A read is as new as the oldest Engine answer it took that another part's read had asked since the page was drawn (#3216).
  const readAt=engine?.landedAt?Math.min(askedAt,engine.landedAt):askedAt;
  if(key&&record) keepRead(key,{data:read.value,readAt,engine:record.address,profiles:read.profiles,good:settled.good,company,person:user.id,section});
  written('engine',read.profiles,engine,authed-began);
  return reply({data:read.value,readAt,...(settled.partial?{partial:true}:{})},200,serverTiming(authed-began,performance.now()-authed,engine));
 } catch { return reply({error:'settingFailed'},502); }
}
