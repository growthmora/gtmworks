import { engineRequest } from './transport.mjs';
import { boundedJson, reachable } from './wire.mjs';

// What a Company spent on ads and which ad accounts are its own (#4198), through gtmworks's plugin on the gateway's own
// listener, whose process holds the Apps' connections (gtmworks-plugin/ad_spend.py, docs/engine-probes/app-read.md). The
// plugin keeps the picked accounts and the last readings; nothing of them is kept here. `connection` is the Company's main
// profile and `profiles` its own profiles, whose sign-ins alone the plugin may read through.

// The plugin gives one read 50 s (ad_spend.py SECONDS), so its answer comes before this ends.
const deadline=60000;
/** @typedef {{currency:string,value:string}} Amount */
/** @typedef {{since:string,until:string}&({state:'read',at:number,spend:Amount[]}|{state:'unread'})} SpendPeriod */
/** @typedef {{state:'no_app'|'pick'|'unread'}|{state:'read',accounts:number,current:SpendPeriod,previous:SpendPeriod}} AdSpend */
/** @typedef {{id:string,name:string,business:string,currency:string,usable:boolean,reason:string|null}} AdAccount */
/** @typedef {{state:'no_app'|'unread'}|{state:'read',accounts:AdAccount[],picked:string[]}} AdAccounts */

const unread=()=>/** @type {{state:'unread'}} */({state:'unread'});
// An App's read waits on its vendor, so it takes none of the listener's places (transport.mjs `apart`, #3266).
/** @param {any} connection @param {string} path @param {object} body @returns {Promise<any>} */
async function ask(connection,path,body) {
 if(!reachable(connection)) return null;
 try {
  const response=await engineRequest(connection,{path,method:'POST',body:{company:connection.profile,...body},deadline,apart:true});
  const result=await boundedJson(response);
  return response.ok&&result&&typeof result==='object'?result:null;
 } catch { return null; }
}
const day=/^\d{4}-\d{2}-\d{2}$/;
/** @param {any} one @returns {SpendPeriod|null} */
const periodOf=one=>{
 if(!one||!day.test(one.since)||!day.test(one.until)) return null;
 const {since,until}=one;
 const amounts=one.state==='read'&&Number.isFinite(one.at)&&Array.isArray(one.spend)&&one.spend.length&&one.spend.every((/** @type {any} */ sum)=>/^[A-Z]{3}$/.test(sum?.currency)&&typeof sum.value==='string'&&/^\d+(\.\d+)?$/.test(sum.value));
 return amounts?{since,until,state:'read',at:one.at,spend:one.spend.map((/** @type {any} */ sum)=>({currency:sum.currency,value:sum.value}))}:{since,until,state:'unread'};
};

/** @param {any} connection @param {{profiles:string[],days:7|30,fresh?:boolean}} asked @returns {Promise<AdSpend>} */
export async function readAdSpend(connection,{profiles,days,fresh=false}) {
 const said=await ask(connection,'/gtmworks/ad-spend',{profiles,days,fresh});
 if(said?.state==='no_app'||said?.state==='pick') return {state:said.state};
 const current=periodOf(said?.current),previous=periodOf(said?.previous);
 if(said?.state!=='read'||!current||!previous) return unread();
 return {state:'read',accounts:Number(said.accounts)||0,current,previous};
}
/** @param {any} connection @param {{profiles:string[]}} asked @returns {Promise<AdAccounts>} */
export async function readAdAccounts(connection,{profiles}) {
 const said=await ask(connection,'/gtmworks/ad-accounts',{profiles});
 if(said?.state==='no_app') return {state:'no_app'};
 if(said?.state!=='read'||!Array.isArray(said.accounts)||!Array.isArray(said.picked)) return unread();
 return {state:'read',picked:said.picked.filter((/** @type {unknown} */ id)=>typeof id==='string'),accounts:said.accounts.map((/** @type {any} */ one)=>({
  id:String(one.id),name:String(one.name),business:String(one.business??''),currency:String(one.currency),usable:one.usable===true,reason:typeof one.reason==='string'?one.reason:null}))};
}
/** The Company's accounts replaced by these; `unknown` when one is not an account the App lists and lets be read.
 * @param {any} connection @param {{profiles:string[],accounts:string[]}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'}>} */
export async function pickAdAccounts(connection,{profiles,accounts}) {
 const said=await ask(connection,'/gtmworks/ad-accounts/pick',{profiles,accounts});
 return ['saved','unknown','no_app'].includes(said?.state)?{state:said.state}:unread();
}
