'use client';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { formatNumber, type FigureName, type Period } from '@/lib/numbers.mjs';
import { FeedWhen } from '../log/log-client';
import { FigureCount, figureStart, forgetFigure } from './numbers-client';
import { TileTarget } from './target';

// One figure of Numbers (#4198, #4199): its value, or "—" with why, then the app it came from with its days, the period
// before it and when it was read. An amount in another currency is an amount of its own.
export type Value={currency?:string,value:number,digits:number};

/** The whole days read, in the App's own days: "Dec 16 – 22". `year` says theirs where they can be of another one. */
export const dateRange=({since,until}:{since:string,until:string},locale:string,year:{year?:'numeric'}={})=>{
 const name=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC',...year});
 // One browser puts thin spaces round the dash and another plain ones.
 return name.formatRange(new Date(`${since}T00:00:00Z`),new Date(`${until}T00:00:00Z`)).replace(/\s*–\s*/,' – ');
};
const written=({currency,value,digits}:Value,locale:string)=>`${currency?`${currency} `:''}${formatNumber(value,digits,locale)}`;

/** `values` is null while there is none to show; `before` is null when the period before could not be read, empty when
 * it had none, and `currencies` when it had them in more than one. `at` is when what is shown was read, the older of the two periods. */
export function FigureTile({name,label,period,reading,first,values,note,alert=false,app,span,before,beforeSpan,at,children}:{name:FigureName,label:string,period:Period,reading:boolean,first:boolean,values:Value[]|null,
 note?:ReactNode,alert?:boolean,app:string,span?:{since:string,until:string}|null,before?:Value[]|'currencies'|null,beforeSpan?:{since:string,until:string}|null,at?:number|null,children?:ReactNode}) {
 const {t,locale}=useI18n(); const [from]=useState(()=>figureStart(name,period));
 const none=!values&&!first;
 useLayoutEffect(()=>{ if(none) forgetFigure(name); },[name,none]);
 return <div className="kpi" data-figure={name} aria-busy={reading}>
  <span className="kpi__label">{label}</span>
  {values?values.map(({currency,value,digits},_,all)=><span className="kpi__val num" key={currency??''}>{currency&&<span className="kpi__unit kpi__unit--pre">{currency}</span>}{
    all.length===1?<FigureCount name={name} value={value} digits={digits} locale={locale} from={from}/>:formatNumber(value,digits,locale)}</span>)
   :first?<span className="kpi__val kpi__val--none"><span className="sr-only">{t('numbersReading')}</span></span>
   :<span className="kpi__val kpi__val--none" aria-label={t('unavailable')}>—</span>}
  {note&&<span className="kpi__delta" role={alert?'alert':undefined}>{note}</span>}
  {span&&<span className="kpi__delta">{t('numbersSource',app,dateRange(span,locale))}</span>}
  {beforeSpan&&<span className="kpi__delta">{!before?t('numbersBeforeUnread',period)
   :before==='currencies'?t('numbersBeforeCurrencies',period):!before.length?t('numbersBeforeNone',period):t('numbersBefore',period,before.map(one=>written(one,locale)).join(', '))}</span>}
  {typeof at==='number'&&<span className="kpi__delta">{t('numbersReadAt')} <FeedWhen value={new Date(at*1000).toISOString()} className="kpi__when"/></span>}
  {children}
  <TileTarget name={name} label={label}/>
 </div>;
}
/** When what a tile shows was read: the older of its readings, so none is older than it says. */
export const oldest=(...at:(number|null|undefined)[])=>{ const known=at.filter(one=>typeof one==='number'); return known.length?Math.min(...known):null; };
