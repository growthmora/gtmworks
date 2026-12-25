import { amountsOf, askApp, spanOf } from './app-read.mjs';

// What a Company spent on ads and which ad accounts are its own (#4198), from its Meta Ads app
// (gtmworks-plugin/ad_spend.py), read as app-read.mjs says.

/** @typedef {import('./app-read.mjs').Amount} Amount */
/** @typedef {{since:string,until:string}&({state:'read',at:number,spend:Amount[]}|{state:'unread'})} SpendPeriod */
/** @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',current:SpendPeriod,previous:SpendPeriod}} AdSpend */
/** The spend of the campaigns of each name with their ids (#5160; none from an Engine whose plugin gives none), and what the accounts
 * spent beyond the campaigns the App lists (#4200).
 * @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',since:string,until:string,at:number,rows:{campaign:string,ids:string[],spend:Amount[]}[],other:Amount[]}} AdCampaigns */
/** @typedef {{id:string,name:string,currency:string,value:string}} Ad */
/** @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',since:string,until:string,at:number,ads:Ad[],other:Amount[]}} CampaignAds */
/** @typedef {{id:string,name:string,business:string,currency:string,usable:boolean,reason:string|null}} AdAccount */
/** @typedef {{state:'no_app'|'unread'|'older'}|{state:'read',partial:boolean,accounts:AdAccount[],picked:string[]}} AdAccounts */

const unread=()=>/** @type {{state:'unread'}} */({state:'unread'});
/** @param {any} one @returns {SpendPeriod|null} */
const periodOf=one=>{
 const span=spanOf(one); if(!span) return null;
 const spend=one.state==='read'&&Number.isFinite(one.at)?amountsOf(one.spend):null;
 return spend?.length?{...span,state:'read',at:one.at,spend}:{...span,state:'unread'};
};

/** @param {any} connection @param {{profiles:string[],days:7|30,fresh?:boolean,zone?:string}} asked @returns {Promise<AdSpend>} */
export async function readAdSpend(connection,{profiles,days,fresh=false,zone}) {
 const said=await askApp(connection,'/gtmworks/ad-spend',{profiles,days,fresh,zone});
 if(['no_app','pick','older'].includes(said?.state)) return {state:said.state};
 const current=periodOf(said?.current),previous=periodOf(said?.previous);
 if(said?.state!=='read'||!current||!previous) return unread();
 return {state:'read',current,previous};
}
/** The answer's days, when it was read and what its parts leave out, or null when any of it is not there. @param {any} said */
const partsOf=said=>{ const span=spanOf(said),other=amountsOf(said?.other); return said?.state==='read'&&span&&other&&Number.isFinite(said.at)?{state:/** @type {const} */('read'),...span,at:Number(said.at),other}:null; };
/** @param {any} connection @param {{profiles:string[],days:7|30,zone?:string}} asked @returns {Promise<AdCampaigns>} */
export async function readAdCampaigns(connection,{profiles,days,zone}) {
 const said=await askApp(connection,'/gtmworks/ad-campaigns',{profiles,days,zone});
 if(['no_app','pick','older'].includes(said?.state)) return {state:said.state};
 const parts=partsOf(said);
 if(!parts||!Array.isArray(said.rows)||!said.rows.every((/** @type {any} */ row)=>typeof row?.campaign==='string'&&amountsOf(row.spend)?.length)) return unread();
 return {...parts,rows:said.rows.map((/** @type {any} */ row)=>({campaign:row.campaign,ids:Array.isArray(row.ids)?row.ids.map(String):[],spend:amountsOf(row.spend)}))};
}
/** The ads of the campaigns of one name. @param {any} connection @param {{profiles:string[],days:7|30,campaign:string,zone?:string}} asked @returns {Promise<CampaignAds>} */
export async function readCampaignAds(connection,{profiles,days,campaign,zone}) {
 const said=await askApp(connection,'/gtmworks/ad-campaigns/ads',{profiles,days,campaign,zone});
 if(['no_app','pick','older'].includes(said?.state)) return {state:said.state};
 const parts=partsOf(said);
 if(!parts||!Array.isArray(said.ads)||!amountsOf(said.ads)||!said.ads.every((/** @type {any} */ ad)=>typeof ad.id==='string'&&typeof ad.name==='string')) return unread();
 return {...parts,ads:said.ads.map((/** @type {any} */ {id,name,currency,value})=>({id,name,currency,value}))};
}
/** @param {any} connection @param {{profiles:string[]}} asked @returns {Promise<AdAccounts>} */
export async function readAdAccounts(connection,{profiles}) {
 const said=await askApp(connection,'/gtmworks/ad-accounts',{profiles});
 if(['no_app','older'].includes(said?.state)) return {state:said.state};
 if(said?.state!=='read'||!Array.isArray(said.accounts)||!Array.isArray(said.picked)) return unread();
 return {state:'read',partial:said.partial===true,picked:said.picked.filter((/** @type {unknown} */ id)=>typeof id==='string'),accounts:said.accounts.map((/** @type {any} */ one)=>({
  id:String(one.id),name:String(one.name),business:String(one.business??''),currency:String(one.currency),usable:one.usable===true,reason:typeof one.reason==='string'?one.reason:null}))};
}
/** The Company's accounts changed from those its writer was shown as picked (`was`) to these; another person's change of another account
 * stays. `unknown` when one can neither be read now nor was picked before.
 * @param {any} connection @param {{profiles:string[],accounts:string[],was?:string[]}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'|'older'}>} */
export async function pickAdAccounts(connection,{profiles,accounts,was}) {
 const said=await askApp(connection,'/gtmworks/ad-accounts/pick',{profiles,accounts,was});
 return ['saved','unknown','no_app','older'].includes(said?.state)?{state:said.state}:unread();
}
