import { isAgentProfile, isMainAgentProfile } from './agent-toolsets.mjs';

// Every profile of every Company that gtmworks wrote into its Engine, each once, by Company, with the name gtmworks keeps
// for the Agent on it (#2391). The listing is the worker's own granted RPC (`engine_tools_due`, granted to service_role):
// the worker cannot select `hermes_agents` or `company_profiles` directly (their table privileges are revoked or partial),
// and the main Agent's row names its Company's `co-` profile, so that profile is here too. The RPC answers at most 500
// profiles; an install with more would need a paged listing.
// shortcut: 500 profiles per pass, a later start covers the rest if an install ever has more.
/** @param {any} db @returns {Promise<{company:string,profile:string,name:string}[]>} */
export async function engineProfiles(db) {
 const {data,error}=await db.rpc('engine_tools_due');
 if(error) throw new Error(error.message);
 const seen=new Set();
 return (data||[]).flatMap(({company_id:company,profile,name})=>{
  const key=`${company}:${profile}`;
  if(typeof company!=='string'||typeof profile!=='string'||!(isMainAgentProfile(profile)||isAgentProfile(profile))||seen.has(key)) return [];
  seen.add(key); return [{company,profile,name:typeof name==='string'?name:''}];
 });
}
