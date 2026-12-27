import { isPrint } from '../routine-print.mjs';
import { manage, query, refusal } from './wire.mjs';

// What each of an Agent's Routines runs, as one print (#5427, ADR 0100): gtmworks's plugin makes it from the Engine's own job
// (gtmworks-plugin/routine_prints.py), and a standing permission holds for a Routine whose print is the one an Administrator allowed.
/** @param {any} connection @returns {Promise<{state:'found',prints:Map<string,string>}|{state:string,prints:null}>} */
export async function readRoutinePrints(connection) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/routine-prints${query(connection.profile)}`);
  if(!response.ok) return {state:refusal(response),prints:null};
  if(!Array.isArray(result?.prints)) return {state:'failed',prints:null};
  return {state:'found',prints:new Map(result.prints.filter((/** @type {any} */ row)=>typeof row?.job==='string'&&isPrint(row.print)).map((/** @type {any} */ row)=>[row.job,row.print]))};
 } catch { return {state:'unreachable',prints:null}; }
}
