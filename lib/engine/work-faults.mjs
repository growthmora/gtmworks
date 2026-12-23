import { engineRequest } from './transport.mjs';
import { boundedJson, reachable } from './wire.mjs';

// What stands failed in a Company's Agents now (#4440), through gtmworks's plugin on the gateway's own listener, whose
// process holds the Apps' connections (gtmworks-plugin/work_faults.py): the state of each App switched on, each Routine
// whose last run did not end well with why, and each outside request (#4203) whose Run failed. One call reads every profile
// named. Why is one of two words, an AI account's failure or another; no error's text, no event and no sender's id comes.

/** @typedef {{app:string,state:'connected'|'down'|'waiting'|'unknown'}} AppRow `waiting`: nobody has signed in to it yet */
/** @typedef {{cause:'account'|'other',at:number|null,providers:string[]}} Why `at` in seconds; the providers it ran on */
/** @typedef {Why&{id:string,stopped:boolean,quiet:boolean}} RoutineRow `stopped`: a person stopped the run; `quiet`: its last
 * run was a look at an App that ended well, and the run before it may have failed */
/** @typedef {Why&{id:string,webhook:string,state:'failed'|'going'|'done'}} RequestRow */
/** @typedef {{served:boolean,apps:AppRow[]|null,routines:RoutineRow[]|null,requests:RequestRow[]|null}} ProfileFaults
 * `served`: the gateway runs it. A part that could not be read is null. */

// The plugin asks each App not heard from for a while whether it is there, all at once, for 10 s at most.
const deadline=60000;
const ids=/^[A-Za-z0-9._:-]{1,128}$/, request=/^[0-9a-f]{32}$/, webhook=/^[a-z0-9][a-z0-9_-]{0,63}$/;
/** @param {any} row @returns {Why} */
const why=row=>({cause:row.cause==='account'?'account':'other',at:typeof row.at==='number'&&Number.isFinite(row.at)?row.at:null,
 providers:Array.isArray(row.providers)?row.providers.filter((/** @type {unknown} */ one)=>typeof one==='string'):[]});
/** @param {any} rows @param {(row:any)=>boolean} known @param {(row:any)=>any} of */
const listOf=(rows,known,of)=>Array.isArray(rows)?rows.filter(row=>row&&typeof row==='object'&&known(row)).map(of):null;
/** @param {any} told @returns {ProfileFaults|null} */
const profileOf=told=>told&&typeof told==='object'?{served:told.served===true,
 apps:listOf(told.apps,row=>typeof row.app==='string'&&['connected','down','waiting','unknown'].includes(row.state),row=>({app:row.app,state:row.state})),
 routines:listOf(told.routines,row=>ids.test(row.id),row=>({id:row.id,stopped:row.stopped===true,quiet:row.quiet===true,...why(row)})),
 requests:listOf(told.requests,row=>request.test(row.id)&&webhook.test(row.webhook)&&['failed','going','done'].includes(row.state),
  row=>({id:row.id,webhook:row.webhook,state:row.state,...why(row)}))}:null;

/** What stands failed in each profile, null for one the Engine did not tell of; null when it did not answer. `asked` names
 * the profiles, each with its requests whose end is waited for. @param {any} connection @param {Record<string,string[]>} asked
 * @returns {Promise<Record<string,ProfileFaults|null>|null>} */
export async function readWorkFaults(connection,asked) {
 if(!reachable(connection)) return null;
 try {
  const response=await engineRequest(connection,{path:'/gtmworks/work-faults',method:'POST',body:{profiles:asked},deadline,apart:true});
  const result=await boundedJson(response);
  if(!response.ok||!result?.profiles||typeof result.profiles!=='object') return null;
  return Object.fromEntries(Object.keys(asked).map(profile=>[profile,Object.hasOwn(result.profiles,profile)?profileOf(result.profiles[profile]):null]));
 } catch { return null; }
}
