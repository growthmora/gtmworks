import { isOlder } from './older-plugin.mjs';
import { manage, query } from './wire.mjs';

// A Routine that starts when other Agents' Routines finish (#5424, ADR 0099). gtmworks's plugin keeps which ones in the waiting
// Agent's own profile, starts it and tells its Run what they answered (gtmworks-plugin/routine_after.py); the job itself holds
// only the name of the plugin's own file in its `script`. The main Agent sets it for an Administrator; here it is only read.

/** The plugin's own file for one job. @param {string} id */
export const afterScript=id=>`gtmworks-after-${id}.py`;
const states=['done','running','failed','not_run','paused','ended','gone','not_today','webhook'];
/** @param {unknown} value */
const time=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?new Date(value*1000).toISOString():null;
/** @param {unknown} value */
const words=value=>typeof value==='string'?value.slice(0,300):'';
/** @param {any} row @returns {import('../engine.mjs').RoutineStarts} */
const heldStarts=row=>!Array.isArray(row.sources)?{state:'unread'}:{state:'found',
 sources:row.sources.filter((/** @type {any} */ one)=>one&&typeof one==='object'&&states.includes(one.state)).map((/** @type {any} */ one)=>({
  profile:words(one.profile),agent:words(one.agent),name:words(one.name),state:one.state,at:time(one.at),goodAt:time(one.good),removed:one.removed===true})),
 slept:row.slept===true,ranAt:time(row.ran_at),ranAs:typeof row.ran_as==='string'?row.ran_as:null};
/** What the profile's Routines start after, by their job; `older` when the running plugin cannot say it yet, null when it
 * cannot be read. @param {any} connection @returns {Promise<Map<string,import('../engine.mjs').RoutineStarts>|'older'|null>} */
export async function readStarts(connection) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/routine-after${query(connection.profile)}`);
  if(isOlder(response)) return 'older';
  return response.ok&&Array.isArray(result?.after)?new Map(result.after.filter((/** @type {any} */ row)=>typeof row?.job==='string').map((/** @type {any} */ row)=>[row.job,heldStarts(row)])):null;
 } catch { return null; }
}
