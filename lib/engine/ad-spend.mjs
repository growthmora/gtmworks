import { amountsOf, askApp, spanOf } from './app-read.mjs';

// What a Company spent on ads and which ad accounts are its own (#4198), from its Meta Ads app
// (gtmworks-plugin/ad_spend.py), read as app-read.mjs says.

/** @typedef {import('./app-read.mjs').Amount} Amount */
/** @typedef {{since:string,until:string}&({state:'read',at:number,spend:Amount[]}|{state:'unread'})} SpendPeriod */
/** @typedef {{state:'no_app'|'pick'|'unread'}|{state:'read',current:SpendPeriod,previous:SpendPeriod}} AdSpend */
/** @typedef {{id:string,name:string,business:string,currency:string,usable:boolean,reason:string|null}} AdAccount */
/** @typedef {{state:'no_app'|'unread'}|{state:'read',partial:boolean,accounts:AdAccount[],picked:string[]}} AdAccounts */

const unread=()=>/** @type {{state:'unread'}} */({state:'unread'});
/** @param {any} one @returns {SpendPeriod|null} */
const periodOf=one=>{
 const span=spanOf(one); if(!span) return null;
 const spend=one.state==='read'&&Number.isFinite(one.at)?amountsOf(one.spend):null;
 return spend?.length?{...span,state:'read',at:one.at,spend}:{...span,state:'unread'};
};

/** @param {any} connection @param {{profiles:string[],days:7|30,fresh?:boolean}} asked @returns {Promise<AdSpend>} */
export async function readAdSpend(connection,{profiles,days,fresh=false}) {
 const said=await askApp(connection,'/gtmworks/ad-spend',{profiles,days,fresh});
 if(said?.state==='no_app'||said?.state==='pick') return {state:said.state};
 const current=periodOf(said?.current),previous=periodOf(said?.previous);
 if(said?.state!=='read'||!current||!previous) return unread();
 return {state:'read',current,previous};
}
/** @param {any} connection @param {{profiles:string[]}} asked @returns {Promise<AdAccounts>} */
export async function readAdAccounts(connection,{profiles}) {
 const said=await askApp(connection,'/gtmworks/ad-accounts',{profiles});
 if(said?.state==='no_app') return {state:'no_app'};
 if(said?.state!=='read'||!Array.isArray(said.accounts)||!Array.isArray(said.picked)) return unread();
 return {state:'read',partial:said.partial===true,picked:said.picked.filter((/** @type {unknown} */ id)=>typeof id==='string'),accounts:said.accounts.map((/** @type {any} */ one)=>({
  id:String(one.id),name:String(one.name),business:String(one.business??''),currency:String(one.currency),usable:one.usable===true,reason:typeof one.reason==='string'?one.reason:null}))};
}
/** The Company's accounts replaced by these; `unknown` when one can neither be read now nor was picked before.
 * @param {any} connection @param {{profiles:string[],accounts:string[]}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'}>} */
export async function pickAdAccounts(connection,{profiles,accounts}) {
 const said=await askApp(connection,'/gtmworks/ad-accounts/pick',{profiles,accounts});
 return ['saved','unknown','no_app'].includes(said?.state)?{state:said.state}:unread();
}
