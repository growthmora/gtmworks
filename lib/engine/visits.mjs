import { askApp, spanOf } from './app-read.mjs';

// The visits and started checkouts of each campaign, and which property is the Company's (#5160), from its Google Analytics
// app (gtmworks-plugin/visits.py), read as app-read.mjs says.

/** `recorded` is whether the property holds any begin_checkout event of these days. `id` is the campaign's own in the ads app,
 * null for the visits with none. `zones` are the time zones that cut the days elsewhere than the Company's midnight, null for one not known.
 * @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',since:string,until:string,at:number,recorded:boolean,rows:{id:string|null,visits:number,checkout:number}[],zones:(string|null)[]}} CampaignVisits */
/** @typedef {{id:string,name:string,account:string}} Property */
/** @typedef {{state:'no_app'|'unread'|'older'}|{state:'read',partial:boolean,properties:Property[],picked:string|null}} Properties */

const unread=()=>/** @type {{state:'unread'}} */({state:'unread'});
/** @param {unknown} value */
const counts=value=>Number.isSafeInteger(value)&&Number(value)>=0;

/** @param {any} connection @param {{profiles:string[],days:7|30,zone?:string}} asked @returns {Promise<CampaignVisits>} */
export async function readCampaignVisits(connection,{profiles,days,zone}) {
 const said=await askApp(connection,'/gtmworks/analytics/campaigns',{profiles,days,zone}); const span=spanOf(said);
 if(['no_app','pick','older'].includes(said?.state)) return {state:said.state};
 if(said?.state!=='read'||!span||!Number.isFinite(said.at)||typeof said.recorded!=='boolean'||!Array.isArray(said.rows)||!Array.isArray(said.zones)
  ||!said.rows.every((/** @type {any} */ row)=>(row?.id===null||typeof row?.id==='string')&&counts(row.visits)&&counts(row.checkout))) return unread();
 return {state:'read',...span,at:said.at,recorded:said.recorded,rows:said.rows.map((/** @type {any} */ {id,visits,checkout})=>({id,visits,checkout})),
  zones:said.zones.map((/** @type {unknown} */ name)=>typeof name==='string'?name:null)};
}
/** @param {any} connection @param {{profiles:string[]}} asked @returns {Promise<Properties>} */
export async function readProperties(connection,{profiles}) {
 const said=await askApp(connection,'/gtmworks/analytics/properties',{profiles});
 if(['no_app','older'].includes(said?.state)) return {state:said.state};
 if(said?.state!=='read'||!Array.isArray(said.properties)) return unread();
 return {state:'read',partial:said.partial===true,picked:typeof said.picked==='string'?said.picked:null,
  properties:said.properties.map((/** @type {any} */ one)=>({id:String(one.id),name:String(one.name),account:String(one.account??'')}))};
}
/** `unknown` is a property no sign-in lists now. @param {any} connection @param {{profiles:string[],property:string}} asked @returns {Promise<{state:'saved'|'unknown'|'no_app'|'unread'|'older'}>} */
export async function pickProperty(connection,{profiles,property}) {
 const said=await askApp(connection,'/gtmworks/analytics/properties/pick',{profiles,property});
 return ['saved','unknown','no_app','older'].includes(said?.state)?{state:said.state}:unread();
}
