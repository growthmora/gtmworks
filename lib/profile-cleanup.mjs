import { companyEngine } from './engine/handle.mjs';
import { engineAgentNames, engineProfiles } from './engine-profiles.mjs';
import { isAgentProfile, isMainAgentProfile } from './agent-toolsets.mjs';
import { inLanes } from './upkeep-schedule.mjs';
import { completeSharedSpace, sharedSkillNames, sharedSpace, teamLessons } from './shared-skills.mjs';

// The first start after the update (#1056, spec #1054), once: what gtmworks itself put in a profile and no longer keeps is
// taken out, and nothing a person wrote is changed.
//  - the section of each Agent's instructions that held the publishing-and-spending rule, which the plugin now puts in
//    every profile's system prompt (lib/engine/gtmworks-plugin/): the section goes, the rest of the text as it was (and the
//    team's rules a pre-#929 section still holds stay as ordinary text);
//  - the main Agent's own copy of the plugin, in its profile's `plugins/` folder, and its name in the profile's own list of
//    plugins, so that only the install's mounted copy loads; any other plugin in that list is the Agent's (#4564) and stays;
//  - the lock on the team's lessons, a shared Skill gtmworks no longer keeps (#929), so a person may edit or remove it
//    like any other shared Skill; the worker's shared Skills pass did this until #1057 removed that pass.
// And it gives once what a profile made before a locked shared Skill joined the Company's shared space would otherwise
// lack (#1155, docs/engine-probes/locked-skills.md): the space is given the Skill, empty and locked there, and each
// profile that reads the space its own lock on it, as a profile made since holds it from when it was made. A lock that
// stopped part way, on the space or on a profile past this start's wait, is finished by a later start (#2983): each
// profile is locked on every locked Skill the space holds whose lock it does not hold, unless its own lock record in the
// Engine says the lock was taken off, so a lock an Administrator takes off in the Engine's own dashboard stays off (ADR
// 0040) and a profile already locked is only read. A profile whose shared-folder line an Administrator removed is left as
// it is.
// #2983 (vault decision 0192): a Skill that holds a name gtmworks reserves for a shared Skill, an Agent's own or a hub Skill on its
// profile, or an Administrator's hub Skill in the shared space, would hide the shared one: the first start that finds it renames it to
// <name>-own in the Engine, its text kept and its lock off, so the shared Skill loads, and writes one Activity log line for
// the Company's Administrators. A profile that holds none is only read, so a second start renames nothing. A rename the
// Engine stopped part way is finished, and one whose line was not written is logged, by a later start (#3126).
// Every profile is read at the worker's start; a profile found clean is not written again. The update starts the worker
// before the app writes the Company's Engine record, and an Engine may answer slowly, so a profile not reached yet is
// retried for a while (`waitMs`) inside the same start; a later start reads each profile's locks again and writes only
// what is still unfinished (#2983).
// #4758: a profile that names no voice of its own is given the one an Agent made since starts with, which reads Arabic and
// English; one that holds a voice, or speaks through another provider, is only read (lib/engine/speech.mjs giveVoice).
// An Agent's profile gtmworks made before it wrote an Engine name to show (#2391) is given the name gtmworks keeps for it,
// once: the plugin writes only a profile that shows no name, so a name a person gave is never changed.
// #5072: an Agent whose profile lacks the Skill the Engine's reviews need, as one whose seeding failed when it was made, is
// given it again, with every other built-in Skill when it holds none (lib/engine/skill-hub.mjs restoreBuiltInSkills).
const atOnce=4;
const every=2000;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// The Activity log line of a Skill renamed off a reserved name (#2983), written once by the database (a second call for the
// same rename adds none). #3126: each rename the Engine's record keeps is answered at every start until the worker says it
// logged it, so a lost answer, a worker stopped before its call, or a call that failed is logged by a later start; the
// renames logged are then taken off the record. Answers how many lines this call added, and whether every rename is logged.
/** @param {any} db @param {any} on the Engine's handle on the profile @param {string} company @param {string} target
 *  @param {{from:string,to:string}[]} renamed */
async function logRenames(db,on,company,target,renamed) {
 let added=0;
 const logged=[];
 for(const {from,to} of renamed) {
  const {data,error}=await Promise.resolve().then(()=>db.rpc('record_reserved_skill_renamed',{c:company,profile:target,old_name:from,new_name:to})).catch(()=>({data:null,error:{message:'unreachable'}}));
  if(error) { console.error('Skill renamed off a reserved name, not logged yet:',target,from,to,error.message); continue; }
  if(data===true) added++;
  logged.push({from,to});
 }
 const told=logged.length?await on.skills.loggedReserved({target,renamed:logged}):{state:'logged'};
 return {added,done:logged.length===renamed.length&&told.state==='logged'};
}

/** @param {any} db @param {{waitMs?:number,now?:()=>number,pause?:(ms:number)=>Promise<void>}} [options] */
export async function cleanUpProfiles(db,{waitMs=0,now=Date.now,pause=sleep}={}) {
 const deadline=now()+waitMs;
 // Each Company's shared space once in this start, before its profiles are locked on what it was given. A space answered
 // held is kept across this start's retries, so a profile not reached at first is still locked on what the space holds;
 // one that did not answer is asked again.
 const spaces=new Map();
 const spaceOf=(engine,company)=>{
  if(!spaces.has(company)) spaces.set(company,completeSharedSpace(engine,company).catch(()=>({state:'unreachable'})).then(space=>{
   if(space.state!=='held') spaces.delete(company);
   return space;
  }));
  return spaces.get(company);
 };
 for(;;) {
  const done={sections:0,copies:0,lines:0,released:0,given:0,locked:0,renamed:0,voices:0,skills:0,missing:0,pending:0};
  let listed;
  let names;
  try { [listed,names]=await Promise.all([engineProfiles(db),engineAgentNames(db)]); }
  catch(error) {
   // A database or listing failure is retried like an Engine that did not answer, and fails the start only once its wait
   // is over.
   done.pending++;
   if(now()>=deadline) throw error;
   await pause(every);
   continue;
  }
  // The Skills each space was given in this start, counted once per pass.
  const counted=new Set();
  const unfinishedSpaces=new Set();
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
    // The name gtmworks keeps for an Agent, written to a profile that shows none (#2391): a name a person gave is kept.
    const name=names.get(profile);
    if(isAgentProfile(profile)&&name) {
     const named=await on.plugin.nameUnnamedAgent({profile,name});
     if(named.state==='invalid') console.error('Agent name not written:',profile,named.state);
     else if(!['renamed','missing'].includes(named.state)) done.pending++;
    }
    const voice=await on.speech.giveVoice();
    if(voice.state==='given') done.voices++;
    else if(voice.state!=='kept') done.pending++;
    const builtIn=await on.skills.restoreBuiltIn();
    if(builtIn.state==='restored') done.skills++;
    // The Engine answered and could not give it, which its log line says: the next start tries again, not this one.
    else if(builtIn.state==='failed') console.error('Agent still without the Skill reviews need:',profile);
    else if(builtIn.state!=='kept') done.pending++;
    const freed=await on.skills.release({profile,skill:teamLessons});
    if(freed.state==='released') done.released++;
    else if(freed.state!=='unchanged'&&freed.state!=='missing') done.pending++;
    // The profile's own Skill on a reserved name moves off it before the profile is locked on the shared one.
    const moved=await on.skills.freeReserved({target:profile,names:sharedSkillNames});
    if(moved.state==='freed'&&moved.renamed.length) {
     const logged=await logRenames(db,on,company,profile,moved.renamed);
     done.renamed+=logged.added;
     if(!logged.done) done.pending++;
    }
    if((moved.state!=='freed'&&moved.state!=='missing')||(moved.state==='freed'&&moved.unfinished.length)) done.pending++;
    const space=await spaceOf(engine,company);
    if(space.state==='held'&&!counted.has(company)) {
     counted.add(company); done.given+=space.given.length;
     if(space.renamed?.length) {
      const logged=await logRenames(db,engine.on('default'),company,sharedSpace(company),space.renamed);
      done.renamed+=logged.added;
      if(!logged.done) done.pending++;
     }
    }
    // A Company with no space yet has none to lock: its space and profiles are made with every Skill.
    if(space.state!=='held'&&space.state!=='missing') done.pending++;
    // A Skill the space could not finish is tried again by this start's next pass, the space asked again then; the Skills
    // it holds are locked on the profiles meanwhile.
    if(space.state==='held'&&space.unfinished?.length) { done.pending++; unfinishedSpaces.add(company); }
    if(space.state==='held') for(const skill of space.held) {
     const lock=await on.skills.hold({profile,skill});
     if(lock.state==='locked') done.locked++;
     else if(!['unchanged','kept','absent','missing'].includes(lock.state)) done.pending++;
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
  for(const company of unfinishedSpaces) spaces.delete(company);
  await pause(every);
 }
}
