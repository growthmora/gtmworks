import { isOlder, markOlder } from './older-plugin.mjs';
import { engineRequest } from './transport.mjs';
import { boundedJson, manage, query, reachable } from './wire.mjs';

// A Routine that starts when other Agents' Routines finish (#5424, ADR 0099). gtmworks's plugin keeps which ones in the waiting
// Agent's own profile, starts it and tells its Run what they answered (gtmworks-plugin/routine_after.py); the job itself holds
// only the name of the plugin's own file in its `script`. An Administrator sets it in the Routine's settings (#5426,
// lib/routine-after.mjs), by the plugin's rules (gtmworks-plugin/after_choice.py), or asks the main Agent to.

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
  profile:words(one.profile),id:words(one.job),agent:words(one.agent),name:words(one.name),state:one.state,at:time(one.at),goodAt:time(one.good),removed:one.removed===true})),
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

/** The rules a choice may break, as the plugin names them. */
const rules=['loop','schedule','script','page','look','own_webhook','webhook','most','gone'];
/** The choice set (`sources`), asked about only (`check`), or taken off (`sources: null`). `lost` when no answer came, so whether it
 * was is not known. @param {any} connection @param {{id:string,sources:{profile:string,id:string}[]|null,check?:boolean}} change
 * @returns {Promise<{state:'done'|'lost'|'older'|'missing'|'failed'}|{state:'ruled',why:string}>} */
export async function writeStarts(connection,{id,sources,check=false}) {
 if(!reachable(connection)) return {state:'lost'};
 const path=`/gtmworks/routine-after/${sources?'on':'off'}`;
 try {
  const response=await engineRequest(connection,{path,method:'POST',body:{profile:connection.profile,job:id,...(sources?{after:sources.map(one=>({profile:one.profile,job:one.id})),check}:{})}});
  const result=/** @type {any} */(await boundedJson(response));
  if(isOlder(await markOlder(connection,path,response,result))) return {state:'older'};
  if(response.status>=500) return {state:'lost'};
  if(result?.state==='refused'&&rules.includes(result.why)) return {state:'ruled',why:result.why};
  return {state:result?.state===(sources?'on':'off')?'done':result?.state==='missing'?'missing':'failed'};
 } catch { return {state:'lost'}; }
}
/** @param {{profile?:string,id?:string}} one */
export const sourceKey=one=>`${one.profile} ${one.id}`;
/** Whether a Routine starts after just these. @param {import('../engine.mjs').RoutineStarts|null|undefined} held @param {{profile:string,id:string}[]|null} sources */
export const holdsStarts=(held,sources)=>{
 if(!sources) return !held;
 if(held?.state!=='found') return false;
 const has=new Set(held.sources.map(sourceKey));
 return has.size===sources.length&&sources.every(one=>has.has(sourceKey(one)));
};
