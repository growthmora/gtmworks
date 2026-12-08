import { agentGate } from './agent-gate.mjs';
import { secretLike } from './secret-text.mjs';
import { isUuid } from './uuid.mjs';
import { oneAtATime } from './one-at-a-time.mjs';
import { serviceDb } from './company-engine.mjs';

// An Agent renamed from its page in Settings (#1569). The name to show is Hermes's: its profile's display_name, written by
// gtmworks's plugin with Hermes's own set_profile_display_name (lib/engine/plugin.mjs renameAgentProfile), the profile id
// that gtmworks maps the Agent by never changed. gtmworks keeps the same name in hermes_agents.name, which the `@` handle,
// the sidebar and the Activity log read, so the database changes it in the same request (rename_agent), with one row of
// the Company log naming the person, the old name and the new one. Past messages and old log rows are not rewritten.
//
// `db` is the signed-in person's own session. Every check is made before the Engine is written: the name as the plugin's
// make tool checks it (trimmed, 1 to 64 characters, nothing like a secret), a Manager and up who sees the Agent on its own
// profile (check_agent_setting, as About), and no other Agent of the Company with that name (check_agent_name). A database that fails after the Engine was written gets
// the Engine's old name back, so the two never part; when that give-back is not answered, the save says so (unsettled), and
// the next save of a name writes both again.

const nameLimit=64;

/** The name as it is kept, or why it is refused.
 * @param {unknown} name @returns {{state:'ok',name:string}|{state:'empty'|'tooLong'|'secret'}} */
export function cleanAgentName(name) {
 const kept=typeof name==='string'?name.trim():'';
 if(!kept) return {state:'empty'};
 if(kept.length>nameLimit) return {state:'tooLong'};
 if(secretLike(kept)) return {state:'secret'};
 return {state:'ok',name:kept};
}

// One rename of a Company at a time, from its checks to the database's answer and any name given back: the Engine write
// and the database's are two calls, so two Managers renaming at once could otherwise leave the Engine with one name and
// the database with the other (#2024 review). Names are the Company's to keep apart, so the key is the Company.
const renames=oneAtATime();

// `person` is the signed-in person's id: the database's rename is the server's alone (rename_agent, service_role), so a
// person cannot rename the Agent in gtmworks without its Engine; it checks that person again and names them in the log.
/** @param {any} db @param {{company:string,agent:unknown,name:unknown,person:unknown}} request @param {{store?:any}} [server]
 * @returns {Promise<{state:'written',name:string}|{state:'invalid'|'empty'|'tooLong'|'secret'|'taken'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'unsettled'|'failed',name:null}>} */
export async function changeAgentName(db,{company,agent,name,person},{store=serviceDb()}={}) {
 if(!isUuid(company)||!isUuid(agent)||!isUuid(person)||typeof name!=='string') return {state:'invalid',name:null};
 const clean=cleanAgentName(name);
 if(clean.state!=='ok') return {state:clean.state,name:null};
 if(!store) return {state:'failed',name:null};
 return renames(company,()=>renameInTurn(db,store,{company,agent,person,name:clean.name}));
}

/** @param {any} db @param {any} store @param {{company:string,agent:string,person:string,name:string}} request */
async function renameInTurn(db,store,{company,agent,person,name}) {
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return {state:gate.state,name:null};
 const checked=await db.rpc('check_agent_name',{c:company,agent,new_name:name});
 if(checked.error) return {state:refusal(checked.error.message),name:null};
 const target=gate.target;
 const write=(/** @type {string} */ shown)=>target.engine.plugin.renameAgent({profile:target.profile,name:shown}).catch(()=>({state:'unreachable'}));
 let renamed=await write(name);
 // An Engine that gave no answer may have written the name all the same; the route is the same write sent again, so its
 // second answer says where the Engine stands. Still no answer: the Engine is given its old name back, and if that is
 // not answered either, the save says the two may differ (unsettled) rather than that nothing changed.
 const lost=renamed.state==='unreachable';
 if(lost) renamed=await write(name);
 if(renamed.state!=='renamed') {
  if(!lost) return {state:renamed.state==='missing'?'failed':renamed.state,name:null};
  return {state:await giveBack(write,target.name)?'unreachable':'unsettled',name:null};
 }
 const kept=await store.rpc('rename_agent',{c:company,agent,new_name:name,actor:person});
 // Only the database's own refusal says the rename rolled back. Any other failure (an answer lost, a server error) may
 // follow a commit, so the name it keeps is read back: the new one is the rename done, the old one a rename not made,
 // and no answer leaves the Engine as it is and the save unsettled (#2024 review).
 const settled=kept.error&&!refused(kept.error.message)||!kept.error&&typeof kept.data!=='string'?await storedName(store,company,agent):null;
 if(settled===name) return {state:'written',name};
 if(settled===undefined) return {state:'unsettled',name:null};
 if(kept.error||typeof kept.data!=='string') {
  // The Engine holds a name the database refused: it gets back the name it showed, or, when that is not known (none, or
  // an answer lost), the one gtmworks keeps. A give-back that fails is said, so the refusal never hides that they differ.
  const back=(!lost&&renamed.old)||target.name;
  if(back&&back!==name&&!await giveBack(write,back)) return {state:'unsettled',name:null};
  return {state:kept.error?refusal(kept.error.message):'failed',name:null};
 }
 return {state:'written',name:kept.data};
}

/** The Engine's old name written back, tried twice; whether it holds it. @param {(name:string)=>Promise<any>} write @param {string|null} back */
async function giveBack(write,back) {
 if(!back) return false;
 for(let tries=0;tries<2;tries++) if((await write(back)).state==='renamed') return true;
 return false;
}

/** The name the database keeps for the Agent, or undefined when it does not answer. @param {any} store @param {string} company @param {string} agent */
async function storedName(store,company,agent) {
 try {
  const {data,error}=await store.from('hermes_agents').select('name').eq('id',agent).eq('company_id',company).maybeSingle();
  return error||typeof data?.name!=='string'?undefined:data.name;
 } catch { return undefined; }
}

/** @param {string} message */
const refused=message=>['agentSettingNotAllowed','agentNameTaken','agentNameInvalid'].includes(message);
/** @param {string} message */
const refusal=message=>message==='agentSettingNotAllowed'?'notAllowed':message==='agentNameTaken'?'taken':message==='agentNameInvalid'?'invalid':'failed';
