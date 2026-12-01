import { companyEngine } from './engine/handle.mjs';
import { sharedSkillNames } from './shared-skills.mjs';

// #1074 (spec #1054, vault decision 0094): the previous release made a profile in one loop and pointed it at the
// Company's shared Skills folder, with its lock on the Company knowledge, in another; this release writes both when a
// profile is made and never again (#1057). A profile caught between the two when the update stopped that release is
// shared here, once: the update's cutover listed the profiles that release's own record left unshared
// (unshared_profile_work), and the worker's first start adds the line beside the folders the profile reads already,
// places its lock on each of the Company's locked shared Skills (#1155), then records the profile
// (record_profile_shared). A recorded profile is never listed again, so a later start does nothing and a line an
// Administrator removes afterwards in the Engine's own dashboard stays removed. A profile the Engine no longer holds is
// recorded too: there is nothing to share.
// Pending, and tried again a minute later by the worker: the list before the cutover has taken it, a Company whose shared
// space is not made yet, an Engine that does not answer, and a write or record refused.

const page=1000;
// The work function's answer before the update's cutover has taken the list (object_not_in_prerequisite_state).
const notListed='55000';

/** @param {any} db the worker's service client @returns {Promise<{shared:number,missing:number,pending:number}>} */
export async function finishProfileShares(db) {
 const done={shared:0,missing:0,pending:0};
 // PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): the whole list is read a page at a time, in its
 // fixed order, before any profile is recorded, so a recorded one never shifts a page.
 const work=[];
 for(let from=0;;from+=page) {
  const {data,error}=await db.rpc('unshared_profile_work').range(from,from+page-1);
  // The update's cutover runs once this release's app answers, so the first try may come before it.
  if(error?.code===notListed) { done.pending++; return done; }
  if(error) throw new Error(error.message);
  work.push(...(data||[]));
  if((data||[]).length<page) break;
 }
 for(const row of work) {
  try {
   if(!row.folder) { done.pending++; continue; }
   const skills=(await companyEngine(row.company_id))?.on(row.profile)?.skills;
   if(!skills) { done.pending++; continue; }
   const shared=await skills.shareFolder({profile:row.profile,folder:row.folder,skills:sharedSkillNames});
   if(shared.state!=='shared'&&shared.state!=='missing') { done.pending++; console.error('Profile not shared:',row.profile,shared.state); continue; }
   const {error:unrecorded}=await db.rpc('record_profile_shared',{engine_profile:row.profile});
   if(unrecorded) { done.pending++; console.error('Profile share not recorded:',row.profile,unrecorded.message); continue; }
   done[shared.state]++;
  } catch(failure) { done.pending++; console.error('Profile share:',row.profile,failure?.message||'unknown error'); }
 }
 return done;
}
