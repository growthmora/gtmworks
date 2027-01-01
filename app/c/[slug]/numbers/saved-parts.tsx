'use client';
import { useState, type CSSProperties } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { niceTop } from '@/lib/numbers.mjs';
import type { Check, FigureVersion, SavedFigure } from '@/lib/engine/figures.mjs';
import { amount, agentName, type Figures } from './saved-words';
import { dateRange } from './tile';

// The parts of a Saved figure's card (#5940) that its dialog draws too: who checked it, its windows as a table, and its chart.

/** Each checker's last check: its value beside gtmworks's, and how it came to it. */
export function CheckedBy({version,unit,figures}:{version:FigureVersion,unit:string,figures:Figures}) {
 const {t,locale}=useI18n(); const last=[...new Map<string,Check>([...version.checks].reverse().map(one=>[one.by,one])).values()];
 if(!last.length) return null;
 return <div className="figs__checks"><b>{t('numbersSavedChecked')}</b><ul>{last.map(one=>{ const who=agentName(figures,one.by,t), theirs=amount(one.theirs,unit,locale), span=dateRange(one,locale);
  return <li key={one.by} data-differs={one.ours!==one.theirs||undefined}><span>{one.ours===one.theirs?t('numbersSavedCheckSame',who,theirs,span):t('numbersSavedCheckOther',who,theirs,span,amount(one.ours,unit,locale))}</span> <q dir="auto">{one.words}</q></li>; })}</ul></div>;
}

type Row={since:string,until:string,value:string|null,was?:string|null,version?:number,open?:boolean};
/** Windows with their values; a correction's beside the values of the question in use. With `version`, one counted by an earlier
 * question says so. */
export function Windows({rows,unit,version}:{rows:Row[],unit:string,version?:number}) {
 const {t,locale}=useI18n(); const two=rows.some(one=>one.was!==undefined);
 if(!rows.length) return null;
 const cell=(value:string|null|undefined)=>value?amount(value,unit,locale):t('numbersSavedNotYet');
 return <div className="chart-table__box" tabIndex={0} role="group" aria-label={t('numbersSavedWindow')}><table>
  <thead><tr><th scope="col">{t('numbersSavedWindow')}</th>{two&&<th scope="col">{t('numbersSavedOldQuestion')}</th>}<th scope="col">{t(two?'numbersSavedNewQuestion':'numbersSavedValue')}</th></tr></thead>
  <tbody>{rows.map(one=><tr key={one.since} data-differs={two&&one.was!==one.value||undefined}><th scope="row">{dateRange(one,locale)}{one.open&&` (${t('numbersSavedSoFar')})`}{version!==undefined&&one.version!==version&&` (${t('numbersSavedEarlier')})`}</th>{two&&<td className="num">{cell(one.was)}</td>}<td className="num">{cell(one.value)}</td></tr>)}</tbody></table></div>;
}

/** One bar a window, as the charts by day have one a day (charts.tsx). A line stands where the question changed: the bars on its two
 * sides do not count the same. The window that is not over is paler. */
export function FigureChart({figure:{name,unit,series,window,in_use}}:{figure:SavedFigure}) {
 const {t,locale}=useI18n(); const [on,setOn]=useState<number|null>(null);
 if(series.length<2) return null;
 const sizes=series.map(one=>Math.max(0,Number(one.value??0))), top=niceTop(Math.max(0,...sizes)), span={since:series[0].since,until:series[series.length-1].until};
 const breaks=series.map((one,at)=>at>0&&one.version!==series[at-1].version), shown=on!==null?series[on]:null;
 const tick=(value:number)=>new Intl.NumberFormat(locale,{notation:value<10000?'standard':'compact'}).format(value);
 const point=(target:EventTarget)=>{ const at=target instanceof Element?target.closest('[data-at]')?.getAttribute('data-at'):null; setOn(at?Number(at):null); };
 return <div className="chart"><p className="chart__h"><span className="chart__on num" aria-hidden="true">{shown&&<>{dateRange(shown,locale)} · {shown.value===null?t('numbersSavedNotYet'):amount(shown.value,unit,locale)}</>}</span></p>
  <div className="chart__plot" role="img" aria-label={t(window.kind==='week'?'numbersSavedByWeek':'numbersSavedByMonth',name,dateRange(span,locale))}>
   <div className="chart__y num"><span>{tick(top)}</span><span>{tick(top/2)}</span><span>{tick(0)}</span></div>
   <div className="chart__bars" style={{'--days':series.length} as CSSProperties} onPointerMove={event=>point(event.target)} onPointerDown={event=>point(event.target)} onPointerLeave={event=>{ if(event.pointerType!=='touch') setOn(null); }}>
    {series.map((one,at)=><span key={one.since} data-at={at} data-gap={one.value===null||undefined} data-break={breaks[at]||undefined} data-open={one.open} data-on={at===on||undefined}>{one.value!==null&&<i style={{blockSize:`${100*sizes[at]/top}%`}}/>}</span>)}</div>
   <div className="chart__x num"><span>{dateRange(series[0],locale)}</span><span>{dateRange(series[series.length-1],locale)}</span></div></div>
  {breaks.includes(true)&&<p className="chart__note">{t('numbersSavedBreak')}</p>}
  {series.some(one=>one.value===null)&&<p className="chart__note">{t('numbersSavedGap')}</p>}
  <details className="chart-table"><summary>{t('numbersAsTable')}</summary><Windows rows={series} unit={unit} version={in_use?.version}/></details></div>;
}
