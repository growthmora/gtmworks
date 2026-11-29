import { isAgentProfile, isMainAgentProfile } from './agent-toolsets.mjs';

// Every profile of every Company that gtmworks wrote into its Engine, each once, by Company: its main Agent's
// (company_profiles) and each Agent's own (hermes_agents). The listing reads every Company on purpose: a Company's own
// Engine answers its rows (lib/company-engine.mjs), never another's. A shared space (cs-) is not here: nothing of
// gtmworks's is written in one.
/** @param {any} db @returns {Promise<{company:string,profile:string}[]>} */
export async function engineProfiles(db) {
 const [agents,companies]=await Promise.all([db.from('hermes_agents').select('company_id,profile'),db.from('company_profiles').select('company_id,profile')]);
 for(const read of [agents,companies]) if(read.error) throw new Error(read.error.message);
 const seen=new Set();
 return [...agents.data||[],...companies.data||[]].flatMap(({company_id:company,profile})=>{
  const key=`${company}:${profile}`;
  if(typeof company!=='string'||typeof profile!=='string'||!(isMainAgentProfile(profile)||isAgentProfile(profile))||seen.has(key)) return [];
  seen.add(key); return [{company,profile}];
 });
}
