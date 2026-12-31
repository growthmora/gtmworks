/** What the database's functions tell a Member of the Agents, for the screens of a chat: who sees one (none for an Agent they do
 * not see), their profiles, faces and keys. @param {{rows:Record<string,any[]>,profile:string}} place what `companyAsked` returns */
export function agentFunctions({rows,profile}) {
 const of=(/** @type {string} */ at,/** @type {string|null} */ person)=>rows.members.some(row=>row.company_id===at&&row.person_id===person);
 return {
  agent_audience:(/** @type {any} */ {c,agent},/** @type {string|null} */ person)=>of(c,person)&&rows.hermes_agents.some(row=>row.id===agent&&row.company_id===c)?[{others:true,everyone:true}]:[],
  company_engine_target:(/** @type {any} */ {c},/** @type {string|null} */ person)=>of(c,person)?[{profile,profiles:[profile]}]:[],
  agent_face_states:()=>[],ready_role_looks:()=>[],company_key_profiles:()=>[{profile,kind:'space',agent:null,name:null}],
 };
}
