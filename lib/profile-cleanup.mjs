import { companyEngine } from './engine/handle.mjs';
import { engineProfiles } from './engine-profiles.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { inLanes } from './upkeep-schedule.mjs';
import { completeSharedSpace, sharedSkillNames, teamLessons } from './shared-skills.mjs';

// The first start after the update (#1056, spec #1054), once: what gtmworks itself put in a profile and no longer keeps is
// taken out, and nothing a person wrote is changed.
//  - the section of each Agent's instructions that held the publishing-and-spending rule, which the plugin now puts in
//    every profile's system prompt (lib/engine/gtmworks-plugin/): the section goes, the rest of the text as it was (and the
//    team's rules a pre-#929 section still holds stay as ordinary text);
//  - the main Agent's own copy of the plugin, in its profile's `plugins/` folder, and the profile's own line enabling it,
//    so that only the install's mounted copy loads;
//  - the lock on the team's lessons, a shared Skill gtmworks no longer keeps (#929), so a person may edit or remove it
//    like any other shared Skill; the worker's shared Skills pass did this until #1057 removed that pass.
// And it gives once what a profile made before a locked shared Skill joined the Company's shared space would otherwise
// lack (#1155, docs/engine-probes/locked-skills.md): the space is given the Skill, empty and locked there, and each
// profile that reads the space its own lock on it, as a profile made since holds it from when it was made. It is not a
// loop and checks nothing again (ADR 0040): a profile holding the lock is read and not written, and one whose
// shared-folder line an Administrator removed is left as it is.
// Every profile is read at the worker's start; a profile found clean is not written again. The update starts the worker
// before the app writes the Company's Engine record, and an Engine may answer slowly, so a profile not reached yet is
// retried for a while (`waitMs`) inside the same start; a later start does nothing.
const atOnce=4;
const every=2000;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

/** @param {any} db @param {{waitMs?:number,now?:()=>number,pause?:(ms:number)=>Promise<void>}} [options] */
export async function cleanUpProfiles(db,{waitMs=0,now=Date.now,pause=sleep}={}) {
 const deadline=now()+waitMs;
 for(;;) {
  const done={sections:0,copies:0,lines:0,released:0,given:0,locked:0,missing:0,pending:0};
  // Each Company's shared space once in this pass, before its profiles are locked on what it holds.
  const spaces=new Map();
  const spaceOf=(engine,company)=>{ if(!spaces.has(company)) spaces.set(company,completeSharedSpace(engine,company).then(space=>{ if(space.state==='held') done.given+=space.given; return space; },()=>({state:'unreachable'}))); return spaces.get(company); };
  let listed;
  try { listed=await engineProfiles(db); }
  catch(error) {
   // A database or listing failure is retried like an Engine that did not answer, and fails the start only once its wait
   // is over.
   done.pending++;
   if(now()>=deadline) throw error;
   await pause(every);
   continue;
  }
  await inLanes(listed,atOnce,async({company,profile})=>{
   const engine=await companyEngine(company);
   const on=engine?.on(profile);
   // The update may not have written the Company's Engine record yet: this profile is retried within this start.
   if(!on) { done.pending++; return; }
   try {
    const section=await on.souls.removeSection({profile});
    if(section.state==='written') done.sections++;
    else if(section.state==='missing') done.missing++;
    else if(section.state==='unreachable'||section.state==='refused'||section.state==='failed') done.pending++;
    else if(section.state!=='unchanged') console.error('Profile section not removed:',profile,section.cause??section.state);
    if(section.state==='missing') return;
    const freed=await on.skills.release({profile,skill:teamLessons});
    if(freed.state==='released') done.released++;
    else if(freed.state!=='unchanged'&&freed.state!=='missing') done.pending++;
    const space=await spaceOf(engine,company);
    // A Company with no space yet has none to lock: its space and profiles are made with every Skill.
    if(space.state!=='held'&&space.state!=='missing') done.pending++;
    else if(space.state==='held') for(const skill of sharedSkillNames) {
     const held=await on.skills.hold({profile,skill});
     if(held.state==='locked') done.locked++;
     else if(!['unchanged','absent','missing'].includes(held.state)) done.pending++;
    }
    if(!isMainAgentProfile(profile)) return;
    const copy=await on.plugin.removeCopy();
    if(copy.state==='removed') done.copies++;
    else if(copy.state!=='absent'&&copy.state!=='missing') done.pending++;
    const line=await on.plugin.removeLine();
    if(line.state==='removed') done.lines++;
    else if(line.state!=='absent'&&line.state!=='missing') done.pending++;
   } catch(failure) { done.pending++; console.error('Profile cleanup:',profile,failure?.message||'unknown error'); }
  });
  if(!done.pending||now()>=deadline) return done;
  await pause(every);
 }
}
