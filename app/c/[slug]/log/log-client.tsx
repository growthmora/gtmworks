'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { dayOf, daysBack, groupByDay } from '@/lib/activity-log.mjs';
import { workDate } from '@/lib/work-date.mjs';
import Link from '@/lib/link';
import { clockOf, useZone } from '@/app/agent-made';

// The days are grouped and named in the reader's own zone, by the one reader-zone rule (app/agent-made.tsx useZone): in
// UTC and hidden on the server and the first browser render (log.css, globals.css), the reader's zone once hydrated.
// Today, Yesterday, then the weekday and date (design-reference: dayName).
function useDayName() {
 const {t,language}=useI18n(); const zone=useZone();
 const today=dayOf(new Date().toISOString(),zone);
 return {zone,name:(day:string)=>{
  const back=daysBack(day,today);
  if(back===0) return t('logToday');
  if(back===1) return t('logYesterday');
  return workDate(`${day}T12:00:00Z`,language,{weekday:language==='ar'?'long':'short',day:'numeric',month:language==='ar'?'long':'short'});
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
 const {zone,name}=useDayName(); const {language}=useI18n();
 const time=clockOf(value,language,zone,'numeric');
 return <time className={className} dateTime={value} data-utc={zone}>{name(dayOf(value,zone))} · {time}</time>;
}

// The day alone, named as the log names it: a Conversation's file says the day it was sent (#1331).
export function FeedDay({value,className}:{value:string,className?:string}) {
 const {zone,name}=useDayName();
 return <time className={className} dateTime={value} data-utc={zone}>{name(dayOf(value,zone))}</time>;
}

type Option={value:string,label:string};
// Who did it (design-reference: lgp-tools). A choice reloads the page with the filter in its address, so a filtered log
// can be shared and the server reads only the matching rows. The reference's Card filter named the old board's Cards,
// which are switched off (#846); a Card of the Engine's board keeps its own Activity.
export function LogFilters({slug,who,people,agents,about=[],count}:{slug:string,who:string,people:Option[],agents:Option[],about?:Option[],count:number}) {
 const {t}=useI18n(); const router=useRouter();
 const go=(nextWho:string)=>router.push(`/c/${slug}/log${nextWho!=='all'?`?${new URLSearchParams({who:nextWho})}`:''}`);
 const filtered=who!=='all';
 // A choice made before the page finished loading still applies once it has: a field whose value differs from what the
 // page was drawn with. A filter with no option of its own (an Agent no longer listed) is drawn on a 'No longer listed'
 // option of its own, so the field shows the filter in force and choosing Everyone clears it.
 const whoField=useRef<HTMLSelectElement>(null);
 useEffect(()=>{
  const field=whoField.current; if(!field) return;
  const drawn=[...field.options].find(option=>option.defaultSelected)??field.options[0];
  if(field.value!==drawn?.value&&field.value!==who) go(field.value);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 return <div className="lgp-tools" role="group" aria-label={t('logFilters')}>
  <div className="lgp-field"><label htmlFor="lg-who">{t('logWho')}</label>
   <select ref={whoField} key={who} className="set-input" id="lg-who" defaultValue={who} onChange={event=>go(event.target.value)}>
    <option value="all">{t('logEveryone')}</option>
    {people.length>0&&<optgroup label={t('logPeople')}>{people.map(person=><option key={person.value} value={person.value}>{person.label}</option>)}</optgroup>}
    {agents.length>0&&<optgroup label={t('logAgents')}>{agents.map(agent=><option key={agent.value} value={agent.value}>{agent.label}</option>)}</optgroup>}
    {about.length>0&&<optgroup label={t('logAboutAgents')}>{about.map(agent=><option key={agent.value} value={agent.value}>{agent.label}</option>)}</optgroup>}
    <option value="s">{t('logSystem')}</option>
    {who!=='all'&&who!=='s'&&![...people,...agents,...about].some(option=>option.value===who)&&<option value={who}>{t('logNotListed')}</option>}
   </select></div>
  {filtered&&<Link className="link-btn lgp-clear" href={`/c/${slug}/log`}>{t('logShowAll')}</Link>}
  <span className="lgp-count num" aria-live="polite">{t(...counted('logEntries',count))}</span>
 </div>;
}
