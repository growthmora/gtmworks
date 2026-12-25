import { costEach } from './numbers.mjs';
import { compareNames } from './arabic-search.mjs';

// The campaigns table of Numbers (#4200): what the Meta Ads app and the Odoo app each said of a period's campaigns, joined by
// the campaign's exact name, letter for letter, and the visits its Google Analytics app counted (#5160), joined by the campaign's id
// in the ads app, as a link often writes the name otherwise. No code of the Engine's is here, so the browser orders the rows with it too.
//
// A cell is a figure its app gave, or `why` there is none: the app does not know that name (`absent`), could not be read
// (`unread`), is not connected (`no_app`) or has no ad accounts chosen (`pick`), or the row is no campaign it could know (`apart`). It is 0 only when its app knows the campaign and
// counted nothing. What has no campaign, and what the ad accounts spent beyond the campaigns the app lists, are rows of their
// own, so the table comes to the top row's figures. Visits with no id, or one the ads app does not know, are in the row of what has
// no campaign; while the ads app is not read nobody knows whose an id is, so each row says so and the total alone is told.
// Without a Google Analytics app the table is the two apps' alone, its cells and its `analytics` left out.

/** @typedef {import('./engine/app-read.mjs').Amount} Amount */
/** @typedef {{why:'absent'|'apart'|'unread'|'older'|'no_app'|'pick'|'none'|'currencies'|'property'|'event'}} None `property` is several
 * Google Analytics properties and none picked, `event` one that recorded no begin_checkout */
/** @typedef {{spend:Amount[]|None,leads:number|None,sales:number|None,revenue:Amount[]|None,cost:{currency:string,value:number}|None,visits?:number|None,checkout?:number|None}} Cells */
/** `name` is null for what has no campaign and for the spend beyond them; `idle` is a campaign that had nothing in the period.
 * @typedef {Cells&{kind:'campaign'|'none'|'other',name:string|null,idle:boolean}} CampaignRow */
/** @typedef {{state:'no_app'|'pick'|'unread'|'older'}|{state:'read',since:string,until:string,at:number|null}} Source */
/** @typedef {{state:'pick'|'unread'|'older'}|{state:'read',since:string,until:string,at:number,recorded:boolean,zones:(string|null)[]}} VisitsSource */
/** `none` is a Company with neither the ads app nor Odoo to read.
 * @typedef {{state:'none'}|{state:'unread'}|{state:'older'}|{state:'read',ads:Source,odoo:Source,analytics?:VisitsSource,rows:CampaignRow[],total:Cells}} CampaignTable */
/** @typedef {'name'|'spend'|'visits'|'checkout'|'leads'|'sales'|'revenue'|'cost'} Column */

/** @param {unknown} cell @returns {cell is None} */
export const isNone=cell=>typeof cell==='object'&&cell!==null&&'why' in cell;
/** Amounts added, each currency apart. @param {Amount[]} amounts @returns {Amount[]} */
export const added=amounts=>{
 /** @type {Map<string,number>} */ const sums=new Map();
 for(const {currency,value} of amounts) sums.set(currency,(sums.get(currency)??0)+Number(value));
 return [...sums].map(([currency,value])=>({currency,value:String(Number(value.toFixed(4)))}));
};

/** @param {import('./engine/ad-spend.mjs').AdCampaigns} ads @param {import('./engine/sales.mjs').SalesCampaigns} odoo @param {import('./engine/visits.mjs').CampaignVisits} [analytics] @returns {CampaignTable} */
export function campaignTable(ads,odoo,analytics={state:'no_app'}) {
 const spent=ads.state==='read'?ads:null,sold=odoo.state==='read'?odoo:null;
 const sales=sold?.sales.state==='read'?sold.sales:null,leads=sold?.leads.state==='read'?sold.leads:null;
 if(!spent&&!sales&&!leads) return {state:ads.state==='older'||odoo.state==='older'?'older':ads.state==='unread'||odoo.state==='unread'||sold?'unread':'none'};
 /** @typedef {string|null} Name */
 /** @type {Map<Name,Amount[]>} */ const spends=new Map(spent?.rows.map(row=>[row.campaign,row.spend]));
 /** @type {Map<Name,{count:number,revenue:Amount[]}>} */ const orders=new Map(sales?.rows.map(row=>[row.campaign,row]));
 /** @type {Map<Name,{count:number}>} */ const came=new Map(leads?.rows.map(row=>[row.campaign,row]));
 const known=new Set(sold?.known);
 /** Why Odoo gives no figure of a name, or null when what it did not count is 0. @param {Name} name @param {unknown} part @returns {None|null} */
 const missing=(name,part)=>odoo.state!=='read'?{why:odoo.state}:!part?{why:'unread'}
  :name===null||orders.has(name)||came.has(name)||known.has(name)?null:{why:sold?.known?'absent':'unread'};
 /** @param {Amount[]|None} spend @param {{count:number,revenue:Amount[]}|None} order @param {number|None} lead @returns {Cells} */
 const cells=(spend,order,lead)=>{
  /** @type {Cells['cost']} */ let cost;
  if(isNone(spend)) cost=spend; else if(isNone(order)) cost=order;
  else {
   const each=spent&&sold&&sales?costEach({since:spent.since,until:spent.until,state:'read',at:spent.at,spend},{since:sold.since,until:sold.until,state:'read',at:sales.at,count:order.count,revenue:order.revenue}):{why:/** @type {const} */('unread')};
   cost='why' in each?each:{currency:each.currency,value:each.value};
  }
  return {spend,leads:lead,sales:isNone(order)?order:order.count,revenue:isNone(order)?order:order.revenue,cost};
 };
 const visited=visitsBy(ads,analytics);
 /** @param {Name} name */
 const cellsOf=name=>({...cells(ads.state!=='read'?{why:ads.state}:spends.get(name)??{why:name===null?'apart':'absent'},
  orders.get(name)??missing(name,sales)??{count:0,revenue:[]},came.get(name)?.count??missing(name,leads)??0),...visited.of(name)});
 /** @type {CampaignRow[]} */ const rows=[];
 const nothing=(/** @type {Cells} */ row)=>[row.leads,row.sales].every(cell=>cell===0||isNone(cell)&&!['unread','older'].includes(cell.why))&&(isNone(row.spend)?!['unread','older'].includes(row.spend.why):row.spend.every(one=>Number(one.value)===0))&&![row.visits,row.checkout].some(cell=>typeof cell==='number'&&cell>0);
 for(const name of new Set([...spends.keys(),...orders.keys(),...came.keys(),...visited.apart?[null]:[]])) {
  const row=cellsOf(name);
  rows.push({kind:name===null?'none':'campaign',name,...row,idle:name!==null&&nothing(row)});
 }
 /** @type {None} */ const apart={why:odoo.state==='read'?'apart':odoo.state};
 if(spent?.other.length) rows.push({kind:'other',name:null,...cells(spent.other,apart,apart),...visited.beyond,idle:false});
 const total=cells(spent?added([...spent.rows.flatMap(row=>row.spend),...spent.other]):{why:ads.state==='read'?'unread':ads.state},
  sales?{count:sales.rows.reduce((sum,row)=>sum+row.count,0),revenue:added(sales.rows.flatMap(row=>row.revenue))}:missing(null,sales)??apart,
  leads?leads.rows.reduce((sum,row)=>sum+row.count,0):missing(null,leads)??apart);
 const at=[sales?.at,leads?.at].filter(one=>typeof one==='number');
 return {state:'read',rows,total:{...total,...visited.total},...visited.source&&{analytics:visited.source},ads:spent?{state:'read',since:spent.since,until:spent.until,at:spent.at}:{state:ads.state==='read'?'unread':ads.state},
  odoo:sold?{state:'read',since:sold.since,until:sold.until,at:at.length?Math.min(...at):null}:{state:odoo.state==='read'?'unread':odoo.state}};
}

/** The visits and started checkouts of a name, of the row beyond the ads app's campaigns and of all, and whether some are of no campaign it
 * knows. @param {import('./engine/ad-spend.mjs').AdCampaigns} ads @param {import('./engine/visits.mjs').CampaignVisits} analytics */
function visitsBy(ads,analytics) {
 /** @typedef {{visits:number|None,checkout:number|None}} Visited */
 const both=(/** @type {None['why']} */ why)=>/** @type {Visited} */({visits:{why},checkout:{why}});
 if(analytics.state==='no_app') return {of:()=>({}),beyond:{},total:{},apart:false,source:null};
 // An Engine whose plugin has no such read yet cannot say whether the Company has the app: its columns are not shown.
 if(analytics.state==='older') return {of:()=>({}),beyond:{},total:{},apart:false,source:analytics};
 if(analytics.state!=='read') { const none=both(analytics.state==='pick'?'property':'unread'); return {of:()=>none,beyond:none,total:none,apart:false,source:analytics}; }
 const {rows,...source}=analytics;
 const sum=(/** @type {typeof rows} */ own)=>/** @type {Visited} */({visits:own.reduce((all,row)=>all+row.visits,0),checkout:source.recorded?own.reduce((all,row)=>all+row.checkout,0):{why:'event'}});
 /** @type {Map<string,string>} */ const names=new Map(ads.state==='read'?ads.rows.flatMap(row=>row.ids.map(id=>[id,row.campaign])):[]);
 const known=new Set(ads.state==='read'?ads.rows.map(row=>row.campaign):[]);
 /** @type {Map<string|null,typeof rows>} */ const own=new Map();
 for(const row of rows) { const name=row.id===null?null:names.get(row.id)??null,same=own.get(name); if(same) same.push(row); else own.set(name,[row]); }
 const told=ads.state==='read'||ads.state==='no_app';
 const of=(/** @type {string|null} */ name)=>!told?both(ads.state):name===null||known.has(name)?sum(own.get(name)??[]):both(ads.state==='read'?'absent':'no_app');
 return {of,beyond:both('apart'),total:sum(rows),apart:told&&(own.get(null)??[]).some(row=>row.visits>0||row.checkout>0),source};
}

/** Where a figure stands: a figure before none, each currency's amounts together, and nothing at all as the least of any currency.
 * @param {CampaignRow} row @param {Exclude<Column,'name'>} by @param {boolean} down @returns {[number,string,number]} */
const place=(row,by,down)=>{
 const cell=row[by];
 if(cell===undefined||isNone(cell)) return [2,'',0];
 const first=typeof cell==='number'?{currency:'',value:cell}:Array.isArray(cell)?[...cell].sort((a,b)=>a.currency<b.currency?-1:1).find(one=>Number(one.value)!==0):cell;
 const value=Number(first?.value??0);
 return value===0?[down?1:-1,'',0]:[0,first?.currency??'',value];
};
/** The rows by one column. Rows that stand alike are by name, and what is no campaign after them.
 * @param {CampaignRow[]} rows @param {Column} by @param {boolean} down @returns {CampaignRow[]} */
export function ordered(rows,by,down) {
 /** @param {CampaignRow} a @param {CampaignRow} b */
 const named=(a,b)=>a.name===null||b.name===null?Number(a.name===null)-Number(b.name===null)||(a.kind<b.kind?-1:1):compareNames(a.name,b.name);
 if(by==='name') return [...rows].sort((a,b)=>a.name===null||b.name===null||!down?named(a,b):-named(a,b));
 return [...rows].sort((a,b)=>{
  const [kind,unit,value]=place(a,by,down),[otherKind,otherUnit,other]=place(b,by,down);
  return kind-otherKind||(unit===otherUnit?0:unit<otherUnit?-1:1)||(down?other-value:value-other)||named(a,b);
 });
}
