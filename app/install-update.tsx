'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useRef, useState } from 'react';
import { useFocusNext } from './while-saving';
import { useI18n } from '@/lib/i18n-client';
import { running, type InstallUpdateState } from '@/lib/update-progress.mjs';

export type { InstallUpdateState };
// Update now (#443, ADR 0058), for the install owner (#917), in the updates window (app/update-ready.tsx, #3409): while a
// newer version is offered and the install owner leaves the button on, the button that asks for it, warned first. The
// app only records the request; the updater on the host chooses the version and runs it. The request's attempt goes to
// the page's following of the update (app/update-progress.tsx, #3098), which the window shows at once and follows to its
// end. Anyone else reads nothing and sees nothing; a failed read shows nothing.
// The result the install owner saw in the window, by its time, kept in this browser.
export const seenKey='gtmworks-update-seen';
// Said when a request is recorded (its state, attempt and generation), and when the install owner has seen a result.
export const askedEvent='gtmworks:update-asked', seenEvent='gtmworks:update-seen';
// A request is recorded and answers the one it recorded: its state, and the attempt and generation the progress window
// follows (#3098, #3168).
export type AskedDetail={state:'requested'|'updating',attempt?:number,generation?:number};
// A release by its tag; a main build by the start of its digest.
export const versionName=(version:string|null)=>version?.startsWith('main@sha256:')?`main · ${version.slice(12,19)}`:version||'';
async function readState():Promise<InstallUpdateState|null> {
 try {
  const response=await fetch('/api/install-update',{cache:'no-store'});
  return response.ok?await response.json() as InstallUpdateState|null:null;
 } catch { return null; }
}
const seenNow=()=>{ try { return localStorage.getItem(seenKey); } catch { return null; } };

export default function InstallUpdate({initial,onAsked}:{initial?:InstallUpdateState|null,onAsked?:()=>void}) {
 const {t}=useI18n();
 const [update,setUpdate]=useState<InstallUpdateState|null|undefined>(initial);
 const [seen,setSeen]=useState<string|null>(seenNow);
 const [asking,setAsking]=useState(false);
 // The button and the question stand in each other's place: the keyboard goes with them, to Cancel as the question opens.
 const focusNext=useFocusNext(); const part=useRef<HTMLDivElement>(null);
 const [pending,setPending]=useState(false);
 const [problem,setProblem]=useState<'updateRequestFailed'|'updateButtonOff'|'updateFailedRecently'|null>(null);
 // The window passes each state it follows: a later one replaces this one, save a request this button recorded that the
 // state passed has not caught up with yet, so Update now does not come back while the request waits for the host.
 const [given,setGiven]=useState(initial); const [reads]=useState(readOrder);
 if(initial!==given) {
  setGiven(initial);
  const ahead=!!update&&running(update.state)&&!running(initial?.state??'idle')&&(update.attempt??0)>(initial?.attempt??0);
  if(initial!==undefined&&!ahead) setUpdate(initial);
 }
 useEffect(()=>{
  if(initial!==undefined) return;
  return reads.ask(()=>readState(),setUpdate,{failed:()=>setUpdate(null)});
 },[initial,reads]);
 useEffect(()=>{
  const closed=()=>setSeen(seenNow());
  window.addEventListener(seenEvent,closed);
  return ()=>window.removeEventListener(seenEvent,closed);
 },[]);
 if(!update) return null;
 const ask=async()=>{
  setPending(true); setProblem(null);
  try {
   const response=await fetch('/api/install-update',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
   const body=await response.json().catch(()=>({})) as {state?:InstallUpdateState['state'],attempt?:number,generation?:number,error?:string};
   if(response.ok&&(body.state==='requested'||body.state==='updating')) {
    // The request recorded is the newest state: a read asked before it does not bring Update now back.
    reads.fence(); setAsking(false); setUpdate({...update,state:body.state,attempt:body.attempt,generation:body.generation??update.generation});
    window.dispatchEvent(new CustomEvent<AskedDetail>(askedEvent,{detail:{state:body.state,attempt:body.attempt,generation:body.generation}}));
    onAsked?.();
   } else setProblem(body.error==='updateButtonOff'||body.error==='updateFailedRecently'?body.error:'updateRequestFailed');
  } catch { setProblem('updateRequestFailed'); }
  setPending(false);
 };
 // Nothing newer on the channel (#468): the window says so, and Update now waits until the install owner has seen it, so
 // the same offer does not come straight back. While an update runs, the window follows it and nothing is asked again.
 const canAsk=update.button&&!running(update.state)&&!(update.state==='current'&&seen!==update.changedAt);
 if(!canAsk&&!problem) return null;
 return <div className="install-update" aria-live="polite" ref={part}>
  {canAsk&&!asking&&<button type="button" className="btn btn--primary" onClick={()=>{ focusNext(()=>part.current?.querySelector<HTMLElement>('[role="group"] button')); setAsking(true); }}>{t('updateNow')}</button>}
  {canAsk&&asking&&<div className="install-update__ask" role="group" aria-label={t('updateNow')}>
   <p className="install-update__line">{t('updateNowAsk')}</p>
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary" disabled={pending} onClick={()=>{ focusNext(()=>part.current?.querySelector<HTMLElement>(':scope > button')); setAsking(false); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" aria-busy={pending} disabled={pending} onClick={ask}>{t('updateNow')}</button>
   </div></div>}
  {problem&&<p className="install-update__line set-err" role="alert">{t(problem)}</p>}
 </div>;
}
