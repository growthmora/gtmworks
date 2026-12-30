import { randomUUID } from 'node:crypto';
import { companyEngine, seenAgents } from './engine/handle.mjs';
import { agentTarget } from './agent-gate.mjs';
import { logSettingChange, settingMark } from './agent-setting-log.mjs';
import { withCompanySettings } from './engine-settings.mjs';
import { serviceDb } from './company-engine.mjs';
import { isUuid } from './uuid.mjs';
import { compareNames } from './arabic-search.mjs';

// The Kanban board's orchestration settings for an Administrator (spec #2118, #2163; ADR 0050 item 6): the Agent the
// Engine's decomposer routes through, the Agent a Task with none is given, whether new triage Tasks are broken up and
// whether a finished Task's children are promoted, and the descriptions the orchestrator reads for the Company's Agents.
// The settings, the roster and the descriptions are the Engine's, on its Kanban plugin's routes (lib/engine/orchestration.mjs);
// gtmworks keeps none of them. What gtmworks keeps is who changed one, in the Activity log, and a profile name never
// leaves this module: a screen, an answer and a log line name an Agent.
//
// Every read and every write asks the database whether the person is an Administrator (public.is_company_owner) after the
// route's own Role check, so a caller that reaches this module by another way is still refused. The row of a settings change
// is the server's own write (public.log_board_orchestration, #3365): the function cannot see whether the Engine's settings
// changed, so only the route that has just answered the Engine writes it, with the server's client and the person its Role
// check named, and no signed-in session can put a change in the log at all. A description is written on the Engine's Kanban
// profile route and logged as that Agent's About (lib/agent-setting-log.mjs), so the Agent's page and the roster show one
// description; an Agent with no own profile is not offered one, as it shares another's.

/** The choice that stands for a profile that is no Company Agent's (the Engine's root profile), shown but never written. */
const engineOwn='engine';
// The Engine names a profile with letters, digits, `_` and `-` (lib/engine/orchestration.mjs); an Agent id is a uuid.
const changeNames={orchestrator:'orchestrator_profile',defaultAssignee:'default_assignee',autoDecompose:'auto_decompose',autoPromoteChildren:'auto_promote_children'};
const descriptionLimit=2000;

/** The Administrator check, now: true, false, or null when the database could not answer. @param {any} db @param {string} company */
async function ownerOf(db,company) {
 const {data,error}=await Promise.resolve().then(()=>db.rpc('is_company_owner',{c:company})).catch(failure=>({data:null,error:failure}));
 return error?null:data===true;
}

/**
 * The board's orchestration settings and the Company's Agents as the orchestrator reads them, or why they could not be
 * read. Every Agent id, name and description is the Company's own; no profile name is in the answer.
 * @param {any} db the signed-in person's own session @param {{company:string}} request
 * @returns {Promise<{state:'found',settings:{orchestrator:string,defaultAssignee:string,autoDecompose:boolean,autoPromoteChildren:boolean,orchestratorUses:string|null,defaultAssigneeUses:string|null},agents:{id:string,name:string,main:boolean,description:string,descriptionAuto:boolean}[]}|{state:'invalid'|'notAllowed'|'noEngine'|'unreachable'|'refused'|'failed'}>}
 */
export async function readCompanyOrchestration(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const allowed=await ownerOf(db,company);
 if(allowed===null) return {state:'failed'};
 if(!allowed) return {state:'notAllowed'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 const [read,roster]=await Promise.all([engine.board.orchestration.read(),engine.board.orchestration.roster()]);
 if(read.state!=='found') return {state:read.state};
 if(roster.state!=='found') return {state:roster.state};
 const profiles=new Map(roster.profiles.map(profile=>[profile.name,profile]));
 const byProfile=new Map();
 for(const row of seen) if(typeof row.agent==='string'&&typeof row.profile==='string'&&row.own===true&&profiles.has(row.profile)&&!byProfile.has(row.profile)) byProfile.set(row.profile,row);
 const choice=profile=>!profile?'':byProfile.get(profile)?.agent??engineOwn;
 const agents=[...byProfile.values()].map(row=>{ const profile=profiles.get(/** @type {string} */(row.profile));
  return {id:/** @type {string} */(row.agent),name:String(row.name??''),main:row.main===true,description:profile?.description??'',descriptionAuto:profile?.descriptionAuto!==false};
 }).sort((a,b)=>Number(b.main)-Number(a.main)||compareNames(a.name,b.name));
 return {state:'found',settings:{orchestrator:choice(read.settings.orchestrator),defaultAssignee:choice(read.settings.defaultAssignee),
  autoDecompose:read.settings.autoDecompose,autoPromoteChildren:read.settings.autoPromoteChildren,
  orchestratorUses:byProfile.get(read.settings.resolvedOrchestrator)?.agent??null,defaultAssigneeUses:byProfile.get(read.settings.resolvedDefaultAssignee)?.agent??null},agents};
}

/**
 * One settings change: `{orchestrator|defaultAssignee: an Agent's id or ''}` or `{autoDecompose|autoPromoteChildren: boolean}`.
 * The choice is turned into the Engine's profile here, and the Engine's answer is what the screen re-reads. A change the
 * Engine took but the log could not keep answers `logged:false`, which the screen says besides the change.
 * @param {any} db the signed-in person's own session @param {{company:string,person:string,change:unknown}} request
 * @param {{store?:any}} [server] the server's own client, which writes the Activity row (#3365)
 * @returns {Promise<{state:'changed',logged:boolean}|{state:'invalid'|'notAllowed'|'noEngine'|'unreachable'|'refused'|'failed'}>}
 */
export async function changeCompanyOrchestration(db,{company,person,change},{store=serviceDb()}={}) {
 if(!isUuid(company)||!isUuid(person)||!change||typeof change!=='object'||Array.isArray(change)) return {state:'invalid'};
 const keys=Object.keys(change);
 if(keys.length!==1) return {state:'invalid'};
 const key=/** @type {keyof typeof changeNames} */(keys[0]);
 if(!Object.hasOwn(changeNames,key)) return {state:'invalid'};
 const value=/** @type {Record<string,unknown>} */(change)[key];
 const setting=changeNames[key];
 if(setting==='auto_decompose'||setting==='auto_promote_children') { if(typeof value!=='boolean') return {state:'invalid'}; }
 else if(typeof value!=='string'||value!==''&&!isUuid(value)) return {state:'invalid'};
 const allowed=await ownerOf(db,company);
 if(allowed===null) return {state:'failed'};
 if(!allowed) return {state:'notAllowed'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 /** @type {Record<string,string|boolean>} */
 const engineChange={};
 /** @type {{agent:string,name:string}|null} */
 let named=null;
 if(setting==='auto_decompose'||setting==='auto_promote_children') engineChange[setting]=value;
 else if(value==='') engineChange[setting]='';
 else {
  const found=seen.find(row=>row.agent===value);
  if(!found||found.own!==true||typeof found.profile!=='string') return {state:'invalid'};
  engineChange[setting]=found.profile;
  named={agent:found.agent,name:String(found.name??'')};
 }
 const saved=await engine.board.orchestration.write(engineChange);
 if(saved.state!=='saved') return {state:saved.state};
 const logged=await logOrchestration(store,{company,person,setting,agent:named?.agent??null,value:named?'agent':setting==='auto_decompose'||setting==='auto_promote_children'?value?'on':'off':'none'});
 return {state:'changed',logged};
}

/** The one Activity log row of a settings change, tried again a moment later with the same change id; whether it is in the log now. */
async function logOrchestration(store,{company,person,setting,agent,value}) {
 if(!store) { console.error('Orchestration change not logged: no server database',company,setting); return false; }
 const change=randomUUID();
 const call=()=>Promise.resolve().then(()=>store.rpc('log_board_orchestration',{c:company,person,act:'orchestration_changed',agent,setting,value,change})).catch(()=>({error:{message:'unreachable'}}));
 /** @type {{error?:{message?:string}|null}} */
 let answer=await call();
 for(let attempt=1;answer.error&&attempt<3;attempt++) { await new Promise(done=>setTimeout(done,attempt*250)); answer=await call(); }
 if(answer.error) { console.error('Orchestration change not logged:',company,setting,answer.error.message||'unknown error'); return false; }
 return true;
}

/**
 * An Agent's description written by hand, as the orchestrator reads it: the Engine's own `PATCH /profiles/{name}`, which
 * keeps it with `description_auto` false. It is the Agent's About in the profile (the Agent's page writes the same field
 * on the Engine's own description route), so the roster and the page show one description, and the log keeps one About row
 * under the Administrator's name. The write and its row take the Company's settings queue, as the Agent page does, so two
 * saves of one Agent's About never interleave their rows. A write the Engine took whose row the database could not keep
 * answers `logged:false` with the description the Engine holds, so the screen shows it and says the log missed it.
 * @param {any} db @param {{company:string,agent:string,description:string}} request
 * @returns {Promise<{state:'written',description:string,logged:boolean}|{state:'invalid'|'notOwn'|'notAllowed'|'noEngine'|'unreachable'|'refused'|'failed'}>}
 */
export async function changeOrchestrationDescription(db,{company,agent,description}) {
 if(!isUuid(company)||!isUuid(agent)||typeof description!=='string'||description.length>descriptionLimit) return {state:'invalid'};
 return withCompanySettings(company,async()=>{
  const allowed=await ownerOf(db,company);
  if(allowed===null) return {state:'failed'};
  if(!allowed) return {state:'notAllowed'};
  const target=await agentTarget(db,company,agent);
  if(target.state==='noEngine') return {state:'noEngine'};
  if(target.state!=='found'||!target.own||typeof target.profile!=='string') return {state:'notOwn'};
  const engine=await companyEngine(company,{reader:db});
  if(!engine) return {state:'noEngine'};
  const written=await engine.board.orchestration.describe({name:target.profile,description});
  if(written.state!=='written') return {state:written.state==='invalid'?'invalid':written.state==='refused'?'refused':written.state==='unreachable'?'unreachable':'failed'};
  const logged=await logSettingChange(db,{company,agent,field:'about',new:settingMark(written.description),changed:true});
  return {state:'written',description:written.description,logged};
 });
}

/**
 * The Engine's own describer for one of the Company's Agents, and the row of the description it wrote (the About row of
 * the Agent's page, once the Engine holds it). A description the Engine could not make answers its own reason. The
 * describer is a model call and is made outside the Company's settings queue; only the About row it then writes takes the
 * queue, so a long description never holds up another Agent's setting save.
 * @param {any} db @param {{company:string,agent:string,overwrite:boolean}} request
 * @returns {Promise<{state:'described',description:string,logged:boolean}|{state:'notDescribed',reason:string}|{state:'invalid'|'notOwn'|'notAllowed'|'noEngine'|'unreachable'|'refused'|'failed'}>}
 */
export async function describeOrchestrationAgent(db,{company,agent,overwrite}) {
 if(!isUuid(company)||!isUuid(agent)||typeof overwrite!=='boolean') return {state:'invalid'};
 const allowed=await ownerOf(db,company);
 if(allowed===null) return {state:'failed'};
 if(!allowed) return {state:'notAllowed'};
 const target=await agentTarget(db,company,agent);
 if(target.state==='noEngine') return {state:'noEngine'};
 if(target.state!=='found'||!target.own||typeof target.profile!=='string') return {state:'notOwn'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const described=await engine.board.orchestration.describeAuto({name:target.profile,overwrite});
 if(described.state==='notDescribed') return {state:'notDescribed',reason:described.reason.slice(0,300)};
 if(described.state!=='described') return {state:described.state==='missing'?'failed':described.state};
 const logged=await withCompanySettings(company,()=>logSettingChange(db,{company,agent,field:'about',new:settingMark(described.description),changed:true}));
 return {state:'described',description:described.description,logged};
}
