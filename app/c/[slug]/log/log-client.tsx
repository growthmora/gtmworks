'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { daysBack, groupByDay, logKindLabels, logKinds, outsideKind } from '@/lib/activity-log.mjs';
import { dayOf } from '@/lib/date-format.mjs';
import { workDate } from '@/lib/work-date.mjs';
import { useDrawnNow } from '@/lib/hydrated';
import Link from '@/lib/link';
import { clockOf, useToday, useZone } from '@/app/agent-made';

// The days are grouped and named in the reader's own zone, by the one reader-zone rule (app/agent-made.tsx useZone): in
// UTC and hidden on the server and the first browser render (log.css, globals.css), the reader's zone once hydrated.
// Today, Yesterday, then the weekday and date (design-reference: dayName).
function useDayName() {
 const {t}=useI18n(); const zone=useZone();
 const today=useToday(zone); const now=new Date(useDrawnNow());
 return {zone,name:(day:string)=>{
  const back=daysBack(day,today);
  if(back===0) return t('logToday');
  if(back===1) return t('logYesterday');
  return workDate(`${day}T12:00:00Z`,{weekday:'short',day:'numeric',month:'short'},now);
 }};
}

// The log grouped by day, newest first on the pages, oldest first under a Card, where it reads like a conversation
// (design-reference: logGroupsHTML).
export function LogDays({items,oldestFirst=false}:{items:{id:number,at:string,node:ReactNode,anchor?:string}[],oldestFirst?:boolean}) {
 const {zone,name}=useDayName();
 // A row that arrives while the log is open (a note sent, an Agent's reply) rises in once (design-reference: is-just).
 const [drawn]=useState(()=>new Set(items.map(item=>item.id)));
 const days=groupByDay(items.map(item=>({...item,created_at:item.at})),zone);
 return <>{(oldestFirst?days.reverse().map(day=>({...day,items:day.items.reverse()})):days).map(({day,items:rows})=><section className="lg-day" key={day} aria-label={name(day)}>
  <h3 className="lg-day__h" data-utc={zone}>{name(day)}</h3>
  <ol className="lg-list">{rows.map(row=><li key={row.id} className={`lg-row${drawn.has(row.id)?'':' is-just'}`} data-entry={row.id} id={row.anchor}>{row.node}</li>)}</ol>
 </section>)}</>;
}

export function FeedWhen({value,className='feed__m'}:{value:string,className?:string}) {
 const {zone,name}=useDayName();  const time=clockOf(value,zone);
 return <time className={className} dateTime={value} data-utc={zone}>{name(dayOf(value,zone))} · {time}</time>;
}

// The day alone, named as the log names it: a Conversation's file says the day it was sent (#1331).
export function FeedDay({value,className}:{value:string,className?:string}) {
 const {zone,name}=useDayName();
 return <time className={className} dateTime={value} data-utc={zone}>{name(dayOf(value,zone))}</time>;
}

type Option={value:string,label:string};
export type LogFilterState={who:string,kind:string,period:string,from?:string,to?:string,zone?:string};
// The zone the period's days are counted in: the reader's own, as the log's day headings are (#3370).
const browserZone=()=>{ try { return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'; } catch { return 'UTC'; } };
// The last `days` calendar days in a zone, today included: the chosen range a person starts from. The days are counted
// from the day's own label, never from a UTC hour that a far-east zone has already carried into the next day (#3370).
const pastDays=(days:number,zone:string)=>{ const today=dayOf(new Date().toISOString(),zone);
 const first=new Date(Date.parse(`${today}T00:00:00Z`)-(days-1)*86400000).toISOString().slice(0,10); return {from:first,to:today}; };
// The Who filter a person just picked (#3384), kept outside the component so the field drawn again for it takes the
// focus back: a keyboard step to a person or an Agent is not dropped.
let pickedWho: string|null = null;
// Who did it, which kind of act, and when (design-reference: lgp-tools; the period and kind added by #3370). A choice
// reloads the page with every filter in its address, so a filtered log can be shared and the server reads only the
// matching rows. The reference's Card filter named the old board's Cards, which are switched off (#846); a Card of the
// Engine's board keeps its own Activity.
export function LogFilters({slug,filters,people,former=[],agents,about=[],count}:{slug:string,filters:LogFilterState,people:Option[],former?:Option[],agents:Option[],about?:Option[],
 /** How many rows match; null when that could not be read. */
 count:number|null}) {
 const {t}=useI18n(); const router=useRouter();
 const {who,kind,period}=filters;
 // A second choice made before the first address arrives builds on the first, never on the props the page was drawn
 // with, so two quick choices keep both filters in the address (#3370). The next page's props replace it.
 const chosen=useRef(filters);
 useEffect(()=>{ chosen.current=filters; },[filters]);
 const go=(next:Partial<LogFilterState>)=>{
  const all={...chosen.current,...next}; chosen.current=all;
  const params=new URLSearchParams();
  if(all.who!=='all') params.set('who',all.who);
  if(all.kind!=='all') params.set('kind',all.kind);
  // A chosen range is its two days; a named period re-counts them in the reader's zone, kept in the address with it.
  if(all.period==='range'&&all.from&&all.to){ params.set('from',all.from); params.set('to',all.to); params.set('tz',all.zone||browserZone()); }
  else if(all.period!=='all'&&all.period!=='range'){ params.set('period',all.period); params.set('tz',all.zone||browserZone()); }
  router.push(`/c/${slug}/log${params.size?`?${params}`:''}`);
 };
 const filtered=who!=='all'||kind!=='all'||period!=='all';
 // A choice made before the page finished loading still applies once it has: a field whose value differs from what the
 // page was drawn with. A filter with no option of its own (an Agent no longer listed) is drawn on a 'No longer listed'
 // option of its own, so the field shows the filter in force and choosing Everyone clears it.
 const whoField=useRef<HTMLSelectElement>(null);
 useEffect(()=>{
  const field=whoField.current; if(!field) return;
  const drawn=[...field.options].find(option=>option.defaultSelected)??field.options[0];
  if(field.value!==drawn?.value&&field.value!==who){ pickedWho=field.value; go({who:field.value}); }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 // Every arrow key of a closed select is a change of its own (#3384): the field is not mounted anew for the filter it
 // picks, so the keyboard keeps its place; once the page is drawn again with the chosen filter, the field takes the focus
 // back, unless the person has moved it elsewhere meanwhile.
 // On its first run the field is left as the person set it: a choice made before the page finished loading is the one
 // the effect above has just sent, and drawing the old filter over it would show what is no longer asked for.
 const whoDrawn=useRef(false);
 useEffect(()=>{
  const field=whoField.current; if(!field) return;
  if(whoDrawn.current&&field.value!==who) field.value=who;
  whoDrawn.current=true;
  if(pickedWho===null||pickedWho!==who) return;
  pickedWho=null;
  const focused=document.activeElement;
  if(focused&&focused!==document.body&&focused!==field&&!field.contains(focused)) return;
  field.focus();
 },[who]);
 const pickPeriod=(value:string)=>{
  if(value==='range'){ const zone=browserZone(); const {from,to}=pastDays(7,zone); go({period:'range',from,to,zone}); }
  else go({period:value,from:undefined,to:undefined,zone:value==='all'?undefined:browserZone()});
 };
 const pickDay=(which:'from'|'to',value:string)=>{
  if(!value) return;
  const other=which==='from'?chosen.current.to:chosen.current.from;
  go(which==='from'?{period:'range',from:value,to:other||value}:{period:'range',from:other||value,to:value});
 };
 return <div className="lgp-tools" role="group" aria-label={t('logFilters')}>
  <div className="lgp-field"><label htmlFor="lg-who">{t('logWho')}</label>
   <select ref={whoField} className="set-input" id="lg-who" defaultValue={who}
    onChange={event=>{ pickedWho=event.target.value; go({who:event.target.value}); }}>
    <option value="all">{t('logEveryone')}</option>
    {people.length>0&&<optgroup label={t('logPeople')}>{people.map(person=><option key={person.value} value={person.value}>{person.label}</option>)}</optgroup>}
    {former.length>0&&<optgroup label={t('logFormer')}>{former.map(person=><option key={person.value} value={person.value}>{person.label}</option>)}</optgroup>}
    {agents.length>0&&<optgroup label={t('logAgents')}>{agents.map(agent=><option key={agent.value} value={agent.value}>{agent.label}</option>)}</optgroup>}
    {about.length>0&&<optgroup label={t('logAboutAgents')}>{about.map(agent=><option key={agent.value} value={agent.value}>{agent.label}</option>)}</optgroup>}
    <option value="s">{t('logSystem')}</option>
    {who!=='all'&&who!=='s'&&![...people,...agents,...about].some(option=>option.value===who)&&<option value={who}>{t('logNotListed')}</option>}
   </select></div>
  <div className="lgp-field"><label htmlFor="lg-kind">{t('logKind')}</label>
   <select key={kind} className="set-input" id="lg-kind" defaultValue={kind} onChange={event=>go({kind:event.target.value})}>
    <option value="all">{t('logKindAll')}</option>
    {logKinds.map(each=><option key={each} value={each}>{t(logKindLabels[each])}</option>)}
    <option value={outsideKind}>{t('logKindOutside')}</option>
   </select></div>
  <div className="lgp-field"><label htmlFor="lg-period">{t('logPeriod')}</label>
   <select key={period} className="set-input" id="lg-period" defaultValue={period} onChange={event=>pickPeriod(event.target.value)}>
    <option value="all">{t('logPeriodAll')}</option>
    <option value="today">{t('logPeriodToday')}</option>
    <option value="7">{t('logPeriod7')}</option>
    <option value="30">{t('logPeriod30')}</option>
    <option value="range">{t('logPeriodRange')}</option>
   </select></div>
  {period==='range'&&<>
   <div className="lgp-field"><label htmlFor="lg-from">{t('logFromDay')}</label>
    <input key={`from-${filters.from}`} className="set-input" id="lg-from" type="date" defaultValue={filters.from} max={filters.to} onChange={event=>pickDay('from',event.target.value)}/></div>
   <div className="lgp-field"><label htmlFor="lg-to">{t('logToDay')}</label>
    <input key={`to-${filters.to}`} className="set-input" id="lg-to" type="date" defaultValue={filters.to} min={filters.from} onChange={event=>pickDay('to',event.target.value)}/></div>
  </>}
  {filtered&&<Link className="link-btn lgp-clear" href={`/c/${slug}/log`}>{t('logShowAll')}</Link>}
  <span className="lgp-count num" aria-live="polite">{count!==null&&t(...counted('logEntries',count))}</span>
 </div>;
}
