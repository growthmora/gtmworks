import { companyEngine } from './engine/handle.mjs';
import { engineProfiles } from './engine-profiles.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { inLanes } from './upkeep-schedule.mjs';

// The first start after the update (#1056, spec #1054), once: what gtmworks itself put in a profile and no longer keeps is
// taken out, and nothing a person wrote is changed.
//  - the section of each Agent's instructions that held the publishing-and-spending rule, which the plugin now puts in
//    every profile's system prompt (lib/engine/gtmworks-plugin/): the section goes, the rest of the text as it was;
//  - the main Agent's own copy of the plugin, in its profile's `plugins/` folder, and the profile's own line enabling it,
//    so that only the install's mounted copy loads.
// Every profile is read once, at the worker's start; a profile found clean is not written again, so a later start does
// nothing. An Engine that does not answer leaves its profiles for the next start: nothing is written to it meanwhile.
const atOnce=4;

/** @param {any} db @param {{lanes?:number}} [options] */
export async function cleanUpProfiles(db,{lanes=atOnce}={}) {
 const done={sections:0,copies:0,lines:0,missing:0};
 await inLanes(await engineProfiles(db),lanes,async({company,profile})=>{
  const on=(await companyEngine(company))?.on(profile);
  if(!on) return;
  try {
   const section=await on.souls.removeSection({profile});
   if(section.state==='written') done.sections++;
   else if(section.state==='missing') done.missing++;
   else if(section.state!=='unchanged') console.error('Profile section not removed:',profile,section.cause??section.state);
   if(!isMainAgentProfile(profile)) return;
   const copy=await on.plugin.removeCopy();
   if(copy.state==='removed') done.copies++;
   else if(copy.state!=='absent') console.error('Main Agent plugin copy not removed:',profile,copy.state);
   const line=await on.plugin.removeLine();
   if(line.state==='removed') done.lines++;
   else if(line.state!=='absent'&&line.state!=='missing') console.error('Main Agent plugin line not removed:',profile,line.state);
  } catch(failure) { console.error('Profile cleanup:',profile,failure?.message||'unknown error'); }
 });
 return done;
}
