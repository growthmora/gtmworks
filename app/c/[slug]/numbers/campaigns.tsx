'use client';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { formatNumber, moneyDigits, type Period } from '@/lib/numbers.mjs';
import { added, isNone, ordered, type CampaignRow, type CampaignTable, type Column, type None } from '@/lib/numbers-table.mjs';
import type { AdSpend, CampaignAds } from '@/lib/engine/ad-spend.mjs';
import type { Amount } from '@/lib/engine/app-read.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { FeedWhen } from '../log/log-client';
import { AgentsOlder } from '@/app/agents-older';
import { useAppRead, type AppRead } from './app-read';
import { money, odoo } from './figures';
import { metaAds } from './spend';
import { PropertyDialog } from './property';
import { dateRange, type Value } from './tile';

// The campaigns of Numbers (#4200): a row a campaign, its spend from the Company's Meta Ads app beside its leads, sales and
// revenue from its Odoo app, joined by exact name (lib/numbers-table.mjs). With a Google Analytics app its visits and started
// checkouts stand between them (#5160), so that spend with no sale says whether the ad or the website is at fault. A row opens to the campaign's ads and what each
// spent; its sales stay whole, as Odoo knows no ad. Nothing here changes a campaign.
//
// The table is read once the top row is, and again whenever the top row is, so "Read again" there reads both. The plugin keeps
// what the campaigns come to as the top row's own total: where a newer reading differs, the top row is asked for it.
const shownRows=10;
const analyticsApp='Google Analytics';
const visitColumns=['visits','checkout'];
const allColumns=[['name','numbersCampaign'],['spend','numbersSpend'],['visits','numbersVisits'],['checkout','numbersCheckout'],['leads','numbersLeads'],['sales','numbersSales'],['revenue','numbersRevenue'],['cost','numbersCostPerSale']] as const;

/** The same amounts, whatever their order and their last digits' writing. */
const same=(one:Amount[],other:Amount[])=>{
 const sums=(amounts:Amount[])=>amounts.filter(({value})=>Number(value)).map(({currency,value})=>`${currency} ${Number(value).toFixed(4)}`).sort().join();
 return sums(one)===sums(other);
};

export function Campaigns({company,period,owner,spend,sales}:{company:string,period:Period,owner:boolean,spend:AppRead<AdSpend>,sales:AppRead<SalesRead>}) {
 const {t}=useI18n(); const id=useId();
 // '': it follows the top row's readings alone, also when the page is come back to.
 const {read,reading,again}=useAppRead<CampaignTable>('/api/numbers/campaigns',company,period,'','');
 const top=useRef({spend:spend.read,sales:sales.read}); const asked=useRef(new Set<string>()), compared=useRef<CampaignTable|null>(null);
 useEffect(()=>{
  if(top.current.spend===spend.read&&top.current.sales===sales.read) return;
  top.current={spend:spend.read,sales:sales.read}; again(false);
 },[spend.read,sales.read,again]);
 // Once for the same two sides, so figures that never agree are not asked for ever.
 const once=(sides:unknown[],ask:()=>void)=>{ const key=JSON.stringify(sides); if(!asked.current.has(key)) { asked.current.add(key); ask(); } };
 useEffect(()=>{
  // The top row is compared with each reading of the table, not with each of its own.
  if(read?.state!=='read'||compared.current===read) return;
  compared.current=read;
  const own=spend.read?.state==='read'&&spend.read.current.state==='read'?spend.read.current:null;
  const sold=sales.read?.state==='read'?sales.read.current:null;
  const {total,ads,odoo:counted}=read;
  if(own&&ads.state==='read'&&!isNone(total.spend)&&!same(own.spend,total.spend)) once([own.spend,total.spend],()=>spend.again(false));
  if(sold&&counted.state==='read'&&(sold.sales.state==='read'&&!isNone(total.sales)&&!isNone(total.revenue)&&(sold.sales.count!==total.sales||!same(sold.sales.revenue,total.revenue))
   ||sold.leads.state==='read'&&!isNone(total.leads)&&sold.leads.count!==total.leads)) once([sold.sales,sold.leads,total.sales,total.revenue,total.leads],()=>sales.again(false));
 },[read,spend,sales]);
 if(read?.state==='none') return null;
 return <section className="panel camps" aria-labelledby={`${id}-h`} aria-busy={reading}>
  <div className="panel__h"><h2 id={`${id}-h`}>{t('numbersCampaigns')}</h2></div>
  {read===null?<p className="camps__note" role="status">{t('numbersReading')}</p>
   :read.state==='older'?<p className="camps__note"><AgentsOlder company={company} onUpdated={()=>again(false)}/></p>
   :read.state==='unread'?<Unread says={t('numbersUnread')} reading={reading} again={()=>again(false)}/>
   :<Table read={read} heading={`${id}-h`} company={company} period={period} owner={owner} reading={reading} again={()=>again(false)} stale={(sides:unknown[])=>once(sides,()=>again(false))}/>}
 </section>;
}

function Unread({says,reading,again}:{says:string,reading:boolean,again:()=>void}) {
 const {t}=useI18n();
 return <p className="camps__note" role="alert">{says} <button type="button" className="link-btn" disabled={reading} onClick={again}>{t('tryAgain')}</button></p>;
}

function Table({read,heading,company,period,owner,reading,again,stale}:{read:Extract<CampaignTable,{state:'read'}>,heading:string,company:string,period:Period,owner:boolean,reading:boolean,again:()=>void,stale:(sides:unknown[])=>void}) {
 const {t,locale}=useI18n(); const id=useId();
 const [by,setBy]=useState<Column>(read.ads.state==='read'?'spend':'sales'); const [down,setDown]=useState(true);
 const [whole,setWhole]=useState(false); const [open,setOpen]=useState<ReadonlySet<string>>(new Set());
 const rows=ordered(read.rows,by,down), busy=rows.filter(row=>!row.idle), shown=whole?rows:busy.slice(0,shownRows);
 const {analytics}=read, visited=!!analytics&&analytics.state!=='older', [choosing,setChoosing]=useState(false);
 const columns=allColumns.filter(([column])=>visited||!visitColumns.includes(column));
 const choose=(label:'numbersProperty'|'numbersPropertyChoose')=>owner&&<button type="button" className="link-btn" aria-haspopup="dialog" onClick={()=>setChoosing(true)}>{t(label)}</button>;
 const press=(column:Column)=>{ if(column===by) setDown(!down); else { setBy(column); setDown(column!=='name'); } };
 const toggle=(name:string)=>setOpen(now=>{ const next=new Set(now); if(!next.delete(name)) next.add(name); return next; });
 // The parts of Odoo that could not be read: its leads, its sales, or which campaigns it knows, when only some rows lack them.
 const unread=(row:Pick<CampaignRow,'leads'|'sales'>,part:'leads'|'sales')=>{ const cell=row[part]; return isNone(cell)&&cell.why==='unread'; };
 const parts=(['leads','sales'] as const).filter(part=>unread(read.total,part)), names=!parts.length&&rows.some(row=>unread(row,'sales'));
 const lost=read.odoo.state==='read'?[...parts.map(part=>part==='leads'?'numbersLeads' as const:'numbersSales' as const),...(names?['numbersCampaigns' as const]:[])]:[];
 return <>
  {(read.ads.state==='older'||read.odoo.state==='older'||analytics?.state==='older')&&<p className="camps__note"><AgentsOlder company={company} onUpdated={again}/></p>}
  {read.ads.state==='unread'&&<Unread says={t('numbersAppUnread',metaAds)} reading={reading} again={again}/>}
  {read.odoo.state==='unread'&&<Unread says={t('numbersAppUnread',odoo)} reading={reading} again={again}/>}
  {analytics?.state==='unread'&&<Unread says={t('numbersAppUnread',analyticsApp)} reading={reading} again={again}/>}
  {analytics?.state==='pick'&&<p className="camps__note">{t(owner?'numbersPropertySeveral':'numbersPropertyAsk')} {choose('numbersPropertyChoose')}</p>}
  {lost.map(label=><Unread key={label} says={t('numbersPartUnread',t(label),odoo)} reading={reading} again={again}/>)}
  {!shown.length?<p className="camps__note">{t('numbersCampaignsNone')}</p>
   :<div className="camps__scroll" role="region" aria-labelledby={heading} tabIndex={0}><table className="camps__table">
    <thead><tr>{columns.map(([column,label])=><th key={column} scope="col" aria-sort={by===column?down?'descending':'ascending':undefined}>
      <button type="button" className="camps__sort" onClick={()=>press(column)}>{t(label)}<ShellIcon name="chevronDown" className={by!==column?'camps__way':down?'camps__way is-on':'camps__way is-on is-up'}/></button></th>)}</tr></thead>
    {shown.map((row,at)=>{
     const name=row.name, opens=row.kind==='campaign'&&name!==null&&read.ads.state==='read'&&!isNone(row.spend), isOpen=opens&&open.has(name), ads=`${id}-ads-${at}`;
     return <Fragment key={`${row.kind}:${name}`}>
      <tbody><tr><th scope="row">{opens?<button type="button" className="camps__open" aria-expanded={isOpen} aria-controls={isOpen?ads:undefined} onClick={()=>toggle(name)}><ShellIcon name="chevronDown"/><bdi>{name}</bdi></button>
        :<span className={row.kind==='campaign'?'camps__name':'camps__name camps__name--own'}>{row.kind==='campaign'?<bdi>{name}</bdi>:t(row.kind==='none'?visited?'numbersNoKnownCampaign':'numbersNoCampaign':'numbersOtherSpend')}</span>}</th>
       <Cells row={row} visited={visited}/></tr></tbody>
      {isOpen&&<tbody id={ads} className="camps__ads"><Ads key={read.ads.state==='read'?read.ads.at:0} company={company} period={period} campaign={name} columns={columns.length} spend={isNone(row.spend)?[]:row.spend} stale={stale}/></tbody>}
     </Fragment>;
    })}
    <tfoot><tr><th scope="row"><span className="camps__name">{t('numbersTotal')}</span></th><Cells row={read.total} visited={visited}/></tr></tfoot>
   </table></div>}
  {rows.length>Math.min(busy.length,shownRows)&&<button type="button" className="link-btn camps__all" aria-expanded={whole} onClick={()=>setWhole(!whole)}>{whole?t('numbersWeekShowFewer'):t('numbersCampaignsAll',formatNumber(rows.length,0,locale))}</button>}
  <div className="camps__notes">
   <Source app={metaAds} source={read.ads}/><Source app={odoo} source={read.odoo}/>
   {visited&&<Source app={analyticsApp} source={analytics}/>}
   {analytics?.state==='read'&&!analytics.recorded&&<p>{t('numbersNoCheckouts',analyticsApp)}</p>}
   {analytics?.state==='read'&&analytics.zones.map(zone=><p key={zone??''}>{zone?t('numbersZone',analyticsApp,zone.replaceAll('_',' ')):t('numbersZoneUnread',analyticsApp)}</p>)}
   {(analytics?.state==='read'||analytics?.state==='unread')&&owner&&<p>{choose('numbersProperty')}</p>}
  </div>
  {choosing&&<PropertyDialog company={company} saved={again} closed={()=>setChoosing(false)}/>}</>;
}

/** Where a row's figures are from: the app, its days and when it was read. */
function Source({app,source}:{app:string,source:{state:string,since?:string,until?:string,at?:number|null}}) {
 const {t,locale}=useI18n(); const {since,until,at}=source;
 if(source.state!=='read'||!since||!until) return null;
 return <p>{t('numbersSource',app,dateRange({since,until},locale))}{typeof at==='number'&&<> · {t('numbersReadAt')} <FeedWhen value={new Date(at*1000).toISOString()} className="camps__when"/></>}</p>;
}

// A figure, or in its place why there is none, in words. What Odoo lacks whole is said once across its figures and the cost of a
// sale, which needs them, and what lacks the visits whole once across both of theirs.
function Cells({row,visited}:{row:Omit<CampaignRow,'kind'|'name'|'idle'>,visited:boolean}) {
 const {t}=useI18n(); const {spend,visits,checkout,leads,sales,revenue,cost}=row;
 const none=({why}:None,app:string)=><span className="camps__none">{why==='absent'?t('numbersNotIn',app):why==='apart'||why==='older'?t('unavailable'):why==='unread'?t('numbersUnread'):why==='no_app'?t('numbersNotConnected',app)
  :why==='pick'?t('numbersNotChosen'):why==='property'?t('numbersPropertyNone'):why==='event'?t('numbersNoChannel'):why==='none'?t('numbersNoSales'):t('numbersTwoCurrencies')}</span>;
 const count=(value:number|None,app:string)=><td>{isNone(value)?none(value,app):<Amounts values={[{value,digits:0}]}/>}</td>;
 // Whose campaign a visit is, the ads app alone says, so what is not known of a row is its.
 const came=visited&&visits!==undefined&&checkout!==undefined&&(isNone(visits)&&isNone(checkout)&&visits.why===checkout.why?<td colSpan={2} className="camps__lacks">{none(visits,metaAds)}</td>
  :<>{count(visits,metaAds)}{count(checkout,metaAds)}</>);
 const spent=<><td>{isNone(spend)?none(spend,metaAds):<Amounts values={money(spend)}/>}</td>{came}</>;
 if(isNone(leads)&&isNone(sales)&&leads.why===sales.why) return <>{spent}<td colSpan={4} className="camps__lacks">{none(sales,odoo)}</td></>;
 return <>{spent}{count(leads,odoo)}{count(sales,odoo)}<td>{isNone(revenue)?none(revenue,odoo):<Amounts values={money(revenue)}/>}</td>
  <td>{isNone(cost)?none(cost,isNone(spend)?metaAds:odoo):<Amounts values={[{...cost,digits:moneyDigits(cost.value,cost.currency)}]}/>}</td></>;
}
function Amounts({values}:{values:Value[]}) {
 const {locale}=useI18n();
 return <>{values.map(({currency,value,digits})=><span className="camps__sum" key={currency??''}>{currency&&<span className="camps__unit">{currency} </span>}{formatNumber(value,digits,locale)}</span>)}</>;
}

// A campaign's ads, read as it is opened and again with each new reading of the table: what each spent, those that spent nothing
// once all are asked for, and what the campaign spent beyond them. Odoo knows no ad, so no sale stands beside one. `spend` is
// the campaign's own in the table: where its ads were read with more, the table is `stale`.
function Ads({company,period,campaign,columns,spend,stale}:{company:string,period:Period,campaign:string,columns:number,spend:Amount[],stale:(sides:unknown[])=>void}) {
 const {t,locale}=useI18n(); const [whole,setWhole]=useState(false); const compared=useRef<CampaignAds|{state:'unread'}|null>(null);
 const {read,reading,again}=useAppRead<CampaignAds>('/api/numbers/campaigns/ads',company,period,`&campaign=${encodeURIComponent(campaign)}`);
 useEffect(()=>{
  if(read?.state!=='read'||compared.current===read) return;
  compared.current=read;
  const sum=added([...read.ads,...read.other]);
  if(!same(sum,spend)) stale([campaign,sum,spend]);
 },[read,spend,stale,campaign]);
 const line=(node:ReactNode)=><tr><td colSpan={columns} className="camps__line"><div>{node}</div></td></tr>;
 if(read===null) return line(<span role="status">{t('numbersReading')}</span>);
 if(read.state==='older') return line(<AgentsOlder company={company} onUpdated={()=>again(false)}/>);
 if(read.state!=='read') return line(<Unread says={read.state==='no_app'?t('numbersNotConnected',metaAds):t(read.state==='pick'?'numbersNotChosen':'numbersUnread')} reading={reading} again={()=>again(false)}/>);
 const ads=[...read.ads].sort((a,b)=>Number(Number(a.value)===0)-Number(Number(b.value)===0)||(a.currency===b.currency?Number(b.value)-Number(a.value):a.currency<b.currency?-1:1)), spent=ads.filter(ad=>Number(ad.value)!==0);
 const row=(key:string,name:ReactNode,sums:Amount[])=><tr key={key}><th scope="row"><span className="camps__name">{name}</span></th><td><Amounts values={money(sums)}/></td><td colSpan={columns-2}/></tr>;
 return <>{(whole||!spent.length?ads:spent).map(ad=>row(ad.id,<bdi>{ad.name}</bdi>,[ad]))}
  {read.other.length>0&&row('other',<span className="camps__name--own">{t('numbersOtherSpend')}</span>,read.other)}
  {line(<>{spent.length>0&&spent.length<ads.length&&<p><button type="button" className="link-btn" aria-expanded={whole} onClick={()=>setWhole(!whole)}>{whole?t('numbersWeekShowFewer'):t('numbersCampaignsAll',formatNumber(ads.length,0,locale))}</button></p>}
   {!ads.length&&!read.other.length&&<p>{t('numbersAdsNone')}</p>}<Source app={metaAds} source={read}/></>)}</>;
}
