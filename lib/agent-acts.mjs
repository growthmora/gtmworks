import { agentSetting } from './agent-settings.mjs';
import { appKey } from './app-catalogue.mjs';
import { companyProfile } from './agent-toolsets.mjs';
import { companyEngine } from './engine/handle.mjs';
import { isUuid } from './uuid.mjs';

// What the main Agent's team tools carried out, kept by gtmworks's plugin inside the Engine (#1134, #1135, spec #1124), written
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
const made=act=>act.tool===madeAgentTool&&act.setting==='made';
/** @param {any} act */
const known=act=>made(act)||(act.tool===agentSettingTool?Boolean(agentSetting(act.setting))
 :act.tool===giveAppsTool&&typeof act.setting==='string'&&appKey.test(act.setting)&&givenStates.has(act.new));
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
 * @param {{company:string,engine?:any,from?:{on:any,session:string},since?:number}} asked
 * Answers too the Agents it added to the Company's list (`added`), for the live read to tell the page.
 * @returns {Promise<{written:number,cursor:number,removed:string[],added:string[]}>} */
export async function adoptAgentActs(service,{company,engine,from,since=0}) {
 const on=from?.on??engine?.on?.(companyProfile(company))??(await companyEngine(company))?.on(companyProfile(company));
 let cursor=Number.isInteger(since)&&since>=0?since:0;
 let written=0;
 /** @type {string[]} */
 const removed=[];
 /** @type {string[]} */
 const added=[];
 const done=()=>({written,cursor,removed,added});
 if(!on) return done();
 // The Engine's list of the Agents the main Agent made, read when an act needs it; none when it cannot be read now.
 const madeList=async()=>{
  const read=await on.plugin.madeAgents?.().catch(()=>null);
  return read?.state==='found'?read.agents:null;
 };
 for(;;) {
  const read=await on.plugin.agentActs({after:cursor,limit:page,...(from?{session:from.session}:{})});
  if(read?.state!=='found'||!read.acts.length) return done();
  const before=cursor;
  for(const act of read.acts) {
   const next=Number.isInteger(act.seq)&&act.seq>cursor?act.seq:cursor;
   const removal=act.tool===agentRemovalTool&&act.setting==='removed';
   if(!removal&&!known(act)) { cursor=next; continue; }
   if(from&&typeof from.session==='string'&&act.session!==from.session) { cursor=next; continue; }
   const found=agentProfile.exec(act.agent_profile);
   if(!found||!isUuid(act.person)) { cursor=next; continue; }
   if(made(act)) {
    const agents=await madeList();
    // A read that failed for now is not an Agent that will never exist: leave this act for the next pass.
    if(!agents) return done();
    const profile=agents.find((/** @type {any} */ one)=>one.profile===act.agent_profile);
    // A profile the Engine no longer lists (removed since) has nothing left to add.
    if(profile) {
     const adopted=await service.rpc('adopt_engine_agents',{c:company,profiles:[profile],owner:act.person});
     if(adopted.error) return done();
     if(Array.isArray(adopted.data)) added.push(...adopted.data.map(String));
    }
    cursor=next; continue;
   }
   if(removal) {
    const gone=agentIdOf(found[1]);
    const {data,error}=await service.rpc('record_main_agent_removal',{c:company,act:act.id,actor:act.person,agent:gone,
     agent_name:act.agent_name,acted_at:act.at});
    if(error) {
     if(!never(/** @type {any} */(error).code)) return done();
     console.error('Main Agent removal not recorded',/** @type {any} */(error).code||'');
    } else if(data===true) { written++; removed.push(gone); }
    cursor=next; continue;
   }
   const instructions=act.setting==='instructions';
   const record=()=>act.tool===giveAppsTool
    ?service.rpc('record_main_agent_app',{c:company,act:act.id,actor:act.person,agent:agentIdOf(found[1]),app_key:act.setting,
     waiting:act.new==='sign_in',acted_at:act.at})
    :service.rpc('record_main_agent_setting',{
     c:company,act:act.id,actor:act.person,agent:agentIdOf(found[1]),setting:act.setting,
     old_value:instructions?null:act.old,new_value:instructions?null:act.new,
     field:instructions?'instructions':null,acted_at:act.at});
   let {data,error}=await record();
   // An Agent made and changed before the slow pass read the profiles has no row here yet (#1134 review): the act names
   // it, so add it now, with the Administrator whose ask it was, and write the row. Only then is an unknown Agent one the
   // database will never take.
   if(error&&String(/** @type {any} */(error).code)==='P0002') {
    const agents=await madeList();
    // A read that failed for now is not an Agent that will never exist: leave this act for the next pass.
    if(!agents) return done();
    const profile=agents.find((/** @type {any} */ one)=>one.profile===act.agent_profile);
    if(profile) {
     // As the slow check adopts an Agent the main Agent made, naming no one: the act's person only changed a setting.
     // An Agent made after the make tool kept its own act is added by that act, naming the person who asked (#1353).
     const adopted=await service.rpc('adopt_engine_agents',{c:company,profiles:[profile],owner:null});
     if(adopted.error) return done();
     if(Array.isArray(adopted.data)) added.push(...adopted.data.map(String));
     ({data,error}=await record());
    }
   }
   if(error) {
    // A value the database refuses for good is skipped; anything else may answer next time, so the reader stops here.
    if(!never(/** @type {any} */(error).code)) return done();
    console.error('Main Agent act not logged',/** @type {any} */(error).code||'');
   } else if(data===true) written++;
   cursor=next;
  }
  if(read.acts.length<page||cursor===before) return done();
 }
}
