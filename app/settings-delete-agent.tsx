'use client';
import { useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { useSettingsRedraw } from './settings-redraw';
import { whileSaving } from './while-saving';

// In a file of its own, with no server action, so its component test renders it (#3518).
type Agent={id:string,name:string,is_default:boolean};
async function manage(company:string,agent:string) {
 try {
  const response=await fetch('/api/hermes-agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent})});
  if(response.ok) return '';
  return ((await response.json()) as {error?:string}).error||'hermesAgentFailed';
 } catch { return 'hermesAgentFailed'; }
}

// The danger zone's delete (reference: settingsHTML danger): the name typed again confirms it. It removes the Agent
// from this company only; the main Agent cannot be removed here.
// `after`: where the page goes once it is deleted: Settings' Agents, or the Agents place from an Agent's own page (#3707).
export function DeleteAgent({company,slug,agent,after}:{company:string,slug:string,agent:Agent,after?:string}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [open,setOpen]=useState(false); const [typed,setTyped]=useState('');
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 return <>
  <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsDelete',agent.name)}</span><span className="panel-row__d">{t('settingsDeleteD')}</span></span>
   <button type="button" className="btn btn--secondary btn--sm" id="danger-delete" aria-expanded={open} onClick={()=>{setOpen(value=>!value);setTyped('');setError('');}}>{t('settingsDeleteButton')}</button></li>
  {open&&<li className="danger-confirm" role="group" aria-label={t('settingsDelete',agent.name)}>
   <p>{t('settingsDeleteConfirm',agent.name)}</p>
   <label className="set-label" htmlFor="del-confirm">{t('settingsDeleteType',agent.name)}</label>
   <input className="set-input" id="del-confirm" type="text" dir="auto" autoComplete="off" value={typed} onChange={event=>setTyped(event.target.value)}/>
   {error&&<p className="set-err" role="alert">{t(error)}</p>}
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ document.getElementById('danger-delete')?.focus(); setOpen(false); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id="del-go" disabled={!pending&&typed.trim()!==agent.name.trim()} {...whileSaving(pending)} onClick={()=>{ if(!pending) startTransition(async()=>{ const failure=await manage(company,agent.id); setError(failure); if(!failure) redraw.to(after??settingsHref(slug,'agents')); }); }}>{t('settingsDeleteGo')}</button></div>
  </li>}
 </>;
}
