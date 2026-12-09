import { isAgentProfile, isMainAgentProfile } from './agent-toolsets.mjs';

// Every profile of every Company that gtmworks wrote into its Engine, each once, by Company. The listing is the worker's
// own granted RPC (`engine_tools_due`, granted to service_role): the worker cannot select `company_profiles` directly
// (its table privileges are revoked), and the main Agent's row names its Company's `co-` profile, so that profile is here
// too. The RPC answers at most 500 profiles; an install with more would need a paged listing.
// shortcut: 500 profiles per pass, a later start covers the rest if an install ever has more.
/** @param {any} db @returns {Promise<{company:string,profile:string}[]>} */
export async function engineProfiles(db) {
 const {data,error}=await db.rpc('engine_tools_due');
 if(error) throw new Error(error.message);
 const seen=new Set();
 return (data||[]).flatMap(({company_id:company,profile})=>{
  const key=`${company}:${profile}`;
  if(typeof company!=='string'||typeof profile!=='string'||!(isMainAgentProfile(profile)||isAgentProfile(profile))||seen.has(key)) return [];
  seen.add(key); return [{company,profile}];
 });
}

// The name gtmworks keeps for each Agent on its own Engine profile, by profile (#2391). The install's pass over Agents
// writes one to a profile that shows no Engine name, which the team tools find an Agent by. It is the worker's own granted
// RPC (`engine_agent_names`, granted to service_role): the worker cannot read `hermes_agents.name` itself. Answers only a
// profile with a name, so nothing is written from a row a read could not parse; at most 500, a later start covers the
// rest.
// shortcut: 500 names per pass, a later start covers the rest if an install ever has more.
/** @param {any} db @returns {Promise<Map<string,string>>} */
export async function engineAgentNames(db) {
 const {data,error}=await db.rpc('engine_agent_names');
 if(error) throw new Error(error.message);
 return new Map((data||[]).flatMap(({profile,name})=>typeof profile==='string'&&typeof name==='string'&&name.trim()?[[profile,name]]:[]));
}
