'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { noChange, useServerNow } from '@/lib/hydrated';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { dateFormatter, dayOf } from '@/lib/activity-log.mjs';
import { ShellIcon } from '@/components/shell-icon';
import type { Made } from '@/lib/agent-made';
import { dismissToast, toast } from './toast';

// Opening an Agent Lead made at your request takes its "new" mark away (#13). It is asked once the page has mounted,
// never while the page is rendered on the server or prefetched; the sidebar is then drawn again without the mark.
export function OpenedMark({company,agent}:{company:string,agent:string}) {
 const router=useRouter();
 useEffect(()=>{
  void fetch('/api/agent-opened',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,agent}),cache:'no-store'})
   .then(response=>response.ok?response.json():null).then(result=>{if(result?.opened) router.refresh();}).catch(()=>{});
 },[company,agent,router]);
 return null;
}

// A made Agent is told once to the Owner who asked for it, the first time it appears in their Conversation (#169): the
// page asks, and only the first answer raises it. "Open {Agent}" goes to its chat and takes the toast away; the toast
// itself waits six seconds, as the reference's action toast does. A reload asks again and is answered false.
export function AgentMadeToast({company,slug,agent}:{company:string,slug:string,agent:{id:string,name:string}}) {
 const {t}=useI18n(); const router=useRouter();
 useEffect(()=>{
  // The server marks the record as shown when it answers true, so that answer is the only toast this Agent raises: it is
  // raised even if this effect was cleaned up meanwhile, as React's development double effect cleans it between two asks
  // (the first answer would otherwise be dropped after the record was already marked).
  void fetch('/api/agent-toast',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,agent:agent.id}),cache:'no-store'})
   .then(response=>response.ok?response.json() as Promise<{shown?:boolean}>:null)
   .then(result=>{ if(result?.shown===true) toast(t('agentMadeToast',agent.name),{action:{label:t('agentMadeOpen',agent.name),run:()=>{ dismissToast(); openPage(`/c/${slug}/chat/${agent.id}`,router.push); }}}); })
   .catch(()=>{});
 },[company,slug,agent.id,agent.name,t,router]);
 return null;
}

// The server cannot know the reader's time zone, so it and the first browser render use UTC, hidden (globals.css); once
// hydrated the reader's own zone picks today or the day.
export const useZone=()=>useSyncExternalStore(noChange,()=>undefined,()=>'UTC' as string|undefined);
// The reader's day, which goes on while a page is left open: looked at each minute and when the page is come back to, so a
// time read yesterday never stands as today's. A part is drawn again only when the day it gave has changed. The server's draw,
// and the browser's first over it, take the day from the server's clock (lib/hydrated ServerNow).
const dayWatchers=new Set<()=>void>(); let dayTimer:ReturnType<typeof setInterval>|undefined;
const lookAtDay=()=>{ if(document.visibilityState==='visible') dayWatchers.forEach(watcher=>watcher()); };
const watchDay=(watcher:()=>void)=>{
 if(!dayWatchers.size) { dayTimer=setInterval(lookAtDay,60000); document.addEventListener('visibilitychange',lookAtDay); window.addEventListener('focus',lookAtDay); }
 dayWatchers.add(watcher);
 return ()=>{ dayWatchers.delete(watcher);
  if(!dayWatchers.size) { clearInterval(dayTimer); document.removeEventListener('visibilitychange',lookAtDay); window.removeEventListener('focus',lookAtDay); } };
};
export const useToday=(zone:string|undefined)=>{ const server=useServerNow(); const dayAt=(at:number)=>dayOf(new Date(at).toISOString(),zone);
 return useSyncExternalStore(watchDay,()=>dayAt(Date.now()),()=>dayAt(server??Date.now())); };
// A time in the reader's own zone, the one way every screen draws it (#719): in UTC and hidden on the server and the first
// browser render (globals.css), then in the reader's zone once the page hydrates, so it hydrates without a text mismatch
// outside UTC (#520, #586). On another day than today's, `orDay` gives the day in the time's place, as a card says when it was
// answered, and `withDay` the day before it, as a message in a chat that goes on for days says when it was sent (#4081).
export function ReaderTime({at,className,orDay=false,withDay=false,clock}:{at:string,className?:string,orDay?:boolean,withDay?:boolean,clock?:string}) {
 const zone=useZone(); const today=useToday(zone);
 const past=(orDay||withDay)&&today!==dayOf(at,zone);
 const text=past?withDay?`${madeDay(at,zone,today)}, ${clock??clockOf(at,zone)}`:madeDay(at,zone,today):clock??clockOf(at,zone);
 return <time className={className} dateTime={at} data-utc={zone}>{text}</time>;
}
// A sentence with a time in it (#4660): `words` says it around the time, which alone is hidden until the reader's zone is known,
// as ReaderTime's is. `format` gives the time in that zone. With no time (`at` null) the sentence is drawn as it is.
export function ReaderLine({at,words,format}:{at:string|number|null,words:(time:string)=>string,format:(at:string|number,zone:string|undefined)=>string}) {
 const zone=useZone();
 if(at===null) return words('');
 const [before,after='']=words(timeMark).split(timeMark); const date=new Date(at);
 return <>{before}<time dateTime={Number.isNaN(date.getTime())?undefined:date.toISOString()} data-utc={zone}>{format(at,zone)}</time>{after}</>;
}
const timeMark='{time}';
// The time of day in the reader's zone, one way on every screen ("2:40 PM", never "02:40 PM"), from a formatter built once (lib/activity-log dateFormatter), for a
// time drawn inside a longer line: the log's "Today · 2:40 PM", the made line's sentence, the usage reset's.
export function clockOf(at:string|Date,zone:string|undefined) {
 return dateFormatter(locale,{hour:'numeric',minute:'2-digit',timeZone:zone}).format(new Date(at));
}
// The day, its year said when it is not `today`'s (useToday).
export function madeDay(at:string,zone:string|undefined,today:string) {
 const thisYear=today.slice(0,4)===dayOf(at,zone).slice(0,4);
 return dateFormatter(locale,{day:'numeric',month:'short',...(thisYear?{}:{year:'numeric'}),timeZone:zone}).format(new Date(at));
}

// "Made on Jun 10 at the request of Omar", or today with the time (design-reference: bornText, bornHTML). The reference's
// link to the Conversation it was asked in is not drawn (#1033).
// When a person said or allowed something, as a rule's row reads it (#18) and a standing permission's (#166): today or
// yesterday with the time, else the day. Drawn in the reader's own zone once mounted, in UTC on the server.
export function useSaidWhen(at:string) {
 const {t}=useI18n(); const zone=useZone();
 const day=dayOf(at,zone); const today=useToday(zone);
 const yesterday=new Date(new Date(`${today}T00:00:00Z`).getTime()-86400000).toISOString().slice(0,10);
 const time=clockOf(at,zone);
 return {zone,when:day===today?`${t('logToday')} · ${time}`:day===yesterday?`${t('logYesterday')} · ${time}`:madeDay(at,zone,today)};
}
export function MadeLine({made,where}:{made:Made,where:'panel'|'sov'|'empty'}) {
 const {t}=useI18n(); const zone=useZone();
 const day=useToday(zone); const today=day===dayOf(made.at,zone);
 const when=today?clockOf(made.at,zone):madeDay(made.at,zone,day);
 const text=made.mine?t(today?'agentMadeTodayMine':'agentMadeOnMine',when):t(today?'agentMadeToday':'agentMadeOn',when,made.by||t('member'));
 return <p className={`born born--${where}`} data-utc={zone}><ShellIcon name="spark"/><span>{text}</span></p>;
}
// A day and a time in the reader's own zone, as the Members change log draws each change (#1351): in UTC and hidden on
// the server and the first browser render, then in the reader's zone once hydrated, as ReaderTime.
export function ReaderDateTime({at,className}:{at:string,className?:string}) {
 const zone=useZone();
 return <time className={className} dateTime={at} data-utc={zone}>{dateFormatter(locale,{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(at))}</time>;
}
