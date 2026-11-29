import { knowledgeSkill } from './company-knowledge-skill.mjs';
import { companyEngine } from './engine/handle.mjs';
import { engineProfiles } from './engine-profiles.mjs';
import { inLanes, workerUpkeep } from './upkeep-schedule.mjs';

// One shared Skills folder per Company in the bundled Engine (#122, ADR 0016): the Skills of the Company's shared space
// `cs-<company id>`, a profile no Run starts on. The database lists each Company with a recorded profile
// (shared_skills_work): its space's folder once made, and its profiles not yet confirmed to read that folder. For each,
// the worker makes the space once, makes the Company knowledge (#344) there, the Skill "company-knowledge", empty
// once, its text written only by the people who edit it (lib/company-knowledge-skill.mjs), and has each listed profile
// read that folder alone, auto-load the Skill and hold it locked, recording each one it read back; until then no Run
// starts on that profile. A space or Skill the Engine lost is forgotten, so the Company's profiles wait while it is made
// again.
const knowledge='company-knowledge';
// The shared Skills' names: no profile's own skill may take one, or it would hide the shared one (lib/company-skills.mjs).
export const sharedSkillNames=[knowledge];
// The team's lessons (#122, #345) were the approved rules, written by the worker as the shared Skill "team-lessons". The
// rule record is gone (#929): the Skill an install holds keeps its last text, is never written again, and is let go on
// every profile that held it locked (releaseTeamLessons), so a person may edit or remove it like another shared Skill.
const lessons='team-lessons';

/** @param {any} db @param {string} name @param {object} args */
async function called(db,name,args) {
 const {data,error}=await db.rpc(name,args);
 if(error) throw new Error(error.message);
 return data;
}

// What the worker last kept for each Company (#772): its row as listed (folder, profiles). A Company whose row is the
// one last kept is not asked of the Engine again until the slow pass for drift (every five minutes); one whose Engine
// did not answer is left alone until its wait is over (lib/upkeep-schedule.mjs).
const skillsMemory={marks:new Map(),drift:0};
const driftEvery=300000;
/** @param {any} db @param {{memory?:{marks:Map<string,string>,drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepSharedSkills(db,{memory=skillsMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={made:0,written:0,shared:0};
 const {data:work,error}=await db.rpc('shared_skills_work');
 if(error) throw new Error(error.message);
 const drift=now()-memory.drift>=driftEvery; if(drift) memory.drift=now();
 for(const row of work||[]) {
  const mark=JSON.stringify([row.profile,row.folder,row.profiles]);
  if(!drift&&memory.marks.get(row.company_id)===mark) continue;
  const at=await companyEngine(row.company_id);
  const skills=at?.on('default')?.skills;
  if(!at||!skills) continue;
  if(!health.ready(at.address)) continue;
  try {
   if(await keepOne(db,skills,row,done)===true) memory.marks.set(row.company_id,mark);
   health.answered(at.address);
  }
  catch(failure) { console.error('Shared Skills not kept:',row.company_id,failure?.message||'unknown error'); }
 }
 return done;
}

/** @param {any} db @param {any} skills the Engine's skills @param {any} row @param {{made:number,written:number,shared:number}} done */
async function keepOne(db,skills,{company_id:company,profile:space,folder:recorded,profiles},done) {
 let folder=recorded; let kept=true; const fresh=!folder;
 if(!folder) {
  const made=await skills.provideSpace({name:space});
  if(made.state!=='provided') return;
  folder=await called(db,'record_shared_space',{c:company,folder:made.folder});
  done.made++;
 }
 const lost=()=>called(db,'forget_shared_space',{c:company});
 // A profile is pointed at the folder only once the Skill is there to lock.
 const known=await skills.writeShared({space,name:knowledge,content:knowledgeSkill({}),onlyNew:true});
 if(known.state==='missing') return await lost();
 if(known.state!=='written'&&known.state!=='unchanged') return;
 if(known.state==='written') done.written++;
 // The Skill is locked where it lives too (#1027): a Turn started on the shared space carries the Engine's own
 // skill_manage, and the space's lock is what refuses a rewrite of what every Agent reads. The lock is read back every pass,
 // so one whose write failed is placed again, and one lost later is placed again; a space an earlier install already has
 // is locked when its first team chat is made (lib/team-chat.ts).
 const held=await skills.spaceLocked({space,skill:knowledge});
 if(held.state==='missing') return await lost();
 if(!held.locked) {
  const locked=await skills.lockSpace({space,skill:knowledge});
  if(locked.state==='missing') return await lost();
  if(locked.state!=='locked') kept=false;
 }
 for(const {profile} of profiles) {
  const shared=await skills.share({profile,folder,skill:knowledge});
  if(shared.state==='missing') return await lost();
  if(shared.state==='shadowed') console.error('Shared Skills hidden by a profile\'s own Skill:',company,profile);
  const all=shared.state==='shared';
  if(all&&await called(db,'record_shared_skills',{c:company,engine_profile:profile})) done.shared++;
  kept=kept&&all;
 }
 return kept;
}

// The profiles whose lock on the team's lessons was let go, or that hold none, as the worker last found them: each is
// asked of its Engine once per worker start. A profile the Engine does not have, or that did not answer, is asked again
// on a later pass.
const releasedMemory=new Set(); const releasesAtOnce=4;
/** @param {any} db @param {{released?:Set<string>,health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>}} [options] */
export async function releaseTeamLessons(db,{released=releasedMemory,health=workerUpkeep}={}) {
 const done={released:0};
 const due=(await engineProfiles(db)).filter(({company,profile})=>!released.has(`${company}:${profile}`));
 await inLanes(due,releasesAtOnce,async({company,profile})=>{
  const at=await companyEngine(company);
  const skills=at?.on('default')?.skills;
  if(!at||!skills||!health.ready(at.address)) return;
  const freed=await skills.release({profile,skill:lessons});
  if(freed.state==='released'||freed.state==='unchanged') { released.add(`${company}:${profile}`); health.answered(at.address); }
  if(freed.state==='released') done.released++;
  else if(freed.state==='unreachable') health.failed(at.address);
 });
 return done;
}
