import { companyEngine } from './engine/handle.mjs';
import { companyProfile, profileConfig } from './agent-toolsets.mjs';

// One Hermes profile per Company in the Engine (#2, ADR 0014), kept by the worker. For each Company the database lists
// (company_profile_work), the worker:
//  - makes the Company's own profile through the driver, with its Run API key and its start folder (lib/agent-toolsets.mjs
//    profileConfig), and records it once made. Everything that is the same for every Agent (its tools, approvals and
//    Screen) is the install's managed configuration's, once for every profile (ADR 0040);
//  - records a profile the Engine already had and that is marked as changing, without writing anything into it;
//  - attaches a Company with no Engine profile to its profile (its main Agent, Lead);
//  - moves a Company whose Agents run on the old `default` profile once its Engine holds a model sign-in on the root
//    profile or its own, so the move never leaves it without a model, and the database refuses a move while a Run is open.
// Nothing checks a profile's tools again: the Engine holds them and no profile write changes them (probe #1039). A
// profile the Engine lost is not made again: the read that draws its Agent shows it missing (#1058).
// Only the driver talks to Hermes, and its key never reaches the database (#342). `db` is a service-role client.

// The soul a new company profile starts with: its keeper is the main Agent, Lead, which manages the Company's team (#434):
// it hands a job to the Agent that does it, offers to make one for work no Agent does, and does
// small one-off jobs itself.
// #885: it makes an Agent with gtmworks's plugin tool, which these instructions name so the main Agent looks for it with
// the Engine's own tool search (the profile keeps the Engine's default and loads no tool it is not looking for).
export const leadSoul='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
// The main Agent's soul before #885, which a main Agent still holding it is given the new one in place of.
const leadSoulBefore='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
// The baseline of an Agent made with no instructions, and the text every company profile started with before #434.
export const baselineSoul='You are a marketing agent working for one company in gtmworks. You read, research and draft; people approve what is published or spent.';
// An Agent's own profile has its instructions as its soul (ADR 0016); an Agent made with none keeps that baseline.
/** @param {string|null|undefined} instructions */
const agentSoul=instructions=>instructions||baselineSoul;
// A Company waiting to move is asked about its sign-in, and an Agent waiting to move about its profile, at most this
// often.
const askEvery=60000;

// Each Company's own Engine answers its row (the Engine handle); a Company with none is kept for a later pass.
/** @param {any} db @param {{waiting?:Map<string,number>,now?:()=>number}} [options] */
export async function keepCompanyProfiles(db,{waiting=new Map(),now=Date.now}={}) {
 const done={provided:0,settled:0,attached:0,moved:0};
 const {data:work,error}=await db.rpc('company_profile_work');
 if(error) throw new Error(error.message);
 for(const row of work||[]) {
  // The Company's own Engine answers each row; a Company with none is kept for a later pass.
  const at=await companyEngine(row.company_id);
  if(!at) continue;
  try { await keepOne(db,row,{engine:at,waiting,now},done); }
  catch(failure) { console.error('Company profile not kept:',row.company_id,failure?.message||'unknown error'); }
 }
 return done;
}

/** @param {any} db @param {string} name @param {object} args */
async function called(db,name,args) {
 const {data,error}=await db.rpc(name,args);
 if(error) throw new Error(error.message);
 return data;
}

// One profile's own settings brought to what gtmworks writes once, a Company's or an Agent's alike. A profile never made
// is made (or finished) with its soul and its start folder; a profile the Engine already has and that is marked as
// changing is recorded as made, with nothing written into it. Everything that is the same for every Agent is the managed
// configuration's, so no tool list or approval is written here and none is read back (ADR 0040, probe #1039).
// Answers what it did, null when there was nothing to do, false when the Engine did not make it.
/** @param {any} db @param {any} engine the Company's Engine handle
 *  @param {{name:string,soul:string,confirmed:boolean,pending:boolean,record:[string,object],mainAgent?:string|null}} profile
 *  @returns {Promise<'provided'|'settled'|null|false>} */
async function keepProfile(db,engine,{name,soul,confirmed,pending,record,mainAgent=null}) {
 if(!confirmed) {
  if((await engine.on('default').agents.provide({name,soul,config:profileConfig(name),mainAgent})).state!=='configured') return false;
  await called(db,...record);
  return 'provided';
 }
 if(!pending) return null;
 await called(db,...record);
 return 'settled';
}

/** @param {any} db @param {any} row @param {{engine:any,waiting:Map<string,number>,now:()=>number}} options @param {any} done */
async function keepOne(db,row,{engine,waiting,now},done) {
 const {company_id:company,profile}=row;
 const kept=await keepProfile(db,engine,{name:profile,soul:leadSoul,confirmed:row.tools_confirmed===true,pending:row.tools_pending===true,
  record:['record_company_profile_made',{c:company,engine_profile:profile}]});
 if(kept===false) return;
 if(kept) done[kept]++;
 if(!row.attach&&!row.move) return;
 const target=engine.on(profile);
 if(!target) return;
 if(row.move) {
  // Moving before the Company's profile has a model would leave its Agents without one; ask again later.
  const last=waiting.get(company);
  if(last!==undefined&&now()-last<askEvery) return;
  waiting.set(company,now());
  const signed=await target.providers.signIns();
  if(signed.state!=='found'||!Object.values(signed.signIns).some(signIn=>signIn.connected||signIn.root)) return;
 }
 const status=await target.test();
 if(status.state!=='connected'||!status.features.includes('run_submission')) return;
 const {data,error}=await db.rpc(row.attach?'attach_company_profile':'move_company_profile',{c:company});
 if(error) throw new Error(error.message);
 if(row.attach&&data===true) done.attached++;
 if(row.move&&data>0) { done.moved++; waiting.delete(company); }
}

// #434: a main Agent whose profile still holds the text every Company started with gets the manager's, and one still
// holding the manager's before #885 gets this release's; one whose Owner changed it keeps theirs. The database lists each Company profile not yet checked (lead_soul_work), and one read the
// Engine answered is recorded (record_lead_soul), so it is checked once; one it could not read is asked again later.
/** @param {any} db */
export async function keepLeadSouls(db) {
 const done={upgraded:0,checked:0};
 for(const {company_id:company,profile} of await called(db,'lead_soul_work',{})||[]) {
  const root=(await companyEngine(company))?.on('default');
  if(!root) continue;
  // The text every Company started with, or the main Agent's soul before #885: either is given this release's.
  let result=await root.souls.replaceText({profile,from:baselineSoul,to:leadSoul});
  if(result.state==='unchanged') result=await root.souls.replaceText({profile,from:leadSoulBefore,to:leadSoul});
  if(result.state!=='written'&&result.state!=='unchanged') continue;
  try { await called(db,'record_lead_soul',{c:company,engine_profile:profile}); } catch(failure) { console.error('Lead soul not recorded:',company,failure?.message||'unknown error'); continue; }
  if(result.state==='written') done.upgraded++;
  done.checked++;
 }
 return done;
}

// Each Agent's own profile (ADR 0016) is kept in step with what gtmworks writes once as the Company's profile is: the
// database lists the ones it never made or marked as changing (agent_profile_work), and one is made empty, with the
// Agent's instructions as its soul, its start folder and the install key as its Run API key, as when Lead's call made it.
// One profile that fails never holds back the others. Each row names its Company, and asks that Company's Engine (#380).
/** @param {any} db */
export async function keepAgentProfiles(db) {
 const {data:work,error}=await db.rpc('agent_profile_work');
 if(error) throw new Error(error.message);
 const done={provided:0,settled:0};
 for(const row of work||[]) {
  const at=await companyEngine(row.company_id);
  if(!at) continue;
  try {
   // A profile made here starts with the main Agent's model, Fallback model and learning mode (#937, #938).
   const kept=await keepProfile(db,at,{name:row.profile,soul:agentSoul(row.instructions),confirmed:row.tools_confirmed===true,pending:row.tools_pending===true,mainAgent:companyProfile(row.company_id),
    record:['record_agent_profile_made',{agent:row.agent_id,engine_profile:row.profile}]});
   if(kept) done[kept]++;
  } catch(failure) { console.error('Agent profile not kept:',row.agent_id,failure?.message||'unknown error'); }
 }
 return done;
}

// An Agent that runs on its Company's profile from before ADR 0016 moves to its own (#121): the database lists each Agent
// other than its Company's keeper, of a Company whose profile is ready, with nothing of it in flight (agent_move_work).
// For each, at most once a minute, the worker records the move's start, has the driver make or finish the Agent's
// profile under its reserved name, and only when the Engine answers that it was made (its start folder written and a
// model it can answer with) records it and moves it. Anything else leaves the Agent where it is, still working.
// The worker asks the Engine about the Agent's own profile and nothing else, so the keeper's profile is never touched.
// One Agent that fails never holds back another. `driver` is the bundled Engine's, through the engine contract.
/** @param {any} db @param {{waiting?:Map<string,number>,now?:()=>number}} [options] */
export async function moveAgentProfiles(db,{waiting=new Map(),now=Date.now}={}) {
 const {data:work,error}=await db.rpc('agent_move_work');
 if(error) throw new Error(error.message);
 let moved=0;
 for(const row of work||[]) {
  const use=(await companyEngine(row.company_id))?.on('default')?.runs;
  if(!use) continue;
  const last=waiting.get(row.agent_id);
  if(last!==undefined&&now()-last<askEvery) continue;
  waiting.set(row.agent_id,now());
  try {
   if(!row.recorded&&!(await called(db,'begin_agent_profile_move',{agent:row.agent_id}))) continue;
   const made=await use.provideAgent({name:row.profile,instructions:agentSoul(row.instructions),mainAgent:companyProfile(row.company_id)});
   if(made.state!=='provided') continue;
   await called(db,'record_agent_profile_made',{agent:row.agent_id,engine_profile:row.profile});
   if(await called(db,'move_agent_profile',{agent:row.agent_id})) { moved++; waiting.delete(row.agent_id); }
  } catch(failure) { console.error('Agent not moved:',row.agent_id,failure?.message||'unknown error'); }
 }
 return {moved};
}

// An Agent made waiting for a model (#299) starts once its own profile has the Company's Providers as they stand (#660):
// the database lists each waiting Agent whose profile the Engine made (agent_key_wait_work), with the Company's space,
// Lead's profile and the Company's change count; the driver gives the profile the space's API keys and Lead's model, and
// once the Engine says it answers, the wait ends (release_agent_key_wait), unless a key change began or ended meanwhile,
// in which case the next pass gives it the Providers again. One that still cannot answer, as when the Company has no
// account that gives a model, is asked again at most once a minute and stays in "Waiting on you". One Agent that fails
// never holds back another. Each row names its Company, and asks that Company's Engine (#380).
/** @param {any} db @param {{waiting?:Map<string,number>,now?:()=>number}} [options] */
export async function releaseKeyWaits(db,{waiting=new Map(),now=Date.now}={}) {
 const {data:work,error}=await db.rpc('agent_key_wait_work');
 if(error) throw new Error(error.message);
 let released=0;
 for(const row of work||[]) {
  const last=waiting.get(row.agent_id);
  if(last!==undefined&&now()-last<askEvery) continue;
  const use=(await companyEngine(row.company_id))?.on('default')?.runs;
  if(!use?.giveProviders) continue;
  waiting.set(row.agent_id,now());
  try {
   const given=await use.giveProviders({name:row.profile,space:row.space,keeper:row.keeper});
   if(given.state!=='provided') continue;
   if(await called(db,'release_agent_key_wait',{agent:row.agent_id,engine_profile:row.profile,seen:row.seen})) released++;
   waiting.delete(row.agent_id);
  } catch(failure) { console.error('Agent wait not released:',row.agent_id,failure?.message||'unknown error'); }
 }
 return {released};
}
