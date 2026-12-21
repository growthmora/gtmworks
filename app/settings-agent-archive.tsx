'use client';
import { useEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { seedDraft, setDraftValue, useDraftValue } from './settings-draft';

// Archiving an Agent's idle Conversations (#1470): the Engine's own sweep of stale sessions, drawn on the Agent's page for
// a Manager and up, whom alone the page shows it to. The switch is `sessions.auto_archive` and the days are
// `sessions.auto_archive_days` of the Agent's own profile, both held in the page's draft (`archive.on`, `archive.days`) and
// saved with the bar as one `archive` change. The days stay drawn while it is off, read-only, so turning it on again shows
// what the Engine holds. A Conversation the Engine archives is restored as any archived one. #3912 offers 12 hours too,
// which the Engine holds as 0.5 day.
const validDays=/^(0\.5|[1-9]\d{0,5})$/;
export function AgentArchive({agent,on,days}:{agent:string,on:boolean,days:number}) {
 const {t}=useI18n();
 const switched=useDraftValue(agent,'archive.on',on?'on':'off')==='on';
 const count=useDraftValue(agent,'archive.days',String(days));
 // The last valid count in the field: what a value the controls would not take gives way to on blur.
 const lastValid=useRef(String(days));
 useEffect(()=>{ if(validDays.test(count)) lastValid.current=count; },[count]);
 // The draft starts from what the Engine holds, once for this Agent; a read that changed while nothing is unsaved wins.
 useEffect(()=>{ seedDraft(agent,{'archive.on':on?'on':'off','archive.days':String(days)}); },[agent,on,days]);
 return <ul className="panel-card">
  <li className="panel-row">
   <span className="panel-row__text"><span className="panel-row__t" id="set-archive-t">{t('settingsArchiveIdle')}</span>
    <span className="panel-row__d" id="set-archive-d">{switched?t('settingsArchiveIdleHint'):t('settingsArchiveOff')}</span></span>
   <button type="button" className="switch" role="switch" id="set-archive" aria-checked={switched} aria-labelledby="set-archive-t" aria-describedby="set-archive-d"
    onClick={()=>setDraftValue(agent,'archive.on',switched?'off':'on')}/>
  </li>
  <li className="panel-row"><span className="panel-row__text"><label className="panel-row__t" htmlFor="set-archive-days">{t('settingsArchiveDays')}</label></span>
   <span className="vc-row"><input className="set-input" id="set-archive-days" type="number" inputMode="decimal" min={0.5} max={999999} step={0.5} dir="ltr" value={count} disabled={!switched}
     aria-describedby="set-archive-unit" onChange={event=>setDraftValue(agent,'archive.days',event.target.value)}
     // What is typed is kept as typed; a field that is not 12 hours or whole days from 1 to 999999 (empty, 1.5, 1000000)
     // puts back the last valid count it held, never a changed reading of what was typed.
     onBlur={()=>{ if(!validDays.test(count)) setDraftValue(agent,'archive.days',lastValid.current); }}/>
    <button type="button" className="btn btn--secondary btn--sm" id="set-archive-12h" disabled={!switched} aria-pressed={count==='0.5'}
     onClick={()=>setDraftValue(agent,'archive.days','0.5')}>{t('settingsArchive12Hours')}</button>
    <span className="panel-row__d" id="set-archive-unit">{t('settingsArchiveDaysUnit')}</span></span>
  </li>
 </ul>;
}
