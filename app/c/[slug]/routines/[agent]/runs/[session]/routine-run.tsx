'use client';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { StepsList } from '@/app/run-steps';
import { useConversationText } from '@/app/conversation/text';
import type { RunSteps } from '@/lib/conversations';
import type { RoutineRunSummary } from '@/lib/engine.mjs';
import { RunHistoryList } from '@/app/routine-runs';

// One run of a Routine as its page draws it (#1825): what the Routine asked, the steps the Agent took, drawn by the
// Conversation's own steps list, and the words it ended with. A run still going says "Running…" and reads again every
// five seconds until it ends, as its row's last result does (app/settings-routines.tsx).
export type RoutineRunData={agent:string,agentName:string,routine:string,routineName:string,routineTimezone?:string|null,
 outcome:'text'|'silent'|'empty'|'failed'|'running',prompt:string|null,steps:RunSteps|null,text:string|null};

export function RoutineRun({initial,company,agent,routine,session,earlier,now}:{initial:RoutineRunData,company:string,agent:string,routine:string,session:string,earlier?:RoutineRunSummary[]|null,now?:string}) {
 const {t}=useI18n(); const {c,cb}=useConversationText();
 const [run,setRun]=useState(initial);
 const [at]=useState(()=>now??new Date().toISOString());
 const read=useCallback(async()=>{
  const response=await fetch(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&routine=${encodeURIComponent(routine)}&run=${encodeURIComponent(session)}`,{cache:'no-store'}).catch(()=>null);
  const body=await response?.json().catch(()=>null) as {run?:RoutineRunData}|null;
  return response?.ok&&body?.run?body.run:null;
 },[company,agent,routine,session]);
 useEffect(()=>{
  if(run.outcome!=='running') return;
  let live=true; let timer:ReturnType<typeof setTimeout>|undefined;
  const look=async()=>{
   const next=await read();
   if(!live) return;
   if(next) setRun(next);
   // A read that did not answer is tried again while the run is known to be going; one that ended stops it.
   if(live&&(!next||next.outcome==='running')) timer=setTimeout(()=>void look(),5000);
  };
  timer=setTimeout(()=>void look(),5000);
  return ()=>{ live=false; clearTimeout(timer); };
 },[run.outcome,read]);
 const said={silent:'routineLastResultSilent',empty:'routineLastResultEmpty',failed:'routineLastResultFailed'} as const;
 const theEnd=run.outcome==='silent'||run.outcome==='empty'||run.outcome==='failed'?t(said[run.outcome]):null;
 return <>
  <p className="plan-run-who">{t('routineRunAsked')}</p>
  {run.prompt?<p className="plan-run-text" dir="auto">{run.prompt}</p>:<p className="plan-run-note">{t('routineRunPromptUnavailable')}</p>}
  {run.outcome==='running'&&<p className="plan-run-note" role="status">{t('routineRunning')}</p>}
  {!!run.steps?.list.length&&<StepsList steps={run.steps} c={c} cb={cb}/>}
  {run.outcome==='failed'&&run.text&&<p className="plan-run-note">{t('routineRunOutcomeFailed')}</p>}
  {run.text?<p className="plan-run-text" dir="auto">{run.text}</p>:theEnd&&<p className="plan-run-note">{theEnd}</p>}
  {earlier!==undefined&&<section className="plan-run-earlier" aria-labelledby="run-earlier-h">
   <h2 className="plan-run-who" id="run-earlier-h">{t('routineEarlierRuns')}</h2>
   {earlier===null?<p className="plan-run-note" role="alert">{t('routineEarlierRunsUnread')}</p>
    :earlier.length?<RunHistoryList runs={earlier} agent={agent} routine={routine} timezone={run.routineTimezone??null} now={at}/>:
    <p className="plan-run-note">{t('routineEarlierRunsNone')}</p>}
  </section>}
 </>;
}
