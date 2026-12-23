import { amountsOf, askApp, spanOf } from './app-read.mjs';

// What a Company sold and the leads it got, and the rule they are counted by (#4199), totalled by its Odoo app
// (gtmworks-plugin/sales.py), read as app-read.mjs says.

/** @typedef {import('./app-read.mjs').Amount} Amount */
/** @typedef {{state:'read',at:number,count:number,revenue:Amount[]}|{state:'unread'}} Sales */
/** @typedef {{state:'read',at:number,count:number}|{state:'unread'}} Leads */
/** @typedef {{since:string,until:string,sales:Sales,leads:Leads}} SalesPeriod */
/** Null for a part is the rule a Company starts with: confirmed orders on their order date, and every lead.
 * @typedef {{sales:{filter:string,date:string}|null,leads:{filter:string}|null}} SalesRule */
/** @typedef {{state:'no_app'|'unread'|'older'}|{state:'read',rule:SalesRule,current:SalesPeriod,previous:SalesPeriod}} SalesRead */
/** `said` is Odoo's own reason. A count is null when that part could not be read.
 * @typedef {{state:'no_app'|'unread'|'older'}|{state:'saved',days:number,sales:number|null,leads:number|null}|{state:'changed',rule:SalesRule}|{state:'refused',part:'sales'|'leads',why:'not_filter'|'mixed'|'no_field'|'not_date'|'odoo',field?:string,said?:string}} RuleSaved */

/** @param {unknown} value @returns {value is number} */
const counts=value=>Number.isSafeInteger(value)&&Number(value)>=0;
const read=(/** @type {any} */ one)=>one?.state==='read'&&Number.isFinite(one.at)&&counts(one.count);
/** @param {any} one @returns {Sales} */
const salesOf=one=>{ const revenue=read(one)?amountsOf(one.revenue):null; return revenue&&(revenue.length||one.count===0)?{state:'read',at:one.at,count:one.count,revenue}:{state:'unread'}; };
/** @param {any} one @returns {Leads} */
const leadsOf=one=>read(one)?{state:'read',at:one.at,count:one.count}:{state:'unread'};
/** @param {any} one @returns {SalesPeriod|null} */
const periodOf=one=>{ const span=spanOf(one); return span?{...span,sales:salesOf(one.sales),leads:leadsOf(one.leads)}:null; };
/** @param {any} rule @returns {SalesRule|null} */
const ruleOf=rule=>{
 const {sales,leads}=rule??{};
 if(sales!==null&&(typeof sales?.filter!=='string'||typeof sales.date!=='string')||leads!==null&&typeof leads?.filter!=='string') return null;
 return {sales:sales&&{filter:sales.filter,date:sales.date},leads:leads&&{filter:leads.filter}};
};

/** @param {any} connection @param {{profiles:string[],days:7|30,fresh?:boolean,zone?:string}} asked @returns {Promise<SalesRead>} */
export async function readSales(connection,{profiles,days,fresh=false,zone}) {
 const said=await askApp(connection,'/gtmworks/sales',{profiles,days,fresh,zone});
 if(['no_app','older'].includes(said?.state)) return {state:said.state};
 const rule=ruleOf(said?.rule),current=periodOf(said?.current),previous=periodOf(said?.previous);
 return said?.state==='read'&&rule&&current&&previous?{state:'read',rule,current,previous}:{state:'unread'};
}
/** The sales and leads of each campaign's name, null being those with no campaign, and the names Odoo knows (#4200).
 * @typedef {{state:'read',at:number,rows:{campaign:string|null,count:number,revenue:Amount[]}[]}|{state:'unread'}} CampaignSales */
/** @typedef {{state:'read',at:number,rows:{campaign:string|null,count:number}[]}|{state:'unread'}} CampaignLeads */
/** @typedef {{state:'no_app'|'unread'|'older'}|{state:'read',since:string,until:string,sales:CampaignSales,leads:CampaignLeads,known:string[]|null}} SalesCampaigns */
/** @param {any} part @param {(row:any)=>any} rowOf */
const rowsOf=(part,rowOf)=>{
 if(part?.state!=='read'||!Number.isFinite(part.at)||!Array.isArray(part.rows)) return {state:/** @type {const} */('unread')};
 const rows=part.rows.map((/** @type {any} */ row)=>(row?.campaign===null||typeof row?.campaign==='string')&&counts(row.count)?rowOf(row):null);
 return rows.includes(null)?{state:/** @type {const} */('unread')}:{state:/** @type {const} */('read'),at:part.at,rows};
};
/** @param {any} connection @param {{profiles:string[],days:7|30,zone?:string}} asked @returns {Promise<SalesCampaigns>} */
export async function readSalesCampaigns(connection,{profiles,days,zone}) {
 const said=await askApp(connection,'/gtmworks/sales/campaigns',{profiles,days,zone}); const span=spanOf(said);
 if(['no_app','older'].includes(said?.state)) return {state:said.state};
 if(said?.state!=='read'||!span) return {state:'unread'};
 const names=said.known?.state==='read'?said.known.names:null;
 return {state:'read',...span,known:Array.isArray(names)&&names.every(name=>typeof name==='string')?names:null,
  sales:rowsOf(said.sales,({campaign,count,revenue})=>{ const sums=amountsOf(revenue); return sums?.length||sums&&count===0?{campaign,count,revenue:sums}:null; }),
  leads:rowsOf(said.leads,({campaign,count})=>({campaign,count}))};
}
const whys=['not_filter','mixed','no_field','not_date','odoo'];
/** The rule replaced, once Odoo has counted by it. `was` is the rule its writer was shown: a part they left is not theirs to change,
 * and one another person changed since is `changed`, with the rule there is. @param {any} connection @param {{profiles:string[],rule:SalesRule,was?:SalesRule,zone?:string}} asked @returns {Promise<RuleSaved>} */
export async function saveSalesRule(connection,{profiles,rule,was,zone}) {
 const said=await askApp(connection,'/gtmworks/sales/rule',{profiles,sales:rule.sales,leads:rule.leads,was,zone});
 const there=said?.state==='changed'?ruleOf(said.rule):null;
 if(there) return {state:'changed',rule:there};
 if(['no_app','older'].includes(said?.state)) return {state:said.state};
 if(said?.state==='saved'&&counts(said.days)) return {state:'saved',days:said.days,sales:counts(said.sales)?said.sales:null,leads:counts(said.leads)?said.leads:null};
 if(said?.state==='refused'&&['sales','leads'].includes(said.part)&&whys.includes(said.why)) return {state:'refused',part:said.part,why:said.why,
  ...(typeof said.field==='string'?{field:said.field}:{}),...(typeof said.said==='string'?{said:said.said}:{})};
 return {state:'unread'};
}
