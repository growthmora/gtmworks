import { logSettingChange, settingMark } from './agent-setting-log.mjs';
import { withCompanySettings } from './engine-settings.mjs';
import { agentGate, agentTarget } from './agent-gate.mjs';
import { companyEngine } from './engine/handle.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's page in Settings (#161): its About is the description of its own profile in the bundled Engine, read from
// the profile list the driver already reads (lib/engine/agents.mjs readAgent) and written on the Engine's description route.
// `db` is the signed-in person's own session: the database says which profile is the Agent's and whether it is its own
// (company_app_agents `own`; an Agent still on the Company's shared profile would change the main Agent too, so it is
// refused), check_agent_setting checks an active Owner or Manager who sees the Agent before the Engine is written, and
// logSettingChange writes one row of the Company log once the Engine holds the change. The profile never leaves this
// module. The Engine's name for the Agent, its About and its title are read too. Name is written through gtmworks's plugin
// (lib/agent-name.mjs, #1569); Role stays a read-only row: the pinned Engine has no route that writes bot_title.

// What the Agent's page shows of the Engine's own fields, or null when the Agent is not one the person sees. When the
// Engine cannot be read the state says why and the fields are empty, so the page still draws.
/** @param {any} db @param {{company:string,agent:string}} request */
export async function readAgentAbout(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return null;
 const target=await agentTarget(db,company,agent);
 if(target.state!=='found'||!target.engine) return null;
 const read=await target.engine.agents.read(/** @type {string} */(target.profile));
 if(read.state!=='found'||!read.agent) return {state:read.state,own:target.own,displayName:null,description:'',descriptionAuto:true,botTitle:null};
 return {state:'found',own:target.own,displayName:read.agent.displayName??null,description:read.agent.description??'',descriptionAuto:read.agent.descriptionAuto!==false,botTitle:read.agent.botTitle??null};
}

// Every Agent's About as the Engine holds it, by Agent, for the screen that shows them (#2104): one
// Engine call for the whole list, and only the Agents row-level security shows this reader. A list or an Engine that
// cannot be read answers unread with no About, so a stale copy is never shown.
/** @param {any} db @param {{company:string}} request
 * @returns {Promise<{state:'found',abouts:Record<string,string>}|{state:'unread',abouts:Record<string,string>}>} */
export async function readAgentAbouts(db,{company}) {
 if(!isUuid(company)) return {state:'unread',abouts:{}};
 const [{data,error},engine]=await Promise.all([db.from('hermes_agents').select('id,profile').eq('company_id',company),companyEngine(company)]);
 if(error||!data||!engine) return {state:'unread',abouts:{}};
 const profiles=data.flatMap(row=>typeof row.profile==='string'?[row.profile]:[]);
 const listed=await engine.agents.abouts(profiles).catch(()=>({state:'unreachable'}));
 if(listed.state!=='found') return {state:'unread',abouts:{}};
 const abouts=Object.fromEntries(data.flatMap(row=>typeof row.id==='string'&&typeof row.profile==='string'?[[row.id,listed.descriptions[row.profile]??'']]:[]));
 return {state:'found',abouts};
}

// One field of an Agent's settings changed from its page, saved at once and logged: About is the profile's description.
// States: written (with what the Engine kept), invalid, notOwn (an Agent sharing the Company's profile, or one not
// seen), notAllowed (below Manager), noEngine, or the Engine's refused / unreachable / failed. Later fields join here
// with their own server checks. Like every settings write of the Company it runs after the one before it has ended
// (#436): an overlapping save can otherwise read a value someone else is still changing, and its row would name the
// wrong value before (#1545).
/** @param {any} db @param {{company:string,agent:unknown,description:unknown,was?:string}} request
 * @returns {Promise<{state:'written'|'changed',description:string}|{state:'invalid'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed',description:null}>} */
export const changeAgentAbout=(db,request)=>withCompanySettings(request?.company,()=>changeAbout(db,request));
/** @param {any} db @param {{company:string,agent:unknown,description:unknown,was?:string}} request */
async function changeAbout(db,{company,agent,description,was}) {
 if(!isUuid(company)||!isUuid(agent)||typeof description!=='string') return {state:'invalid',description:null};
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return {state:gate.state,description:null};
 const target=gate.target;
 const had=await target.engine.agents.readDescription(target.profile);
 // Changed by someone else since the page opened on `was` (#4292): answered with what it is now, and not written over.
 if(was!==undefined&&had.state==='found'&&(had.description??'')!==was&&had.description!==description) return {state:'changed',description:had.description??''};
 const written=await target.engine.agents.writeAbout({name:target.profile,description});
 if(written.state!=='written') return {state:written.state,description:null};
 // The row keeps the field and a digest of the words the Engine kept, never the words: a save tried again after a lost
 // row completes it, and one that changed nothing writes none (#1545). The words before the write say whether this save
 // changed them; a read that failed says nothing, and the save counts as a change then — a row too many is better than a
 // change with none.
 const changed=had.state==='found'?had.description!==written.description:true;
 const logged=await logSettingChange(db,{company,agent,field:'about',new:settingMark(written.description),changed});
 if(!logged) return {state:'failed',description:null};
 return {state:'written',description:written.description};
}
