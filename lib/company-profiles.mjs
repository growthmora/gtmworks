import { companyEngine } from './engine/handle.mjs';
import { profileConfig } from './agent-toolsets.mjs';
import { makeSharedSpace, sharedSkillNames } from './shared-skills.mjs';

// One Hermes profile per Company in the Engine (#2, ADR 0014), made once by the worker. A new Company's Engine may not
// answer yet when the Company is made, so making its first profile is the one thing the worker still retries (#1057,
// spec #1054). For each Company the database lists (company_profile_make_work), the worker:
//  - makes the Company's shared space (lib/shared-skills.mjs), with its locked Skills empty and locked, and records it
//    made: its row names the space for the Provider keys' exception (company_key_profiles, agent_key_wait_work);
//  - makes the Company's own profile, the main Agent's, with what is its own written once: its Run key, its start folder,
//    the line that reads the shared Skills folder and its lock on each shared Skill, and records it made;
//  - attaches a Company with no Agent to its profile (its main Agent, Lead).
// It writes no tools and confirms nothing: everything that is the same for every Agent is the install's managed
// configuration's (ADR 0040), and a profile once made is not read back. A profile the Engine lost is not made again: the
// read that draws the Agent finds it missing (#1058). No Agent is moved between profiles: an install from before
// ADR 0016 is refused by the update before anything runs (#1058).
// Only the driver talks to Hermes, and its key never reaches the database (#342). `db` is a service-role client.

// The soul a new company profile starts with: its keeper is the main Agent, Lead, which manages the Company's team (#434):
// it gives a job to the Agent that does it with a message in its team chat (#1031), and in a person's private
// Conversation it does the job itself, with sub-agents if it needs them: a Card is made only when a person asks for one
// (#1128, decision 0098). It offers to make an Agent for work no Agent does, and does small one-off jobs itself. The
// publishing-and-spending rule is the plugin's section, not this text (#1056).
// #885: it makes an Agent with gtmworks's plugin tool, which these instructions name so the main Agent looks for it with
// the Engine's own tool search (the profile keeps the Engine's default and loads no tool it is not looking for).
// #1352: recurring work goes on the Agent that does it, with gtmworks's routine tool: the main Agent's own cron tool
// schedules work on the main Agent alone, and a new Agent with no Routine never runs.
export const leadSoul='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, message that agent in your team chat. In a person\'s private chat, do the job yourself, with sub-agents if it needs them. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. For recurring work, then put its schedule on that agent with the gtmworks_add_routine tool, never on yourself, and tell the person where the tool says the result goes. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft.';
// The main Agent's soul before #1352, which made the Agent and left where its recurring work goes unsaid.
const leadSoulMakes='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, message that agent in your team chat. In a person\'s private chat, do the job yourself, with sub-agents if it needs them. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft.';
// The main Agent's soul before #1128: it made a Card from a person's private chat and repeated the approval rule in its
// own words; and the one before #1031, which named the Handover's tool, and the one before #885. A main Agent still
// holding any of them is given this release's in place of it; one its Owner rewrote is left alone.
const leadSoulCards='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, give it to that agent: in your team chat, message that agent for something quick, and make a Card on the board for that agent for work that needs a record; in a person\'s private chat, make a Card. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
const leadSoulHandover='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
const leadSoulBefore='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
// The baseline of an Agent made with no instructions, and the text every company profile started with before #434.
export const baselineSoul='You are a marketing agent working for one company in gtmworks. You read, research and draft; people approve what is published or spent.';
// An Agent waiting for its Company's Provider keys, and a Company profile not yet reachable, are asked again at most this
// often.
const askEvery=60000;

// Each Company's own Engine answers its row (the Engine handle); a Company with none is kept for a later pass.
/** @param {any} db */
export async function keepCompanyProfiles(db) {
 const done={spaces:0,provided:0,attached:0};
 const {data:work,error}=await db.rpc('company_profile_make_work');
 if(error) throw new Error(error.message);
 for(const row of work||[]) {
  // The Company's own Engine answers each row; a Company with none is kept for a later pass.
  const at=await companyEngine(row.company_id);
  if(!at) continue;
  try { await keepOne(db,row,{engine:at},done); }
  catch(failure) { console.error('Company profile not made:',row.company_id,failure?.message||'unknown error'); }
 }
 return done;
}

/** @param {any} db @param {string} name @param {object} args */
async function called(db,name,args) {
 const {data,error}=await db.rpc(name,args);
 if(error) throw new Error(error.message);
 return data;
}

// The Company's shared space and its own profile, each made once and recorded made. The space comes first: the profile is
// made reading its folder. A Company whose Engine does not answer yet is asked again on a later pass.
/** @param {any} db @param {any} row @param {{engine:any}} options @param {any} done */
async function keepOne(db,row,{engine},done) {
 const {company_id:company,profile}=row;
 if(!row.made||!row.space_made) {
  const space=await makeSharedSpace(engine,company);
  if(space.state!=='provided') return;
  if(!row.space_made) { await called(db,'record_shared_space',{c:company,folder:space.folder}); done.spaces++; }
  if(!row.made) {
   const made=await engine.on('default').agents.provide({name:profile,soul:leadSoul,config:profileConfig(profile),shared:{folder:space.folder,skills:sharedSkillNames}});
   if(made.state!=='configured') return;
   await called(db,'record_company_profile_made',{c:company,engine_profile:profile});
   done.provided++;
  }
 }
 if(!row.attach) return;
 const target=engine.on(profile);
 if(!target) return;
 const status=await target.test();
 if(status.state!=='connected'||!status.features.includes('run_submission')) return;
 const {data,error}=await db.rpc('attach_company_profile',{c:company});
 if(error) throw new Error(error.message);
 if(data===true) done.attached++;
}

// #434, #1128: a main Agent whose profile still holds a default gtmworks wrote gets this release's, and one whose Owner
// changed it keeps theirs. The database lists each Company profile not yet checked (lead_soul_work), and one read the
// Engine answered is recorded (record_lead_soul), so it is checked once; one it could not read is counted pending and
// asked again. It is old text gtmworks itself put there, so the first start after the update does it (worker/index.mjs),
// not a loop (#1057): a Company made since starts with this release's soul.
/** @param {any} db */
export async function keepLeadSouls(db) {
 const done={upgraded:0,checked:0,pending:0};
 for(const {company_id:company,profile} of await called(db,'lead_soul_work',{})||[]) {
  const root=(await companyEngine(company))?.on('default');
  if(!root) { done.pending++; continue; }
  // Each default gtmworks ever wrote for the main Agent, oldest first: the baseline, the manager's before #885, before
  // #1031, before #1128, and before #1352. A soul still holding one outside gtmworks's section is given this release's.
  let result=await root.souls.replaceText({profile,from:baselineSoul,to:leadSoul});
  if(result.state==='unchanged') result=await root.souls.replaceText({profile,from:leadSoulBefore,to:leadSoul});
  if(result.state==='unchanged') result=await root.souls.replaceText({profile,from:leadSoulHandover,to:leadSoul});
  if(result.state==='unchanged') result=await root.souls.replaceText({profile,from:leadSoulCards,to:leadSoul});
  if(result.state==='unchanged') result=await root.souls.replaceText({profile,from:leadSoulMakes,to:leadSoul});
  // A profile the Engine does not hold has no soul to change; it is not asked again.
  if(result.state==='missing') continue;
  if(result.state!=='written'&&result.state!=='unchanged') { done.pending++; continue; }
  try { await called(db,'record_lead_soul',{c:company,engine_profile:profile}); } catch(failure) { done.pending++; console.error('Lead soul not recorded:',company,failure?.message||'unknown error'); continue; }
  if(result.state==='written') done.upgraded++;
  done.checked++;
 }
 return done;
}

// An Agent made waiting for a model (#299) starts once its own profile has the Company's Providers as they stand (#660):
// the database lists each waiting Agent whose profile the Engine made (agent_key_wait_work), with the Company's space,
// Lead's profile and the Company's change count; the driver gives the profile the space's API keys and Lead's model, and
// once the Engine says it answers, the wait ends (release_agent_key_wait), unless a key change began or ended meanwhile,
// in which case the next pass gives it the Providers again. One that still cannot answer, as when the Company has no
// account that gives a model, is asked again at most once a minute and stays in "Waiting on you". One Agent that fails
// never holds back another. Each row names its Company, and asks that Company's Engine (#380).
// A removal that left the Company no key keeps each wait on an Agent's own profile as a clean-up (#1152): a pass that
// revealed the key before it may have written the key after, with its own clean-up failed. The database lists those
// (agent_key_clean_work); the driver takes from the profile every key the space no longer holds, and once none is left
// the wait ends the same way, so a removed key never stays on a new Agent for the Owner to remove again.
/** @param {any} db @param {{waiting?:Map<string,number>,now?:()=>number}} [options] */
export async function releaseKeyWaits(db,{waiting=new Map(),now=Date.now}={}) {
 const {data:work,error}=await db.rpc('agent_key_wait_work');
 if(error) throw new Error(error.message);
 const {data:clean,error:unread}=await db.rpc('agent_key_clean_work');
 if(unread) throw new Error(unread.message);
 let released=0;
 // Each wait's Engine step and the state that ends it.
 const steps=[...(work||[]).map(row=>({row,step:'giveProviders',done:'provided'})),...(clean||[]).map(row=>({row,step:'takeRemovedKeys',done:'taken'}))];
 for(const {row,step,done} of steps) {
  const last=waiting.get(row.agent_id);
  if(last!==undefined&&now()-last<askEvery) continue;
  const use=(await companyEngine(row.company_id))?.on('default')?.runs;
  if(!use?.[step]) continue;
  waiting.set(row.agent_id,now());
  try {
   const given=await use[step]({name:row.profile,space:row.space,keeper:row.keeper});
   if(given.state!==done) continue;
   if(await called(db,'release_agent_key_wait',{agent:row.agent_id,engine_profile:row.profile,seen:row.seen})) released++;
   waiting.delete(row.agent_id);
  } catch(failure) { console.error('Agent wait not released:',row.agent_id,failure?.message||'unknown error'); }
 }
 return {released};
}
