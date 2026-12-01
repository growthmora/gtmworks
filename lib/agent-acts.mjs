import { agentSetting } from './agent-settings.mjs';
import { companyProfile } from './agent-toolsets.mjs';
import { companyEngine } from './engine/handle.mjs';

// What the main Agent's team tools carried out, kept by gtmworks's plugin inside the Engine (#1134, spec #1124), written
// into the Activity log with the Administrator's name. The plugin records each act on the main Agent's profile
// (gtmworks-plugin/acts.py); gtmworks reads them through the Engine handle and asks the database to write the one row:
//  - a Conversation's live read asks at once for the acts of its own session, naming the person the session was marked
//    for (app/api/conversation-live), so the Activity log is written before the reply ends;
//  - the slow check for drift (keepMadeAgents, every five minutes, never on a page read) reads every act, as it reads the
//    Agents the main Agent made.
// The database refuses an act whose actor is not an active Owner now, or whose Agent is not the Company's, and writes an
// act once however often it is read: the plugin's id for it is the row's own.

// The plugin's settings tool (gtmworks-plugin/__init__.py SETTING_TOOL), as its acts name it.
export const agentSettingTool='gtmworks_change_agent_setting';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const agentProfile=/^ag-([0-9a-f]{32})$/;

/** @param {string} hex */
const agentIdOf=hex=>`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;

/** The acts the plugin kept that the Company's Activity log lacks, written there once each. With `from` (a
 * Conversation's session and the profile it is on), only that session's acts; without it (the slow check), every one.
 * Answers how many rows were written. An Engine that cannot answer the plugin is left to the next read.
 * @param {any} service a service-role client
 * @param {{company:string,engine?:any,from?:{on:any,session:string}}} asked
 * @returns {Promise<number>} */
export async function adoptAgentActs(service,{company,engine,from}) {
 const on=from?.on??engine?.on?.(companyProfile(company))??(await companyEngine(company))?.on(companyProfile(company));
 if(!on) return 0;
 const read=await on.plugin.agentActs(from?{session:from.session}:{});
 if(read?.state!=='found') return 0;
 let written=0;
 for(const act of read.acts) {
  if(act.tool!==agentSettingTool||!agentSetting(act.setting)) continue;
  if(from&&act.session!==from.session) continue;
  const profile=agentProfile.exec(act.agent_profile);
  if(!profile||!uuid.test(act.person)) continue;
  const instructions=act.setting==='instructions';
  const {data,error}=await service.rpc('record_main_agent_setting',{
   c:company,act:act.id,actor:act.person,agent:agentIdOf(profile[1]),setting:act.setting,
   old_value:instructions?null:act.old,new_value:instructions?null:act.new,
   field:instructions?'instructions':null});
  if(error) { console.error('Main Agent act not logged',/** @type {any} */(error).code||''); continue; }
  if(data===true) written++;
 }
 return written;
}
