'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { toast } from './toast';
import { useSettingsRedraw } from './settings-redraw';
import { useStaleRow } from './member-row-answer';
import { whileSaving } from './while-saving';

export type SaveSwitch=(company:string,target:string,agent:string,visible:boolean)=>Promise<string>;

// One Member × Agent switch, kept as the database holds it. It turns at once and goes back, with the reason, when the
// database refuses or the save cannot be sent; a refusal that means the row is stale (the Member gone, the reader's Role
// lowered, #3465) is told in a toast while the table is drawn again. `saved` hears each change the database kept (the
// made card's count, #1548).
export function AgentSwitch({company,target,agent,agentName,personName,on,label,save,saved}:{company:string,target:string,agent:string,agentName:string,personName:string,on:boolean,label:string,save:SaveSwitch,saved?:(on:boolean)=>void}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw(); const stale=useStaleRow();
 const [checked,setChecked]=useState(on); const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 // The table reads its access again after a change, and a refresh can bring another Manager's change: a switch shows the
 // value it is given now, and keeps the one it turned to while its own save is still on its way.
 const given=useRef(on); const waiting=useRef(false);
 useEffect(()=>{
  if(pending) return;
  if(given.current!==on) { given.current=on; waiting.current=true; }
  if(!waiting.current) return;
  waiting.current=false; setChecked(on);
 },[on,pending]);
 return <><button type="button" className="switch" role="switch" aria-checked={checked} aria-label={label} {...whileSaving(pending)} onClick={()=>{ if(!pending) startTransition(async()=>{
  const next=!checked; setChecked(next); setError('');
  // A save that throws, rather than answers, turns back here and says so instead of leaving the transition for the
  // app's error page (#1406): one the browser could not send (fetch's TypeError) as no connection, any other as refused.
  const failure=await save(company,target,agent,next).catch((thrown:unknown)=>thrown instanceof TypeError?'agentVisibilityNotSent':'agentVisibilityFailed');
  if(failure) { setChecked(!next); if(!stale(failure,personName)) setError(failure); }
  else { toast(t(next?'settingsAgentShown':'settingsAgentHidden',agentName,personName),{icon:next?'check':'x'}); saved?.(next); redraw.inPlace(); }
 }); }}/>{error&&<span className="set-err" role="alert">{t(error)}</span>}</>;
}
