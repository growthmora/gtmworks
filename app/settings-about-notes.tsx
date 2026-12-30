'use client';
import { readOrder } from '@/lib/read-order';
import { startTransition, useRef, useState } from 'react';
import { counted } from '@/lib/i18n.mjs';
import { useI18n } from '@/lib/i18n-client';
import { SettingsIcon } from './settings-icons';
import type { WhatsNewEntry } from '@/lib/updates.mjs';

// Each entry's day, as its file in lib/whats-new/ writes it, in English. It is a day, not a moment: read in UTC so
// no time zone moves it. One formatter for every row: making one costs more than the row.
const formats=new Map<string,Intl.DateTimeFormat>();
function day(date:string,locale:string) {
 if(!formats.has(locale)) formats.set(locale,new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}));
 return formats.get(locale)!.format(new Date(`${date}T00:00:00Z`));
}
export const AboutNotes=({entries,locale}:{entries:WhatsNewEntry[],locale:string})=><ul className="ab-notes">{entries.map(item=>
 <li className="panel-row ab-note" key={item.issue}><span className="panel-row__text">
  <span className="panel-row__t">{item.en.title}</span><span className="panel-row__d">{item.en.body}</span></span>
  <time className="panel-row__meta" dateTime={item.date}>{day(item.date,locale)}</time></li>)}</ul>;

// The changes before the newest few (#4510): hundreds of rows nobody sees until they open this one, so they are read
// (GET /api/whats-new) as it is pointed at, focused or opened, and drawn then. They follow the last one About shows, so a tab from
// before an update repeats none. A read that failed says so, and opening the row again reads again.
export function OlderAboutNotes({count,last,locale}:{count:number,last:number,locale:string}) {
 const {t}=useI18n(); const [older,setOlder]=useState<WhatsNewEntry[]|'reading'|'failed'>('reading'); const asked=useRef(false); const [reads]=useState(readOrder);
 const ask=()=>{
  if(asked.current) return;
  asked.current=true; setOlder('reading');
  reads.ask(()=>fetch('/api/whats-new',{cache:'no-store'}).then(async response=>response.ok?(await response.json() as {entries:WhatsNewEntry[]}).entries:null),
   entries=>startTransition(()=>setOlder(entries.slice(entries.findIndex(item=>item.issue===last)+1))),{failed:()=>{ asked.current=false; setOlder('failed'); }});
 };
 return <details className="ab-older" onToggle={event=>{ if(event.currentTarget.open) ask(); }}>
  <summary className="panel-row" onPointerEnter={ask} onFocus={ask}><span className="panel-row__t od-fill">{t(...counted('aboutWhatsNewOlder',count))}</span><SettingsIcon name="forward" className="ab-older__chev"/></summary>
  {older==='reading'?<p className="panel-empty" role="status">{t('settingsPartReading')}</p>:older==='failed'?<p className="panel-empty" role="alert">{t('somethingWentWrongCheckYourConnectionAndTryAgain')}</p>
   :<AboutNotes entries={older} locale={locale}/>}</details>;
}
