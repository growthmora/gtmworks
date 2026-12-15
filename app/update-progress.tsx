'use client';
import './update-progress.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { followRead, measured, outcomeOf, running, stageSteps, type InstallUpdateState } from '@/lib/update-progress.mjs';
import { askedEvent, versionName, type AskedDetail } from './install-update';

// An update's progress (#3098, decisions 0189 and 0190), the install owner's alone (#917), in the updates window the
// sidebar item opens (app/update-ready.tsx, #3409): nothing of it sits on the page, so no update moves a Conversation's
// composer or any page control. It reads the state the updater on the host writes (/api/install-update) and shows only
// what the host reported: the stage, a bar measured from a count of a known total (else a bar with no percentage), and
// how the attempt ended. It asks for nothing: Update now is asked in the window (app/install-update.tsx). Losing contact
// while gtmworks restarts keeps the last confirmed state and reads again by itself.

// Read every few seconds while an update runs; after a failed read the wait grows, up to the longest. With none running
// it is read once a minute, so an automatic update that starts is seen.
const beat=3000, longest=10000, idleBeat=60000;
type Read={state:InstallUpdateState|null}|{lost:true};
async function readState():Promise<Read> {
 try {
  const response=await fetch('/api/install-update',{cache:'no-store'});
  if(response.ok) return {state:await response.json() as InstallUpdateState|null};
  return response.status===401?{state:null}:{lost:true};
 } catch { return {lost:true}; }
}
const stageWords={download:'updateStageDownload',backup:'updateStageBackup',install:'updateStageInstall',start:'updateStageStart',check:'updateStageCheck'} as const;
const reasonWords={space:'updateReasonSpace',interrupted:'updateReasonInterrupted',unfinished:'updateReasonUnfinished',download:'updateReasonDownload',backup:'updateReasonBackup',install:'updateReasonInstall',start:'updateReasonStart',check:'updateReasonCheck',unknown:'updateReasonUnknown'} as const;
// The word of a stage the host named, or null for a name this page does not know.
const stageWord=(name:unknown)=>typeof name==='string'&&name in stageWords?stageWords[name as keyof typeof stageWords]:null;
const recoveryWords={kept:['updateRecoveryKept','updateRecoveryKeptUnknown'],restored:['updateRecoveryRestored','updateRecoveryRestoredUnknown'],unconfirmed:['updateRecoveryUnconfirmed','updateRecoveryUnconfirmedUnknown']} as const;
const nextWords={retry:'updateNextRetry',repair:'updateNextRepair',finish:'updateNextFinish'} as const;
const stepWords={done:'updateStepDone',now:'updateStepNow',next:'updateStepNext'} as const;

// The update the install owner's page follows: undefined until the first read, null when there is nothing for them, and
// `lost` while a read fails. Only the install owner reads it.
export function useInstallUpdate(installOwner:boolean,initial?:InstallUpdateState|null) {
 const [update,setUpdate]=useState<InstallUpdateState|null|undefined>(initial);
 const [lost,setLost]=useState(false);
 const misses=useRef(0);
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
  if(!installOwner||initial!==undefined) return;
  let live=true;
  void read().then(apply=>{ if(live) apply(); });
  return ()=>{ live=false; };
 },[installOwner,initial,read]);
 // Update now was just asked for: the page follows the new attempt at once, then reads the host.
 useEffect(()=>{
  if(!installOwner) return;
  const onAsked=(event:Event)=>{
   const detail=(event as CustomEvent<AskedDetail>).detail;
   asked.current=sent.current;
   if(detail) setUpdate(previous=>followRead(previous,{button:true,version:null,...previous,state:detail.state,attempt:detail.attempt,generation:detail.generation??previous?.generation,changedAt:new Date().toISOString(),stage:null,recovery:null,reason:null}));
   void read().then(apply=>apply());
  };
  window.addEventListener(askedEvent,onAsked);
  return ()=>window.removeEventListener(askedEvent,onAsked);
 },[installOwner,read]);
 const following=!!update&&running(update.state);
 const loaded=update!==undefined;
 // While an update runs it is read again on a steady beat, waiting longer after each read that failed; with none running,
 // once a minute; and at once when the page is shown again.
 useEffect(()=>{
  if(!installOwner||!loaded&&!lost) return;
  let live=true, timer:ReturnType<typeof setTimeout>|undefined;
  const wait=()=>following||!loaded?Math.min(longest,beat*(1+misses.current)):idleBeat;
  const next=()=>{ timer=setTimeout(()=>void read().then(apply=>{ if(!live) return; apply(); next(); }),wait()); };
  const shown=()=>{ if(document.visibilityState==='visible') void read().then(apply=>{ if(live) apply(); }); };
  next(); document.addEventListener('visibilitychange',shown);
  return ()=>{ live=false; clearTimeout(timer); document.removeEventListener('visibilitychange',shown); };
 },[installOwner,following,loaded,lost,read]);
 return {update,lost};
}

// What the updates window shows of the update: while it runs, its stage, bar and steps; once it ended (when `ended` says
// to show it), how, with the reason and what to do for a failure.
export default function UpdateProgress({update,lost,ended}:{update:InstallUpdateState,lost:boolean,ended:boolean}) {
 const {t}=useI18n();
 const following=running(update.state);
 const outcome=outcomeOf(update);
 const shownResult=ended&&!!outcome;
 if(!following&&!shownResult) return null;
 const bar=measured(update);
 const steps=stageSteps(update);
 const stage=update.state==='updating'?stageWord(update.stage?.name):null;
 const measure=bar?t(bar.unit==='engines'?'updateMeasuredEngines':'updateMeasuredChecks',bar.done,bar.total):null;
 const version=outcome?.version?versionName(outcome.version):null;
 const title=update.state==='requested'?t('updateWaitingTitle'):following?t('updatingTitle')
  :outcome?.kind==='updated'?t('updateDoneTitle'):outcome?.kind==='current'?t('updateCurrentTitle'):t('updateFailedTitle');
 return <section className="update-progress" aria-labelledby="update-progress-title">
  <h3 id="update-progress-title" className="update-progress__title">{title}</h3>
  {update.state==='requested'&&<p className="update-progress__line" role="status">{t('updateWaitingLine')}</p>}
  {update.state==='updating'&&<p className="update-progress__line update-progress__now" role="status">{stage?t(stage):t('updatingTitle')}{measure&&<span className="update-progress__measure"> · {measure}</span>}</p>}
  {/* The bar: a share of a count the host made, or, with no known total, one that moves with no percentage. */}
  {following&&<div className={`update-bar${bar?'':' is-unknown'}`} role="progressbar" aria-label={t('updateProgressLabel')}
   aria-valuemin={bar?0:undefined} aria-valuemax={bar?.total} aria-valuenow={bar?.done} aria-valuetext={measure??(stage?t(stage):title)}>
   <span className="update-bar__fill" style={bar?{inlineSize:`${bar.percent}%`}:undefined}/>
  </div>}
  {update.state==='updating'&&!stage&&<p className="update-progress__note">{t('updateNoStages')}</p>}
  {stage&&!bar&&<p className="update-progress__note">{t('updateUnmeasured')}</p>}
  {steps.length>0&&<ol className="update-steps">{steps.map(([name,step])=><li key={name} className={`update-steps__step is-${step}`} aria-current={step==='now'?'step':undefined}>
   <span className="update-steps__mark" aria-hidden="true">{step==='done'&&<ShellIcon name="check"/>}</span>
   <span>{t(stageWords[name])}</span><span className="sr-only"> ({t(stepWords[step])})</span></li>)}</ol>}
  {lost&&following&&<p className="update-progress__line update-progress__lost" role="status">{t('updateReconnecting')}</p>}
  {shownResult&&outcome?.kind!=='failed'&&<div className="update-progress__result" role="status">
   {version&&<p className="update-progress__line">{t('updateRunningVersion',version)}</p>}
   {outcome?.kind==='current'&&<p className="update-progress__line">{t('updateIsNewest')}</p>}
  </div>}
  {shownResult&&outcome?.kind==='failed'&&<div className="update-progress__result" role="alert">
   {stageWord(outcome.stage)&&<p className="update-progress__line">{t('updateStoppedAt',t(stageWord(outcome.stage)!))}</p>}
   <p className="update-progress__line">{t(reasonWords[outcome.reason as keyof typeof reasonWords]??'updateReasonUnknown')}</p>
   {outcome.next!=='finish'&&<p className="update-progress__line">{(([known,unknown])=>version?t(known,version):t(unknown))(recoveryWords[outcome.recovery as keyof typeof recoveryWords])}</p>}
   <p className="update-progress__note">{t(nextWords[outcome.next as keyof typeof nextWords])}</p>
  </div>}
 </section>;
}
