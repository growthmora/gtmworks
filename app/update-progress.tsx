'use client';
import './update-progress.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { followRead, measured, outcomeOf, running, stageSteps, type InstallUpdateState } from '@/lib/update-progress.mjs';
import { askedEvent, seenEvent, seenKey, versionName, type AskedDetail } from './install-update';

// Update now's progress window (#3098, decisions 0189 and 0190), the install owner's alone (#917): one window, docked at
// the foot of the page beside the sidebar so it never covers what the page offers (a Conversation's composer, a
// phone's controls), that minimizes to a strip there and comes back with the same attempt. It reads the state the
// updater on the host writes (/api/install-update) and shows only what the host reported: the stage, a bar measured from
// a count of a known total (else a bar with no percentage), and how the attempt ended, kept until the install owner
// closes it. It asks for nothing: Update now is asked in Update ready (app/install-update.tsx), and the window opens
// when it is. Losing contact while gtmworks restarts keeps the last confirmed state and reads again by itself.
const viewKey='gtmworks-update-view';
// Read every few seconds while an update runs; after a failed read the wait grows, up to the longest.
const beat=3000, longest=10000;
type Read={state:InstallUpdateState|null}|{lost:true};
async function readState():Promise<Read> {
 try {
  const response=await fetch('/api/install-update',{cache:'no-store'});
  if(response.ok) return {state:await response.json() as InstallUpdateState|null};
  return response.status===401?{state:null}:{lost:true};
 } catch { return {lost:true}; }
}
const store={
 get:(key:string)=>{ try { return localStorage.getItem(key); } catch { return null; } },
 set:(key:string,value:string)=>{ try { localStorage.setItem(key,value); } catch { /* the window opens again next time */ } },
};
// The attempt a minimized window belongs to: a later attempt opens it again.
const attemptKey=(state:InstallUpdateState)=>typeof state.attempt==='number'?`attempt:${state.attempt}`:`at:${state.changedAt}`;
const stageWords={download:'updateStageDownload',backup:'updateStageBackup',install:'updateStageInstall',start:'updateStageStart',check:'updateStageCheck'} as const;
const reasonWords={space:'updateReasonSpace',interrupted:'updateReasonInterrupted',download:'updateReasonDownload',backup:'updateReasonBackup',install:'updateReasonInstall',start:'updateReasonStart',check:'updateReasonCheck',unknown:'updateReasonUnknown'} as const;
// The word of a stage the host named, or null for a name this page does not know.
const stageWord=(name:unknown)=>typeof name==='string'&&name in stageWords?stageWords[name as keyof typeof stageWords]:null;
const recoveryWords={kept:['updateRecoveryKept','updateRecoveryKeptUnknown'],restored:['updateRecoveryRestored','updateRecoveryRestoredUnknown'],unconfirmed:['updateRecoveryUnconfirmed','updateRecoveryUnconfirmedUnknown']} as const;
const stepWords={done:'updateStepDone',now:'updateStepNow',next:'updateStepNext'} as const;

export default function UpdateProgress({initial}:{initial?:InstallUpdateState|null}) {
 const {t}=useI18n();
 const [update,setUpdate]=useState<InstallUpdateState|null|undefined>(initial);
 const [lost,setLost]=useState(false);
 const [seen,setSeen]=useState<string|null>(()=>store.get(seenKey));
 const [minimized,setMinimized]=useState<string|null>(()=>store.get(viewKey));
 const misses=useRef(0);
 const moved=useRef<'min'|'open'|null>(null);
 const restore=useRef<HTMLButtonElement>(null), minimize=useRef<HTMLButtonElement>(null);
 const take=useCallback((read:Read)=>{
  if('lost' in read) { misses.current++; setLost(true); return; }
  misses.current=0; setLost(false);
  setUpdate(previous=>{
   // Nothing for this person: nothing is shown. While an attempt it followed runs, gtmworks restarting can answer that
   // for a moment (its sign-in service not up yet): that is a lost read, not the end of the update.
   if(read.state===null) { if(previous&&running(previous.state)) { misses.current++; setLost(true); return previous; } return null; }
   return followRead(previous,read.state);
  });
 },[]);
 // Reads overlap (the beat, the page shown again, Update now): each is numbered when sent, and its answer counts only when
 // no later read was answered before it and it was sent after the last request, so an older answer, or one from before
 // the request, never replaces what the page already follows (#3168).
 const sent=useRef(0), answered=useRef(0), asked=useRef(0);
 const read=useCallback(async()=>{
  const number=++sent.current;
  const answer=await readState();
  return ()=>{ if(number<=answered.current||number<=asked.current) return; answered.current=number; take(answer); };
 },[take]);
 useEffect(()=>{
  if(initial!==undefined) return;
  let live=true;
  void read().then(apply=>{ if(live) apply(); });
  return ()=>{ live=false; };
 },[initial,read]);
 // Update now was just asked for (Update ready): the window opens on the new attempt at once, then reads the host.
 useEffect(()=>{
  const onAsked=(event:Event)=>{
   const detail=(event as CustomEvent<AskedDetail>).detail;
   asked.current=sent.current;
   if(detail) setUpdate(previous=>followRead(previous,{button:true,version:null,...previous,state:detail.state,attempt:detail.attempt,generation:detail.generation??previous?.generation,changedAt:new Date().toISOString(),stage:null,recovery:null,reason:null}));
   void read().then(apply=>apply());
  };
  const acknowledged=()=>setSeen(store.get(seenKey));
  window.addEventListener(askedEvent,onAsked); window.addEventListener(seenEvent,acknowledged);
  return ()=>{ window.removeEventListener(askedEvent,onAsked); window.removeEventListener(seenEvent,acknowledged); };
 },[read]);
 const following=!!update&&running(update.state);
 // A first read that failed (gtmworks restarting as the page loaded) is no answer: it is tried again the same way.
 const retrying=update===undefined&&lost;
 // While an update runs (or a read was lost while it ran) it is read again on a steady beat, waiting longer after each
 // read that failed, and at once when the page is shown again.
 useEffect(()=>{
  if(!following&&!retrying) return;
  let live=true, timer:ReturnType<typeof setTimeout>|undefined;
  const next=()=>{ timer=setTimeout(()=>void read().then(apply=>{ if(!live) return; apply(); next(); }),Math.min(longest,beat*(1+misses.current))); };
  const shown=()=>{ if(document.visibilityState==='visible') void read().then(apply=>{ if(live) apply(); }); };
  next(); document.addEventListener('visibilitychange',shown);
  return ()=>{ live=false; clearTimeout(timer); document.removeEventListener('visibilitychange',shown); };
 },[following,retrying,read]);
 const outcome=update?outcomeOf(update):null;
 const shownResult=!!update&&!!outcome&&seen!==update.changedAt;
 const visible=!!update&&(following||shownResult);
 const small=!!update&&minimized===attemptKey(update);
 // Focus follows the person's own minimize or restore, to the control that undoes it.
 useLayoutEffect(()=>{
  if(moved.current==='min') restore.current?.focus();
  if(moved.current==='open') minimize.current?.focus();
  moved.current=null;
 },[small]);
 if(!update||!visible) return null;
 const minimizeWindow=()=>{ moved.current='min'; const key=attemptKey(update); store.set(viewKey,key); setMinimized(key); };
 const restoreWindow=()=>{ moved.current='open'; store.set(viewKey,''); setMinimized(''); };
 const acknowledge=()=>{ store.set(seenKey,update.changedAt); setSeen(update.changedAt); window.dispatchEvent(new Event(seenEvent)); };
 const bar=measured(update);
 const steps=stageSteps(update);
 const stage=update.state==='updating'?stageWord(update.stage?.name):null;
 const measure=bar?t(bar.unit==='engines'?'updateMeasuredEngines':'updateMeasuredChecks',bar.done,bar.total):null;
 const version=outcome?.version?versionName(outcome.version):null;
 const title=update.state==='requested'?t('updateWaitingTitle'):following?t('updatingTitle')
  :outcome?.kind==='updated'?t('updateDoneTitle'):outcome?.kind==='current'?t('updateCurrentTitle'):t('updateFailedTitle');
 const stripText=update.state==='requested'?t('updateStripWaiting'):stage?t('updateStripStage',t(stage)):following?t('updatingTitle'):title;
 // The bar: a share of a count the host made, or, with no known total, one that moves with no percentage.
 const progress=following&&<div className={`update-bar${bar?'':' is-unknown'}`} role="progressbar" aria-label={t('updateProgressLabel')}
  aria-valuemin={bar?0:undefined} aria-valuemax={bar?.total} aria-valuenow={bar?.done} aria-valuetext={measure??(stage?t(stage):title)}>
  <span className="update-bar__fill" style={bar?{inlineSize:`${bar.percent}%`}:undefined}/>
 </div>;
 if(small) return <div className="update-dock"><div className="update-strip" role="region" aria-label={t('updateProgressLabel')}>
  <span className="update-strip__text" role="status">{stripText}{lost&&following?` · ${t('updateStripReconnecting')}`:''}</span>
  {progress}
  <button ref={restore} type="button" className="btn btn--secondary btn--sm" onClick={restoreWindow}>{t('updateRestore')}</button>
 </div></div>;
 return <div className="update-dock"><section className="update-window" role="region" aria-labelledby="update-window-title" onKeyDown={(event:KeyboardEvent)=>{ if(event.key==='Escape') { event.stopPropagation(); minimizeWindow(); } }}>
  <header className="update-window__head">
   <h2 id="update-window-title" className="update-window__title">{title}</h2>
   <button ref={minimize} type="button" className="circle-btn" aria-label={t('updateMinimize')} title={t('updateMinimize')} onClick={minimizeWindow}><ShellIcon name="chevronDown"/></button>
  </header>
  <div className="update-window__body">
   {update.state==='requested'&&<p className="update-window__line" role="status">{t('updateWaitingLine')}</p>}
   {update.state==='updating'&&<p className="update-window__line update-window__now" role="status">{stage?t(stage):t('updatingTitle')}{measure&&<span className="update-window__measure"> · {measure}</span>}</p>}
   {progress}
   {update.state==='updating'&&!stage&&<p className="update-window__note">{t('updateNoStages')}</p>}
   {stage&&!bar&&<p className="update-window__note">{t('updateUnmeasured')}</p>}
   {steps.length>0&&<ol className="update-steps">{steps.map(([name,step])=><li key={name} className={`update-steps__step is-${step}`} aria-current={step==='now'?'step':undefined}>
    <span className="update-steps__mark" aria-hidden="true">{step==='done'&&<ShellIcon name="check"/>}</span>
    <span>{t(stageWords[name])}</span><span className="sr-only"> ({t(stepWords[step])})</span></li>)}</ol>}
   {lost&&following&&<p className="update-window__line update-window__lost" role="status">{t('updateReconnecting')}</p>}
   {shownResult&&outcome?.kind!=='failed'&&<div className="update-window__result" role="status">
    {version&&<p className="update-window__line">{t('updateRunningVersion',version)}</p>}
    {outcome?.kind==='current'&&<p className="update-window__line">{t('updateIsNewest')}</p>}
   </div>}
   {shownResult&&outcome?.kind==='failed'&&<div className="update-window__result" role="alert">
    {stageWord(outcome.stage)&&<p className="update-window__line">{t('updateStoppedAt',t(stageWord(outcome.stage)!))}</p>}
    <p className="update-window__line">{t(reasonWords[outcome.reason as keyof typeof reasonWords]??'updateReasonUnknown')}</p>
    <p className="update-window__line">{(([known,unknown])=>version?t(known,version):t(unknown))(recoveryWords[outcome.recovery as keyof typeof recoveryWords])}</p>
    <p className="update-window__note">{t(outcome.next==='retry'?'updateNextRetry':'updateNextRepair')}</p>
   </div>}
  </div>
  {shownResult&&<footer className="update-window__foot">
   {outcome?.kind==='updated'&&<button type="button" className="btn btn--secondary" onClick={()=>{ acknowledge(); location.reload(); }}>{t('updateReload')}</button>}
   <button type="button" className="btn btn--primary" onClick={acknowledge}>{t('close')}</button>
  </footer>}
 </section></div>;
}
