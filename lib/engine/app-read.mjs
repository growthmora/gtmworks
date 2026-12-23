import { engineRequest } from './transport.mjs';
import { boundedJson, reachable } from './wire.mjs';
import { isOlder, markOlder } from './older-plugin.mjs';

// What Numbers reads from a Company's connected Apps (#4198, #4199), through gtmworks's plugin on the gateway's own
// listener, whose process holds the Apps' connections (gtmworks-plugin/app_read.py, docs/engine-probes/app-read.md). The
// plugin keeps what an Administrator chose and the last readings; nothing of them is kept here. `connection` is the
// Company's main profile; the body names its own profiles, whose sign-ins alone the plugin may read through,
// and may name `zone`, the reader's time zone, whose days are the Company's while that main profile has none set (#4341).

// The plugin gives one read 50 s (app_read.py SECONDS), so its answer comes before this ends.
const deadline=60000;
/** @typedef {{currency:string,value:string}} Amount */

// An App's read waits on its vendor, so it takes none of the listener's places (transport.mjs `apart`, #3266).
/** @param {any} connection @param {string} path @param {object} body @returns {Promise<any>} the plugin's answer, `{state:'older'}` from an Engine whose plugin has no such read yet (#4491), or null when it gave none */
export async function askApp(connection,path,body) {
 if(!reachable(connection)) return null;
 try {
  const response=await engineRequest(connection,{path,method:'POST',body:{company:connection.profile,...body},deadline,apart:true});
  const result=await boundedJson(response);
  if(isOlder(await markOlder(connection,path,response,result))) return {state:'older'};
  return response.ok&&result&&typeof result==='object'?result:null;
 } catch { return null; }
}
const day=/^\d{4}-\d{2}-\d{2}$/;
/** The whole days a period names, or null. @param {any} one @returns {{since:string,until:string}|null} */
export const spanOf=one=>one&&day.test(one.since)&&day.test(one.until)?{since:one.since,until:one.until}:null;
/** One amount a currency, or null when any of it is no amount. @param {any} sums @returns {Amount[]|null} */
export const amountsOf=sums=>Array.isArray(sums)&&sums.every(sum=>/^[A-Z]{3}$/.test(sum?.currency)&&typeof sum.value==='string'&&/^-?\d+(\.\d+)?$/.test(sum.value))
 ?sums.map(({currency,value})=>({currency,value})):null;
