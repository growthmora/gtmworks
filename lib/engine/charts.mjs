import { askApp, spanOf } from './app-read.mjs';

// What a Company's spend, leads and sales are made of, by day and by channel (#4201), from the Apps their figures are read
// from (gtmworks-plugin/ad_spend.py, sales.py `charts`), read as app-read.mjs says. The plugin gives a part only when it
// adds up to its figure's own reading.

/** One chart of a figure, or one a currency (`unit`), with the figure it adds up to (`total`). A day is null when it could not be read, and `days` or `channels` when
 * none of it could. A channel's name is null for what has none recorded.
 * @typedef {{unit:string|null,total:number,days:(number|null)[]|null,channels:{name:string|null,value:number}[]|null}} Series */
/** `zones` are the time zones that cut the days elsewhere than the Company's own midnight, null for one that is not known.
 * @typedef {{state:'read',at:number,series:Series[],zones?:(string|null)[]}|{state:'unread'}} Charted */
/** @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',since:string,until:string,spend?:Charted,leads?:Charted,sales?:Charted}} Charts */

/** An amount as text or a count, as a number; null when it is neither. @param {unknown} value */
const amount=value=>typeof value==='string'&&/^-?\d+(\.\d+)?$/.test(value)?Number(value):Number.isSafeInteger(value)?Number(value):null;
const daysIn=(/** @type {{since:string,until:string}} */ {since,until})=>(Date.parse(until)-Date.parse(since))/86400000+1;
/** @param {any} one @param {number} length @returns {Series|null} */
const seriesOf=(one,length)=>{
 const unit=one?.unit??null,total=amount(one?.total);
 if(!one||total===null||unit!==null&&!/^[A-Z]{3}$/.test(unit)) return null;
 const days=Array.isArray(one.days)&&one.days.length===length?one.days.map(amount):null;
 const channels=Array.isArray(one.channels)?one.channels.map((/** @type {any} */ channel)=>({name:typeof channel?.name==='string'?channel.name:null,value:amount(channel?.value)})):null;
 return {unit,total,days:days?.some((/** @type {number|null} */ day)=>day!==null)?days:null,channels:channels?.some((/** @type {any} */ channel)=>channel.value===null)?null:channels};
};
/** @param {any} one @param {number} length @returns {Charted} */
const chartedOf=(one,length)=>{
 const series=one?.state==='read'&&Number.isFinite(one.at)&&Array.isArray(one.series)?one.series.map((/** @type {any} */ each)=>seriesOf(each,length)):[];
 return series.length&&!series.includes(null)?{state:'read',at:one.at,series,...(Array.isArray(one.zones)?{zones:one.zones.map((/** @type {unknown} */ zone)=>typeof zone==='string'?zone:null)}:{})}:{state:'unread'};
};

/** @param {string} path @param {('spend'|'leads'|'sales')[]} names */
const reader=(path,names)=>
 /** @param {any} connection @param {{profiles:string[],days:7|30,zone?:string}} asked @returns {Promise<Charts>} */
 async(connection,{profiles,days,zone})=>{
  const said=await askApp(connection,path,{profiles,days,zone});
  if(['no_app','pick','older'].includes(said?.state)) return {state:said.state};
  const span=spanOf(said);
  if(said?.state!=='read'||!span) return {state:'unread'};
  return {state:'read',...span,...Object.fromEntries(names.map(name=>[name,chartedOf(said[name],daysIn(span))]))};
 };
export const readSpendCharts=reader('/gtmworks/ad-spend/charts',['spend']);
export const readSalesCharts=reader('/gtmworks/sales/charts',['leads','sales']);
