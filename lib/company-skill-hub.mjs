import { companyEngine, hubIdentifier, hubSkillName, seenAgents } from './engine/handle.mjs';
import { isSharedSkillName, sharedSpace } from './shared-skills.mjs';
import { isUuid } from './uuid.mjs';
import { openConversationsRefreshed } from './prompt-refresh.mjs';

// The Skills screen's hub (#1259, vault decisions 0099 and 0101, docs/engine-probes/skills-hub.md): an Administrator
// searches the Engine's skills hub, reads a Skill and the Engine's own scan of it before any install, installs it for one
// Agent or for the Company, takes its update, and removes it. Everything is the Engine's: a Skill installed for one Agent
// is in that Agent's own profile, and one installed for the Company is in the Company's shared space, which every Agent
// reads as it reads a shared Skill, an Agent made afterwards included (ADR 0040). gtmworks keeps no list of them (ADR
// 0033): which hub Skills each place holds is read from the Engine every time. Each install, update and removal the
// Engine confirms is one row of the Company's Activity log (log_skill_hub), with who did it and which Skill.
//
// `db` is the signed-in person's own session: the database says whether they are an Administrator (is_company_owner),
// asked before the Engine is, and which Agents the Company has, each with its profile. The profile never leaves this
// module. A Skill is installed for one Agent only when that Agent's profile is its own: one still sharing a profile with
// another Agent would give the Skill to both, so it is not offered.
// The place a Skill is installed for the whole Company.
const forCompany='company';

/** @param {any} db @param {string} company */
async function administrator(db,company) {
 if(!isUuid(company)) return {state:'invalid'};
 const {data,error}=await db.rpc('is_company_owner',{c:company});
 if(error) return {state:'failed'};
 if(data!==true) return {state:'notAllowed'};
 const engine=await companyEngine(company,{reader:db});
 return engine?{state:'allowed',engine}:{state:'noEngine'};
}

// Where a hub Skill may go: the Company's shared space, and each Agent the Administrator sees whose profile is its own and
// no other Agent's. Null when the database does not answer.
/** @param {any} db @param {string} company */
async function places(db,company) {
 const agents=await seenAgents(db,company);
 if(!agents) return null;
 const sharing=new Map();
 for(const row of agents) sharing.set(row.profile,(sharing.get(row.profile)||0)+1);
 return [{id:forCompany,name:null,profile:sharedSpace(company)},
  ...agents.filter(row=>row.own===true&&typeof row.profile==='string'&&sharing.get(row.profile)===1).map(row=>({id:row.agent,name:row.name,profile:row.profile}))];
}

/** The hub searched for words. @param {any} db @param {{company:string,query:unknown}} request */
export async function searchCompanySkillHub(db,{company,query}) {
 if(typeof query!=='string'||!query.trim()||query.length>100) return {state:'invalid'};
 const allowed=await administrator(db,company);
 if(allowed.state!=='allowed'||!allowed.engine) return {state:allowed.state};
 const on=allowed.engine.on(sharedSpace(company));
 const found=await on.hub.search({query});
 return found.state==='found'?{state:'found',skills:found.skills,more:found.more}:{state:found.state};
}

/** One hub Skill with its text and the Engine's scan, before any install. @param {any} db @param {{company:string,identifier:unknown}} request */
export async function readCompanySkillHubSkill(db,{company,identifier}) {
 if(typeof identifier!=='string'||!hubIdentifier.test(identifier)) return {state:'invalid'};
 const allowed=await administrator(db,company);
 if(allowed.state!=='allowed'||!allowed.engine) return {state:allowed.state};
 const read=await allowed.engine.on(sharedSpace(company)).hub.read({identifier});
 return read.state==='found'?{state:'found',skill:read.skill}:{state:read.state};
}

// Each place a hub Skill may go, with the hub Skills it holds (null when that place cannot be read now), each with
// whether it was changed where it is installed and, with `check`, whether the hub has an update, which reaches the hub's
// sources; without it only each place's own hub record is read, so the screen draws at once.
/** @param {any} db @param {{company:string,check?:boolean}} request */
export async function readCompanySkillHub(db,{company,check=true}) {
 const allowed=await administrator(db,company);
 if(allowed.state!=='allowed'||!allowed.engine) return {state:allowed.state};
 const engine=allowed.engine;
 const all=await places(db,company);
 if(!all) return {state:'failed'};
 const read=await Promise.all(all.map(async place=>{
  const held=await engine.on(place.profile).hub.installed({check});
  return {id:place.id,name:place.name,...(held.state==='older'?{older:true}:{}),skills:held.state==='found'?held.skills.map(({name,identifier,trust,update,edited,status})=>({name,identifier,trust,update,edited,status})):null};
 }));
 return {state:'found',places:read};
}

/**
 * Whether an Agent has one hub Skill now, its own or the Company's (#4563), for the box a reply left: any Member who sees the
 * Agent, as the box says so to each of them. Null when the Engine cannot say.
 * @param {any} db @param {{company:string,agent:unknown,identifier:unknown}} request @returns {Promise<{state:string,installed?:boolean|null}>}
 */
export async function companySkillHeld(db,{company,agent,identifier}) {
 if(typeof identifier!=='string'||!hubIdentifier.test(identifier)||!isUuid(agent)) return {state:'invalid'};
 const [agents,engine]=await Promise.all([seenAgents(db,company),companyEngine(company,{reader:db})]);
 const profile=agents?.find(row=>row.agent===agent)?.profile;
 if(typeof profile!=='string') return {state:agents?'notOwn':'failed'};
 if(!engine) return {state:'noEngine'};
 const held=await Promise.all([profile,sharedSpace(company)].map(on=>engine.on(on).hub.installed({check:false})));
 if(held.some(one=>one.state==='found'&&one.skills.some(skill=>skill.identifier===identifier))) return {state:'found',installed:true};
 return {state:'found',installed:held.every(one=>one.state==='found')?false:null};
}

// The place a change goes to, for an Administrator: the Company's shared space, or one Agent's own profile.
/** @param {any} db @param {string} company @param {unknown} agent */
async function changePlace(db,company,agent) {
 if(agent!==forCompany&&!isUuid(agent)) return {state:'invalid'};
 const allowed=await administrator(db,company);
 if(allowed.state!=='allowed'||!allowed.engine) return {state:allowed.state};
 const all=await places(db,company);
 if(!all) return {state:'failed'};
 const place=all.find(one=>one.id===agent);
 if(!place) return {state:'notOwn'};
 return {state:'allowed',place,on:allowed.engine.on(place.profile),engine:allowed.engine};
}

// #1301: a hub Skill never takes a shared Skill's name (isSharedSkillName, lib/shared-skills.mjs): installed for one Agent
// it would hide the shared one from that Agent (docs/engine-probes/locked-skills.md question 6), and for the Company it
// would land beside, or over, the shared one in the Company's shared space. The name a hub Skill installs under is known
// only from the hub's preview of it, so the preview is read before the Engine is asked to install or update anything.
// Allowed when the hub's name is no shared Skill's; shared with that name; refused when the hub has no such Skill (as an
// install of it is); or the state the read stopped in.
/** @param {{hub:{read:(skill:{identifier:string})=>Promise<{state:string,skill:{name:string}|null}>}}} on @param {string} identifier
 *  @returns {Promise<{state:string,name?:string}>} */
async function hubNameAllowed(on,identifier) {
 const read=await on.hub.read({identifier});
 if(read.state!=='found'||!read.skill) return {state:read.state==='absent'?'refused':read.state};
 return isSharedSkillName(read.skill.name)?{state:'shared',name:read.skill.name}:{state:'allowed'};
}

// The change's one Activity log row, once the Engine holds it. A log the database did not take leaves the change made:
// the answer says so, and the person is told it was made.
/** @param {any} db @param {string} company @param {{id:string}} place @param {'installed'|'updated'|'removed'} act @param {string} skill */
async function logged(db,company,place,act,skill) {
 try {
  const {error}=await db.rpc('log_skill_hub',{c:company,agent:place.id===forCompany?null:place.id,act,skill});
  if(!error) return true;
  console.error('hub Skill change not logged',error.code||'');
 } catch { console.error('hub Skill change not logged'); }
 return false;
}

// The Conversations already open asked to rebuild their prompt, the Skill index in it, once the Engine holds an install,
// an update or a removal (#2538): `openKept` is answered when that ask could not be made, so they keep the old index until
// a new chat. The change stands either way.
/** @param {any} on */
async function openAsked(on) { return await openConversationsRefreshed(on)?{}:{openKept:true}; }

/**
 * A hub Skill installed for one Agent (its id) or for the Company (`company`). States: installed (with its name and
 * whether its log row was written), shared (the hub names it as a shared Skill, with that name: nothing is installed), exists (that place holds it already, or, for one Agent, the Company does), refused (the Engine ran the install and it is
 * not there: its scan blocked it, or the hub could not give it), invalid, notAllowed (not an Administrator), notOwn (an
 * Agent not offered), noEngine, or the Engine's failed / refused / unreachable.
 * @param {any} db @param {{company:string,agent:unknown,identifier:unknown}} request
 */
export async function installCompanySkillHub(db,{company,agent,identifier}) {
 if(typeof identifier!=='string'||!hubIdentifier.test(identifier)) return {state:'invalid'};
 const target=await changePlace(db,company,agent);
 if(target.state!=='allowed'||!target.on||!target.place) return {state:target.state};
 // An Agent reads the Company's hub Skills already: one the Company holds is not installed again for one Agent.
 if(target.place.id!==forCompany) {
  const held=await target.engine.on(sharedSpace(company)).hub.installed({check:false});
  if(held.state==='found'&&held.skills.some(one=>one.identifier===identifier)) return {state:'exists'};
 }
 const named=await hubNameAllowed(target.on,identifier);
 if(named.state!=='allowed') return named;
 const made=await target.on.hub.install({identifier});
 if(made.state!=='installed'||!made.name) return {state:made.state,...(made.name?{name:made.name}:{})};
 const open=await openAsked(target.on);
 return {state:'installed',name:made.name,logged:await logged(db,company,target.place,'installed',made.name),...open};
}

/**
 * A hub Skill's update taken, at the place it is installed. `force` replaces a Skill changed where it is installed; without
 * it such a Skill is edited and nothing is sent. States: updated, current (no update), edited, absent, shared (the Skill,
 * or the hub's version of it, has a shared Skill's name, which it answers: nothing is sent), and those of an install's
 * place and the Engine.
 * @param {any} db @param {{company:string,agent:unknown,name:unknown,force?:unknown}} request
 */
export async function updateCompanySkillHub(db,{company,agent,name,force=false}) {
 if(typeof name!=='string'||!hubSkillName.test(name)||typeof force!=='boolean') return {state:'invalid'};
 const target=await changePlace(db,company,agent);
 if(target.state!=='allowed'||!target.on||!target.place) return {state:target.state};
 if(isSharedSkillName(name)) return {state:'shared',name};
 // The Engine installs the hub's version over the Skill, under the name the hub now gives it.
 const held=await target.on.hub.installed({check:false});
 if(held.state!=='found') return {state:held.state};
 const identifier=held.skills.find(one=>one.name===name)?.identifier;
 if(!identifier) return {state:'absent'};
 const named=await hubNameAllowed(target.on,identifier);
 if(named.state!=='allowed') return named;
 const made=await target.on.hub.update({name,force});
 if(made.state!=='updated') return {state:made.state};
 const open=await openAsked(target.on);
 return {state:'updated',name,logged:await logged(db,company,target.place,'updated',name),...open};
}

/**
 * A hub Skill removed from the place it is installed. States: removed, absent (the place holds no hub Skill by that
 * name), and those of an install's place and the Engine.
 * @param {any} db @param {{company:string,agent:unknown,name:unknown}} request
 */
export async function removeCompanySkillHub(db,{company,agent,name}) {
 if(typeof name!=='string'||!hubSkillName.test(name)) return {state:'invalid'};
 const target=await changePlace(db,company,agent);
 if(target.state!=='allowed'||!target.on||!target.place) return {state:target.state};
 const made=await target.on.hub.remove({name});
 if(made.state!=='removed') return {state:made.state};
 const open=await openAsked(target.on);
 return {state:'removed',name,logged:await logged(db,company,target.place,'removed',name),...open};
}
