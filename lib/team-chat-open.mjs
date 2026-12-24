import { logActionFailure } from './diagnostics.mjs';
import { sharedSkillNames, sharedSpace } from './shared-skills.mjs';

// The one way an Agent's team chat comes to be (#1027, ADR 0037): the Bot Chat of the Agent's profile, marked with its
// name, found or made through the Engine handle (lib/engine/bot-chat.mjs). When this made the Company's
// first, the Company's locked shared Skills (lib/shared-skills.mjs) are locked on the Company's shared space itself, as
// each Agent's profile already holds them. A lock that cannot be placed leaves the chat open and is reported; a space
// made since #1057 is locked when it is made. The app's team chat (lib/team-chat.ts) and the first start after #1030
// (lib/good-morning-switch.mjs) both open it here.

/** @param {{skills:{lockSpace:(asked:{space:string,skill:string})=>Promise<{state:string}>}}} engine @param {{company:string}} target */
async function lockSharedSkills(engine,{company}) {
 const space=sharedSpace(company);
 for(const skill of sharedSkillNames) {
  const locked=await engine.skills.lockSpace({space,skill}).catch(()=>null);
  // A space or a Skill the Engine does not have yet is made and locked with the space; only a real failure is reported.
  if(locked?.state!=='locked'&&locked?.state!=='missing') logActionFailure('team-chat',new Error(`${skill} not locked on ${space}: ${locked?.state??'unreachable'}`));
 }
}

/** @template {{botChat:{open:(bot:{name:string,limit?:number})=>Promise<any>},skills:any}} E
 * @param {E} engine the Agent's profile handle @param {{company:string,name:string,limit?:number}} agent `limit`: the newest messages to find with it
 * @returns {Promise<Awaited<ReturnType<E['botChat']['open']>>>} */
export async function openAgentTeamChat(engine,{company,name,limit}) {
 const opened=await engine.botChat.open({name,limit});
 if(opened.state==='found'&&opened.created) await lockSharedSkills(engine,{company});
 return opened;
}
