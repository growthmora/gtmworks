import { gateHeaders } from '../addons/plan-board/contract.mjs';

// Company-wide AI for the Plan board's Agent routes (#3704, Settings › Company). A person's own request through the gate
// carries the Company's switch with the rest of what the gate knows (lib/plan-board-gate.mjs); an Agent's tool request
// (lib/plan-board-agent.mjs, lib/plan-board-member-agent.mjs) comes from the Engine with a grant instead, so the switch is
// asked of the database here, with the grant's Company, and passed on in the same header: `off` when the Company turned AI
// off, nothing otherwise. Only a plain "no" is off: an answer that did not come leaves AI as it was (a database that cannot
// answer fails the grant's own read first), as the gate does.
/** @param {{rpc:(name:string,args:object)=>PromiseLike<{data:unknown,error:unknown}>}} db @param {string} company */
export async function companyAiHeaders(db,company) {
 try {
  const {data,error}=await db.rpc('company_ai_on',{c:company});
  return !error&&data===false?{[gateHeaders.companyAi]:'off'}:{};
 } catch { return {}; }
}
