import { manage, reachable, refusal } from './wire.mjs';
import { isOlder } from './older-plugin.mjs';

// What is paused of a Company's Agents (#5938, ADR 0105), as gtmworks's plugin keeps it beside Hermes's own stop
// (gtmworks-plugin/pause.py), on the main Agent's profile: the whole team, or Agents by their profiles.

/** @typedef {{id:string,scope:string,person:string|null,reason:string,at:number}} Standing a Pause that stands; no person: the main Agent pressed it by itself */
/** @typedef {{seq:number,id:string,act:'pause'|'lift',scope:string,person:string|null,reason:string,at:number}} Said one press or lift */
/** @typedef {{state:'found',changed:boolean,now:number,last:number,standing:Standing[],said:Said[]}|{state:'older'|'missing'|'refused'|'unreachable'}} Pauses */

const one=(/** @type {any} */ row)=>({id:String(row.id),scope:String(row.scope),person:typeof row.person==='string'?row.person:null,
 reason:typeof row.reason==='string'?row.reason:'',at:Number(row.at)||0});
/** @param {any} connection @param {number} after @param {any} [body] @returns {Promise<Pauses>} */
async function ask(connection,after,body) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/pause?profile=${encodeURIComponent(connection.profile)}&after=${after}`,body?{method:'POST',body}:{});
  if(response.status===404) return {state:isOlder(response)?'older':'missing'};
  if(!response.ok||!Array.isArray(result?.standing)||!Array.isArray(result.said)) return {state:/** @type {any} */(refusal(response))};
  return {state:'found',changed:result.changed===true,now:Number(result.now),last:Number(result.last)||0,standing:result.standing.map(one),
   said:result.said.map((/** @type {any} */ row)=>({...one(row),seq:Number(row.seq),act:row.act==='lift'?'lift':'pause'}))};
 } catch { return {state:'unreachable'}; }
}

/** @param {any} connection @param {number} [after] the last press or lift known: those after it are told */
export const readPauses=(connection,after=0)=>ask(connection,after);
/** A person's press or lift. @param {any} connection @param {{act:'pause'|'lift',scope:string,person:string,reason?:string}} pressed */
export const pressPause=(connection,{act,scope,person,reason=''})=>ask(connection,0,{act,scope,person,reason});
