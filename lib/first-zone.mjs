import { companyProfile } from './agent-toolsets.mjs';
import { companyEngine } from './engine/handle.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { knownZone } from './time-zone.mjs';

// A new Company's days are its own from the start (#4341): its main Agent's profile is given the time zone of the browser
// that made it. That profile is made later, by the worker, once the Company's Engine answers, so the zone is held on the
// Company's row (companies.first_zone) until then and cleared once the profile holds one: from then on it is Hermes's
// alone, the `timezone` of the profile's config, which an Administrator changes in the Agent's settings.

/** Holds the zone the making form named. One that is not known, or could not be held, never stops a Company from being made:
 * its days are then its reader's (gtmworks-plugin/app_read.py `now`) until someone sets one.
 * @param {any} admin a service-role client @param {{slug:string,zone:unknown}} made */
export async function holdFirstZone(admin,{slug,zone}) {
 const first_zone=knownZone(zone); if(!first_zone) return;
 const {error}=await admin.from('companies').update({first_zone}).eq('slug',slug);
 if(error) logActionFailure('first_zone_hold',error);
}

/** Gives each held zone to its Company's main profile, once that is made: until then the read of it finds nothing,
 * and a later pass asks again. A zone set meanwhile stays, and one the Engine does
 * not list is left out. The held one is cleared only by a pass that reads a zone on the profile, or has none to give it.
 * @param {any} db a service-role client */
export async function giveFirstZones(db) {
 const {data:held,error}=await db.from('companies').select('id,first_zone').not('first_zone','is',null);
 if(error) throw new Error(error.message);
 for(const {id,first_zone:zone} of held||[]) {
  try {
   const config=(await companyEngine(id))?.on(companyProfile(id))?.config;
   if(!config) continue;
   const [saved,offered]=await Promise.all([config.readSaved(),config.schema()]);
   if(saved.state!=='found'||offered.state!=='found') continue;
   if(!saved.config.timezone&&offered.schema.fields.timezone?.options?.includes(zone)) {
    const written=await config.write({timezone:zone});
    if(written.state!=='written') throw new Error(`the Engine did not take it (${written.state})`);
    continue;
   }
   const {error:kept}=await db.from('companies').update({first_zone:null}).eq('id',id);
   if(kept) throw new Error(kept.message);
  } catch(failure) { console.error('First time zone not given:',id,/** @type {any} */(failure)?.message||'unknown error'); }
 }
}
