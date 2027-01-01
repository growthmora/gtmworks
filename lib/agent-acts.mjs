import { agentSetting } from './agent-settings.mjs';
import { appKey } from './app-catalogue.mjs';
import { companyProfile } from './agent-toolsets.mjs';
import { companyEngine, isRoutineSchedule, isWebhookName } from './engine/handle.mjs';
import { viewFolder } from './live-steps.mjs';
import { isUuid } from './uuid.mjs';

// What the main Agent's team tools carried out, kept by gtmworks's plugin inside the Engine (#1134, #1135, #1352, spec #1124), written
// into the Activity log with the Administrator's name. The plugin records each act on the main Agent's profile
// (gtmworks-plugin/acts.py); gtmworks reads them through the Engine handle and asks the database to write the one row:
//  - a Conversation's live read asks at once for the acts of its own session, naming the person the session was marked
//    for (app/api/conversation-live), so the Activity log is written before the reply ends;
//  - the slow check for drift (keepMadeAgents, every five minutes, never on a page read) reads every act, as it reads the
//    Agents the main Agent made.
// The database refuses an act whose actor did not hold an Administrator's role at the act's time, or whose Agent is not
// the Company's, and writes an act once however often it is read: the plugin's id for it is the row's own.
// A reader pages through the plugin's record by the rowid it kept each act under, and the slow check remembers the last
// one it read, so acts left by a worker that was away are written rather than hidden under the newest page.
// Every Agent's own saves are read the same way (#1568): each profile keeps its own, which a Conversation's live read of
// that profile's session writes, and the slow check reads every Agent's profile of the Company for (lib/made-agents.mjs).

// The plugin's settings tool (gtmworks-plugin/__init__.py SETTING_TOOL), as its acts name it.
export const agentSettingTool='gtmworks_change_agent_setting';
// The plugin's removal tool (REMOVE_TOOL), whose act names the setting `removed` (#1136): it deleted the Agent's profile,
// and the database removes the Agent's row and its Conversations as Settings' removal does (record_main_agent_removal),
// so it leaves the Agents list, the sidebar and every Conversations list; the reader answers which Agents left, for the
// live read to tell the page. The database's refusal of an act whose person was no Administrator then leaves the row,
// whose profile is gone: Settings' removal of it finishes, as the Engine answers it has none (lib/agent-removal.mjs).
export const agentRemovalTool='gtmworks_remove_agent';
// The plugin's give tool (GIVE_TOOL, #1135): one act per App given to an Agent, by the give tool or as the make tool made
// the Agent. Its `setting` is the App and its `new` whether the App works or waits for that Agent's sign-in; the database
// writes the app_connected row the Apps screen writes, with the Administrator as its actor (record_main_agent_app).
export const giveAppsTool='gtmworks_give_apps';
const givenStates=new Set(['working','sign_in']);
// The plugin's make tool (TOOL, #885), whose act names the setting `made` (#1353): the person the session was marked for
// asked for the Agent it made. The act is kept before the Apps the new Agent starts with are given, and before the tool's
// answer reaches the session, so whichever read comes first adds the Agent naming the Administrator whose ask it was
// (adopt_engine_agents writes the Activity log row and the Agent's requester), never as one nobody asked for.
export const madeAgentTool='gtmworks_make_agent';
/** @param {any} act */
const isMadeAct=act=>act.tool===madeAgentTool&&act.setting==='made';
// The plugin's routine tool (ROUTINE_TOOL, #1352): a Routine put on another Agent's own profile. Its `setting` is the
// Routine's name and its `new` its schedule; the database writes the routine_created row Settings › Recurring tasks
// writes for a task added by hand, with the Administrator as its actor (record_main_agent_routine).
export const agentRoutineTool='gtmworks_add_routine';
// The plugin's webhook tool (webhook_tool.py TOOL, #5330): an act on a webhook of the main Agent or another Agent. Its `setting` is
// the webhook's name, its `old` what was done and its `new` the power, what changed or what a test came to; the copy of a new one's
// secret is one too. The database writes the row (record_main_agent_webhook), and names the main Agent itself when none is.
export const agentWebhookTool='gtmworks_manage_webhook';
// The plugin's start-after tool (after_tool.py TOOL, #5424): what a Routine of the main Agent or another Agent starts after. Its
// `setting` is the Routine's name, its `old` what was done and its `new` the Engine's id of the Routine. The database writes the row
// (record_main_agent_routine_after).
export const startAfterTool='gtmworks_start_after';
// The plugin's Pause tool (pause_tool.py TOOL, #5938). It keeps no act: what it did is in the plugin's own lines of each press and lift,
// which the same read of a live chat takes (lib/agent-pauses.mjs).
const pauseAgentsTool='gtmworks_pause_agents';
const afterActs=new Set(['set','removed']);
const webhookActs=new Set(['made','changed','switched_off','switched_on','tested','deleted','secret_copied']);
// Its secret or its address put into a Vercel project, or sent there with no answer (vercel_env.py, #5331): `new` is where, `[team/]project/variable/environments`
// (record_main_agent_webhook_sent).
const webhookSends=new Set(['secret_sent','address_sent','secret_unsure','address_unsure']);
const sentTo=/^((?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,99})\/([A-Za-z][A-Za-z0-9_]{0,99})\/((?:production|preview|development)(?:,(?:production|preview|development)){0,2})$/;
/** @param {any} act */
const webhookSend=act=>act.tool===agentWebhookTool&&webhookSends.has(act.old)?sentTo.exec(String(act.new)):null;
/** The team tools that change something, each of which keeps an act. */
const teamTools=new Set([madeAgentTool,agentSettingTool,giveAppsTool,agentRemovalTool,agentRoutineTool,agentWebhookTool,startAfterTool,pauseAgentsTool]);
/** Whether a line of a live read calls for the acts to be read, one reader's lines in order: a call of a team tool is done, a
 * Turn that made one ended, or a Turn ended with none of its Steps told, so what it called is not known (it was over
 * before it was read, lib/team-chat-live.mjs). @returns {(line:object)=>boolean} */
export function actsDue() {
 let called=/** @type {number|null} */(null); const fold=viewFolder();
 return rawLine=>{
  const line=fold(rawLine); if(!line) return false;
  if('steps' in line&&Array.isArray(line.steps)) {
   const done=line.steps.filter((/** @type {any} */ step)=>teamTools.has(step.tool)&&step.state==='done').length;
   const due=done>(called??0); called=done; return due;
  }
  if(!('end' in line)) return false;
  const due=line.end==='ended'&&called!==0; called=null; return due;
 };
}
// The routine tool's second act for a task it sent to the Agent's team chat (#1547): its delivery moved from `local` to
// `bot-chat`, written as the routine_team_chat_on row Settings' "Send the result to the team chat" writes when turned on
// (record_main_agent_routine_team_chat), so the Activity log reads the same two lines as a task added and sent there by hand.
/** @param {any} act */
const isTeamChatAct=act=>act.tool===agentRoutineTool&&act.old==='local'&&act.new==='bot-chat';
/** @param {any} act */
const known=act=>isMadeAct(act)||(act.tool===agentSettingTool?Boolean(agentSetting(act.setting))
 :act.tool===agentRoutineTool?typeof act.setting==='string'&&act.setting.trim()!==''&&act.setting.length<=200&&(isTeamChatAct(act)||(typeof act.new==='string'&&isRoutineSchedule(act.new)))
 :act.tool===startAfterTool?typeof act.setting==='string'&&act.setting.trim()!==''&&afterActs.has(act.old)&&/^[0-9a-f]{6,64}$/.test(String(act.new))
 :act.tool===agentWebhookTool?isWebhookName(act.setting)&&(webhookActs.has(act.old)||Boolean(webhookSend(act)))
 :act.tool===giveAppsTool&&typeof act.setting==='string'&&appKey.test(act.setting)&&givenStates.has(act.new));
// An Agent's own save (#1568, ADR 0062), kept by the plugin's post_tool_call hook on the Agent's own profile, naming no
// person (gtmworks-plugin/saves.py): a Skill it learned, improved or removed with Hermes's skill_manage, or a note it saved
// to one of its memory stores with Hermes's memory tool. The database writes the Activity log row under the Agent's name
// (record_agent_save), the Agent being the one whose profile the act names, which must be the profile it was read on.
// The kinds, the Skill name rule and the stores are the plugin's (saves.py), checked again here and in the database.
const savedOf=/** @type {Record<string,Record<string,string>>} */({
 skill_manage:{learned:'skill_learned',improved:'skill_improved',removed:'skill_removed'},
 memory:{saved:'memory_saved'},
});
const skillName=/^[a-z0-9][a-z0-9._-]{0,63}$/;
const memoryStores=new Set(['memory','user']);
/** The row's kind of an Agent's own save, or null for an act that is not one this version writes. @param {any} act */
const savedKind=act=>{
 const saved=Object.hasOwn(savedOf,act.tool)&&typeof act.new==='string'&&Object.hasOwn(savedOf[act.tool],act.new)?savedOf[act.tool][act.new]:null;
 if(!saved||typeof act.setting!=='string') return null;
 return (act.tool==='memory'?memoryStores.has(act.setting):skillName.test(act.setting))?saved:null;
};
/** @param {any} act */
const isSave=act=>Object.hasOwn(savedOf,act.tool);
const agentProfile=/^ag-([0-9a-f]{32})$/;
const page=200;
// An act the database will never take again: a person who is not an active Owner now, an Agent not of this Company, or a
// value it refuses. It does not hold the reader back. Any other failure is left for the next read, the cursor before it.

/** @param {string} hex */
const agentIdOf=hex=>`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
/** @param {unknown} code */
const never=code=>new Set(['42501','P0002','22023']).has(String(code??''));

/** The acts the plugin kept that the Company's Activity log lacks, written there once each, and the cursor of the last
 * one read. With `from` (a Conversation's session and the profile it is on), only that session's acts; without it (the
 * slow check), every one. Starts after `since` (the last cursor the slow check read). An Engine that cannot answer the
 * plugin is left to the next read.
 * @param {any} service a service-role client
 * @param {{company:string,engine?:any,profile?:string,from?:{on:any,session:string},since?:number,pending?:boolean}} asked
 * `profile` names another profile of the Company's Engine than the main Agent's for the slow check to read: an Agent's
 * own, whose record holds only that Agent's own saves (#1568).
 * Answers too the Agents it added to the Company's list (`added`), for the live read to tell the page, and the profiles
 * whose make act it left unread (`unread`), which the slow check must not add naming no one before that act names who
 * asked for them (#1353 review): none after a read of every act; after a read that stopped early, those the acts past
 * the cursor name, read without being written, only when `pending` asks (the slow check: the live read does not wait
 * for them); null when they were not asked for or could not be read, so no Agent is added naming no one.
 * @returns {Promise<{written:number,cursor:number,removed:string[],added:string[],unread:string[]|null}>} */
export async function adoptAgentActs(service,{company,engine,profile,from,since=0,pending=false}) {
 const reading=profile??companyProfile(company);
 const on=from?.on??engine?.on?.(reading)??(await companyEngine(company))?.on(reading);
 let cursor=Number.isInteger(since)&&since>=0?since:0;
 let written=0;
 /** @type {string[]} */
 const removed=[];
 /** @type {string[]} */
 const added=[];
 const scope=from?{session:from.session}:{};
 // The profiles the make acts past the cursor name, read and not written; null when they cannot be read now.
 const unreadMade=async()=>{
  /** @type {Set<string>} */
  const named=new Set();
  for(let after=cursor;;) {
   const read=await on.plugin.agentActs({after,limit:page,...scope}).catch(()=>null);
   if(read?.state!=='found') return null;
   for(const act of read.acts) if(isMadeAct(act)&&typeof act.agent_profile==='string') named.add(act.agent_profile);
   const last=Math.max(after,...read.acts.map((/** @type {any} */ act)=>Number.isInteger(act.seq)?act.seq:after));
   if(read.acts.length<page||last===after) return [...named];
   after=last;
  }
 };
 /** @param {boolean} [whole] every act there was is read */
 const done=async(whole=false)=>({written,cursor,removed,added,unread:whole?[]:on&&pending?await unreadMade():null});
 if(!on) return done();
 // The Agent an act names, added from the Engine's list of the Agents the main Agent made, naming `owner`: false when the
 // list cannot be read now or the database did not answer, so the act is left for the next read. A profile the Engine no
 // longer lists has nothing left to add.
 /** @param {any} act @param {string|null} owner @returns {Promise<boolean>} */
 const adoptNamed=async(act,owner)=>{
  const read=await on.plugin.madeAgents?.().catch(()=>null);
  if(read?.state!=='found') return false;
  const profile=read.agents.find((/** @type {any} */ one)=>one.profile===act.agent_profile);
  if(!profile) return true;
  const adopted=await service.rpc('adopt_engine_agents',{c:company,profiles:[profile],owner});
  if(adopted.error) {
   // A refusal for good does not hold the acts after it back; anything else may answer next time.
   if(!never(/** @type {any} */(adopted.error).code)) return false;
   console.error('Made Agent not added',/** @type {any} */(adopted.error).code||'');
  }
  if(Array.isArray(adopted.data)) added.push(...adopted.data.map(String));
  return true;
 };
 for(;;) {
  const read=await on.plugin.agentActs({after:cursor,limit:page,...scope});
  if(read?.state!=='found') return done();
  if(!read.acts.length) return done(true);
  const before=cursor;
  for(const act of read.acts) {
   const next=Number.isInteger(act.seq)&&act.seq>cursor?act.seq:cursor;
   if(isSave(act)) {
    const saved=savedKind(act);
    if(!saved||act.agent_profile!==on.profile||(from&&act.session!==from.session)) { cursor=next; continue; }
    const {data,error}=await service.rpc('record_agent_save',{c:company,act:act.id,profile:act.agent_profile,saved,name:act.setting,acted_at:act.at});
    if(error) {
     if(!never(/** @type {any} */(error).code)) return done();
     console.error('Agent save not logged',/** @type {any} */(error).code||'');
    } else if(data===true) written++;
    cursor=next; continue;
   }
   const removal=act.tool===agentRemovalTool&&act.setting==='removed';
   if(!removal&&!known(act)) { cursor=next; continue; }
   if(from&&typeof from.session==='string'&&act.session!==from.session) { cursor=next; continue; }
   const found=agentProfile.exec(act.agent_profile);
   // The main Agent's own webhooks, and what its own Routines start after, are managed by its tools; nothing else of it is.
   const its=(act.tool===agentWebhookTool||act.tool===startAfterTool)&&act.agent_profile===companyProfile(company);
   if(!(found||its)||!isUuid(act.person)) { cursor=next; continue; }
   const agentId=found?agentIdOf(found[1]):null;
   if(isMadeAct(act)) {
    // A read that failed for now is not an Agent that will never exist: leave this act for the next pass.
    if(!await adoptNamed(act,act.person)) return done();
    cursor=next; continue;
   }
   if(removal) {
    const gone=/** @type {string} */(agentId);
    const {data,error}=await service.rpc('record_main_agent_removal',{c:company,act:act.id,actor:act.person,agent:gone,
     agent_name:act.agent_name,acted_at:act.at});
    if(error) {
     if(!never(/** @type {any} */(error).code)) return done();
     console.error('Main Agent removal not recorded',/** @type {any} */(error).code||'');
    } else if(data===true) { written++; removed.push(gone); }
    cursor=next; continue;
   }
   const instructions=act.setting==='instructions';
   const sent=webhookSend(act);
   const record=()=>sent
    ?service.rpc('record_main_agent_webhook_sent',{c:company,act:act.id,actor:act.person,agent:agentId,webhook:act.setting,did:act.old,
     project:sent[1],variable:sent[2],environments:sent[3].split(','),acted_at:act.at})
    :act.tool===startAfterTool
    ?service.rpc('record_main_agent_routine_after',{c:company,act:act.id,actor:act.person,agent:agentId,routine:act.setting.slice(0,200),
     routine_id:act.new,did:act.old,acted_at:act.at})
    :act.tool===agentWebhookTool
    ?service.rpc('record_main_agent_webhook',{c:company,act:act.id,actor:act.person,agent:agentId,webhook:act.setting,did:act.old,
     detail:act.new??'',acted_at:act.at})
    :isTeamChatAct(act)
    ?service.rpc('record_main_agent_routine_team_chat',{c:company,act:act.id,actor:act.person,agent:agentId,routine:act.setting,
     acted_at:act.at})
    :act.tool===agentRoutineTool
    ?service.rpc('record_main_agent_routine',{c:company,act:act.id,actor:act.person,agent:agentId,routine:act.setting,
     schedule:act.new,acted_at:act.at})
    :act.tool===giveAppsTool
    ?service.rpc('record_main_agent_app',{c:company,act:act.id,actor:act.person,agent:agentId,app_key:act.setting,
     waiting:act.new==='sign_in',acted_at:act.at??null,made:act.old==='made'})
    :service.rpc('record_main_agent_setting',{
     c:company,act:act.id,actor:act.person,agent:agentId,setting:act.setting,
     old_value:instructions?null:act.old,new_value:instructions?null:act.new,
     field:instructions?'instructions':null,acted_at:act.at});
   let {data,error}=await record();
   // An Agent made and changed before the slow pass read the profiles has no row here yet (#1134 review): the act names
   // it, so add it now and write the row. Only then is an unknown Agent one the database will never take.
   if(error&&String(/** @type {any} */(error).code)==='P0002') {
    // As the slow check adopts an Agent the main Agent made, naming no one: the act's person only changed a setting. An
    // Agent made after the make tool kept its own act was added by that act, naming the person who asked (#1353).
    // A read that failed for now is not an Agent that will never exist: leave this act for the next pass.
    if(!await adoptNamed(act,null)) return done();
    ({data,error}=await record());
   }
   if(error) {
    // A value the database refuses for good is skipped; anything else may answer next time, so the reader stops here.
    if(!never(/** @type {any} */(error).code)) return done();
    console.error('Main Agent act not logged',/** @type {any} */(error).code||'');
   } else if(data===true) written++;
   cursor=next;
  }
  if(read.acts.length<page) return done(true);
  if(cursor===before) return done();
 }
}
