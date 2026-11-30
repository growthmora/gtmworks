import { companyEngine, seenAgents } from './engine/handle.mjs';

// The Agents the reader sees whose Engine profile is gone (#1058): one read of the Engine's own profile list for the
// page that draws them, never a loop that looks for one. A profile the Engine lost is not made again; the read says
// which Agents are missing, and the page and the list say so with what a person may do about it. An Engine or database
// that does not answer says nothing is missing, so a missed read never marks a working Agent.
/** @param {any} db the reader's session @param {{company:string}} request
 * @returns {Promise<{state:'found',missing:string[]}|{state:'unread',missing:[]}>} */
export async function readAgentPresence(db,{company}) {
 try {
  const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company)]);
  if(!seen||!engine) return {state:'unread',missing:[]};
  const listed=await engine.agents.list();
  if(listed.state!=='found') return {state:'unread',missing:[]};
  const names=new Set(listed.names);
  return {state:'found',missing:seen.filter(row=>typeof row.profile==='string'&&!names.has(row.profile)).map(row=>row.agent)};
 } catch { return {state:'unread',missing:[]}; }
}
