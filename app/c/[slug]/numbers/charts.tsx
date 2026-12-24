'use client';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { formatNumber, moneyDigits, niceTop, type Period } from '@/lib/numbers.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { Charted, Charts as ChartsRead, Series } from '@/lib/engine/charts.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import { FeedWhen } from '../log/log-client';
import { AgentsOlder } from '@/app/agents-older';
import { useAppRead, type AppRead } from './app-read';
import { odoo } from './figures';
import { metaAds } from './spend';
import { dateRange } from './tile';

// The spend, the leads and the sales by day and by channel (#4201), each from its figure's own App and adding up to it.
// The charts are asked for once the figures are there, and again when a figure is read anew. The plugin adds them up to the
// figure's own reading and, when the App has changed since, reads that figure again too: the figure then takes that reading.
// The Plan board's Dashboard draws counts of cards with the board page's own DOM and tokens and knows neither an amount, a
// currency nor a day that could not be read, so these are drawn here, after the approved reference (design-reference:
// chartSVG). The colour says nothing the words do not: every figure is in the table under the days or beside its channel.
type Name='spend'|'leads'|'sales';
/** One figure's charts: `charted` null while they are read, `why` when there are none to read, which `unread` says is worth
 * trying again. */
type Figure={name:Name,label:string,app:string,span:{since:string,until:string}|null,charted:Charted|null,why:ReactNode,unread:boolean,late:boolean,again:()=>void,busy:boolean};
const shownChannels=6;

// A figure takes the newer reading its charts were made from, a quarter of a minute after the last time at the soonest, so
// that an Engine whose every reading is a new one never has the figure and its charts chase each other.
const followEvery=15000;
function useFollow(newer:boolean,again:(fresh:boolean)=>void) {
 const last=useRef(0);
 useEffect(()=>{
  if(!newer) return;
  const timer=setTimeout(()=>{ last.current=Date.now(); again(false); },Math.max(0,last.current+followEvery-Date.now()));
  return ()=>clearTimeout(timer);
 },[newer,again]);
}

/** The three figures' charts, read once for both panels, and not at all while neither is on the page (`on`, #4202). */
export function useCharts({company,period,owner,spend,sales,on}:{company:string,period:Period,owner:boolean,spend:AppRead<AdSpend>,sales:AppRead<SalesRead>,on:boolean}):Figure[] {
 const {t}=useI18n();
 const spent=spend.read?.state==='read'?spend.read.current:null, sold=sales.read?.state==='read'?sales.read.current:null;
 const at={spend:spent?.state==='read'?spent.at:0,leads:sold?.leads.state==='read'?sold.leads.at:0,sales:sold?.sales.state==='read'?sold.sales.at:0};
 const spendCharts=useAppRead<ChartsRead>('/api/numbers/charts',company,period,'&of=spend',on&&at.spend?String(at.spend):null);
 const salesCharts=useAppRead<ChartsRead>('/api/numbers/charts',company,period,'&of=sales',on&&(at.leads||at.sales)?`${at.leads}|${at.sales}`:null);
 const chartsOf=(name:Name)=>(name==='spend'?spendCharts:salesCharts).read;
 const chartedOf=(name:Name):Charted|null=>{ const read=chartsOf(name); return !read?null:read.state==='read'&&read[name]||{state:'unread'}; };
 // A spend is read at its oldest account's reading, so one account read anew shows in the amount alone.
 const shown=(name:Name,unit:string|null)=>name==='spend'?spent?.state==='read'?Number(spent.spend.find(one=>one.currency===unit)?.value):null:sold?.[name].state==='read'?sold[name].count:null;
 const newer=(name:Name)=>{ const charted=chartedOf(name); return charted?.state==='read'&&charted.at>=at[name]&&charted.series.some(one=>one.total!==shown(name,one.unit)); };
 useFollow(newer('spend'),spend.again);
 useFollow(newer('leads')||newer('sales'),sales.again);
 const figure=(name:Name,label:string,app:string):Figure=>{
  const [top,charts]:[AppRead<AdSpend>|AppRead<SalesRead>,AppRead<ChartsRead>]=name==='spend'?[spend,spendCharts]:[sales,salesCharts];
  const state=top.read?.state, missing=state==='read'&&!at[name], read=chartsOf(name), charted=missing?{state:'unread' as const}:state==='read'?chartedOf(name):null;
  const older=[top,charts].filter(one=>one.read?.state==='older');
  const unread=!older.length&&(state==='unread'||charted?.state==='unread');
  return {name,label,app,charted,unread,span:read?.state==='read'?read:null,late:charted?.state==='read'&&charted.at<at[name],
   why:older.length?<AgentsOlder company={company} onUpdated={()=>older.forEach(one=>one.again(false))}/>:state==='no_app'?t('numbersNoSource'):state==='pick'?t(owner?'numbersNotChosen':'numbersSpendPickAsk'):unread?t('numbersUnread'):null,
   busy:top.reading||state==='read'&&!missing&&charts.reading,again:()=>{ if(charted?.state==='read') top.again(true); else (state==='unread'||missing?top:charts).again(false); }};
 };
 return [figure('spend',t('numbersSpend'),metaAds),figure('leads',t('numbersLeads'),odoo),figure('sales',t('numbersSales'),odoo)];
}

/** One panel of the charts: every figure by day, with its table, or by channel. */
export function ChartsPanel({part,figures}:{part:'days'|'channels',figures:Figure[]}) {
 const {t}=useI18n();
 return <section className="panel" aria-labelledby={`h-${part}`}><div className="panel__h"><h2 id={`h-${part}`}>{t(part==='days'?'numbersByDay':'numbersByChannel')}</h2></div>
  <div className="charts">{figures.map(one=><Drawn key={one.name} figure={one} part={part}>{(series,span)=>part==='days'?<Days label={one.label} series={series} span={span}/>:<Channels name={one.name} label={one.label} series={series}/>}</Drawn>)}</div>
  {part==='days'&&<DaysTable figures={figures}/>}</section>;
}

// A figure's place in a panel: its charts, one a currency, or why there are none, then its App, its days and when it was read.
function Drawn({figure:{label,app,span,charted,why,unread,late,again,busy},part,children}:{figure:Figure,part:'days'|'channels',children:(series:Series,span:{since:string,until:string})=>ReactNode}) {
 const {t,locale}=useI18n();
 const read=charted?.state==='read'?charted:null, short=read?.series.some(one=>!one[part])===true;
 return <div className="chart" aria-busy={busy||late}>
  {read&&span?read.series.map(one=>one[part]?<div key={one.unit??''}>{children(one,span)}</div>:<h3 key={one.unit??''} className="chart__h">{label}{one.unit&&<span>{one.unit}</span>}</h3>)
   :<><h3 className="chart__h">{label}</h3>{!why&&<div className="sk chart__wait"><span className="sr-only">{t('numbersReading')}</span></div>}</>}
  {part==='days'&&read?.zones?.map(zone=><p key={zone??''} className="chart__note">{zone?t('numbersZone',app,zone.replaceAll('_',' ')):t('numbersZoneUnread',app)}</p>)}
  {(why||short)&&<p className="chart__note">{why??t('numbersUnread')} {(unread||short)&&<button type="button" className="link-btn" disabled={busy} onClick={again}>{t('tryAgain')}</button>}</p>}
  {read&&span&&<p className="chart__from">{t('numbersSource',app,dateRange(span,locale))} · {t('numbersReadAt')} <FeedWhen value={new Date(read.at*1000).toISOString()} className="kpi__when"/></p>}
 </div>;
}

const written=(value:number,unit:string|null,locale:string)=>formatNumber(value,unit?moneyDigits(value,unit):0,locale);
const dayName=(since:string,after:number,locale:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'}).format(Date.parse(since)+after*86400000);

// One bar a day. The day under the pointer, or a finger, is written beside the name; the table under the charts holds them all.
function Days({label,series:{unit,days},span}:{label:string,series:Series,span:{since:string,until:string}}) {
 const {t,locale}=useI18n(); const [on,setOn]=useState<number|null>(null);
 const all=days??[], top=niceTop(Math.max(0,...all.map(day=>day??0)));
 const tick=(value:number)=>new Intl.NumberFormat(locale,{notation:value<10000?'standard':'compact'}).format(value);
 const point=(target:EventTarget)=>{ const day=target instanceof Element?target.closest('[data-day]')?.getAttribute('data-day'):null; setOn(day?Number(day):null); };
 return <><h3 className="chart__h">{label}{unit&&<span>{unit}</span>}
   <span className="chart__on num" aria-hidden="true">{on!==null&&on<all.length&&<>{dayName(span.since,on,locale)} · {all[on]===null?t('numbersUnread'):written(all[on],unit,locale)}</>}</span></h3>
  <div className="chart__plot" role="img" aria-label={t('numbersDaysLabel',unit?`${label} ${unit}`:label,dateRange(span,locale))}>
   <div className="chart__y num"><span>{tick(top)}</span><span>{tick(top/2)}</span><span>{tick(0)}</span></div>
   <div className="chart__bars" style={{'--days':all.length} as CSSProperties} onPointerMove={event=>point(event.target)} onPointerDown={event=>point(event.target)} onPointerLeave={event=>{ if(event.pointerType!=='touch') setOn(null); }}>
    {all.map((day,at)=><span key={at} data-day={at} data-gap={day===null||undefined} data-on={at===on||undefined}>{day!==null&&<i style={{blockSize:`${100*day/top}%`}}/>}</span>)}</div>
   <div className="chart__x num"><span>{dayName(span.since,0,locale)}</span><span>{dayName(span.since,all.length-1,locale)}</span></div>
  </div>
  {all.includes(null)&&<p className="chart__note">{t('numbersGap')}</p>}</>;
}

// Every figure of the charts by day, for a reader with no pointer and for a screen reader.
function DaysTable({figures}:{figures:Figure[]}) {
 const {t,locale}=useI18n();
 const columns=figures.flatMap(({name,label,span,charted})=>charted?.state==='read'&&span?charted.series.flatMap(({unit,days})=>days?[{key:`${name}${unit??''}`,label,unit,days,since:span.since}]:[]):[]);
 if(!columns.length) return null;
 // The two Apps' days are the same, but for a page open over midnight whose one App was read before it and the other after.
 const day=(since:string)=>Date.parse(since)/86400000, first=Math.min(...columns.map(one=>day(one.since))), past=Math.max(...columns.map(one=>day(one.since)+one.days.length));
 const since=new Date(first*86400000).toISOString().slice(0,10), rows=Array.from({length:past-first},(_,at)=>at);
 return <details className="chart-table"><summary>{t('numbersAsTable')}</summary><div className="chart-table__box" tabIndex={0} role="group" aria-label={t('numbersByDay')}><table>
  <thead><tr><th scope="col">{t('numbersDay')}</th>{columns.map(({key,label,unit})=><th scope="col" key={key}>{label}{unit&&` ${unit}`}</th>)}</tr></thead>
  <tbody>{rows.map(at=><tr key={at}><th scope="row">{dayName(since,at,locale)}</th>
   {columns.map(column=>{ const value=column.days[at+first-day(column.since)]; return <td key={column.key} className="num">{value===undefined?'':value===null?t('numbersUnread'):written(value,column.unit,locale)}</td>; })}</tr>)}</tbody>
  <tfoot><tr><th scope="row">{t('numbersTotal')}</th>{columns.map(({key,unit,days})=>{ const whole=days.every(day=>day!==null);
   return <td key={key} className="num" aria-label={whole?undefined:t('unavailable')}>{whole?written(days.reduce((sum:number,day)=>sum+(day??0),0),unit,locale):'—'}</td>; })}</tr></tfoot>
 </table></div></details>;
}

// Meta Ads names where an ad was shown in its own code: "audience_network".
const channelName=(name:Name,channel:string)=>name!=='spend'?channel:channel==='whatsapp'?'WhatsApp':channel.split('_').map(word=>word.charAt(0).toUpperCase()+word.slice(1)).join(' ');
function Channels({name,label,series:{unit,channels}}:{name:Name,label:string,series:Series}) {
 const {t,locale}=useI18n(); const [open,setOpen]=useState(false);
 const all=channels??[], most=Math.max(0,...all.map(one=>one.value)), more=all.length>shownChannels;
 return <><h3 className="chart__h">{label}{unit&&<span>{unit}</span>}</h3>
  {all.length?<ul className="channels">{(open?all:all.slice(0,shownChannels)).map(one=><li key={one.name??''} data-none={one.name===null||undefined}>
    <span className="channels__name">{one.name===null?t('numbersNoChannel'):<bdi>{channelName(name,one.name)}</bdi>}</span><span className="num">{written(one.value,unit,locale)}</span>
    <i aria-hidden="true" style={{inlineSize:`${100*one.value/most}%`}}/></li>)}</ul>:<p className="chart__note">{t('numbersNone')}</p>}
  {more&&<button type="button" className="link-btn chart__more" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?t('numbersWeekShowFewer'):t('numbersChannelsRest',all.length-shownChannels)}</button>}</>;
}
