'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { TurnWork } from '@/app/turn-work';
import { HeldWork } from '@/app/conversation/held-work';
import { useConversationText } from '@/app/conversation/text';
import type { MessageFile, RunSteps } from '@/lib/conversations';
import type { RoutineRunSummary } from '@/lib/engine.mjs';
import { RunHistory, useReaderZone } from '@/app/routine-runs';
import { AgentBubble } from '@/app/agent-reply';
import { MadeArea } from '@/app/artifact-area';
import { ReplyFiles } from '@/app/reply-files';
import { RoutineAsk } from '@/app/routine-ask';
import { fullTimeOf, inZone } from '@/lib/routine-schedule.mjs';
import type { ModelCause } from '@/lib/run-cause.mjs';
import { CauseFix, routineCauseKey } from '@/app/run-cause';
import { SettingsReadAgain } from '@/app/settings-read-again';

// One run of a Routine as its page draws it (#1825): what the Routine asked, the steps the Agent took, drawn by the
// Conversation's own line and card (app/turn-work.tsx), and the words it ended with, drawn as a reply is, with the files they hand over. A run still going says "Running…" and reads again every
// five seconds until it ends, as its row's last result does (app/settings-routines.tsx).
export type RoutineRunData={agent:string,agentName:string,routine:string,routineName:string,routineTimezone?:string|null,
 outcome:'text'|'silent'|'empty'|'failed'|'running',cause?:ModelCause|'unknown',prompt:string|null,steps:RunSteps|null,text:string|null,files?:MessageFile[],missed?:string[]};

// How long one read may be out before it counts as failed and is asked again (#5016). A long run is read from the Engine a
// page after another, each up to five seconds and eleven pages at most (lib/engine/sessions.mjs), after its Routine and its
// runs: about 75 seconds when every one is slow. A shorter limit would drop that answer each time and never draw it.
const answerWithin=90_000;

export function RoutineRun({initial,company,agent,routine,session,earlier,now,canWrite=false}:{initial:RoutineRunData,company:string,agent:string,routine:string,session:string,earlier?:{runs:RoutineRunSummary[],next:number|null}|null,now?:string,canWrite?:boolean}) {
 const {t,locale}=useI18n(); const {c,cb}=useConversationText();
 const {slug}=useParams<{slug:string}>(); const reader=useReaderZone();
 const [run,setRun]=useState(initial);
 const [at]=useState(()=>now??new Date().toISOString());
 const [reads]=useState(readOrder);
 const read=useCallback((until:AbortSignal)=>reads.take(asked=>withinLimit(asked,async signal=>{
  const response=await fetch(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&routine=${encodeURIComponent(routine)}&run=${encodeURIComponent(session)}`,{cache:'no-store',signal});
  const body=await response.json() as {run?:RoutineRunData}|null;
  return response.ok&&body?.run?body.run:null;
 },answerWithin),until),[company,agent,routine,session,reads]);
 useEffect(()=>{
  if(run.outcome!=='running') return;
  const left=new AbortController(); let timer:ReturnType<typeof setTimeout>|undefined;
  const look=async()=>{
   const next=(await read(left.signal))?.answer;
   if(left.signal.aborted) return;
   if(next) setRun(next);
   // A read that did not answer is tried again while the run is known to be going; one that ended stops it.
   if(!next||next.outcome==='running') timer=setTimeout(()=>void look(),5000);
  };
  timer=setTimeout(()=>void look(),5000);
  return ()=>{ left.abort(); clearTimeout(timer); };
 },[run.outcome,read]);
 const ranAt=earlier?.runs.find(each=>each.session===session)?.at;
 const fileHref=(file:MessageFile)=>`/c/${slug}/files/routine/${agent}/${encodeURIComponent(session)}/${file.key}?routine=${encodeURIComponent(routine)}`;
 const said={silent:'routineLastResultSilent',empty:'routineLastResultEmpty',failed:'routineLastResultFailed'} as const;
 const theEnd=run.outcome==='silent'||run.outcome==='empty'||run.outcome==='failed'?t(said[run.outcome]):null;
 const parts=useRef<HTMLDivElement>(null);
 return <HeldWork root={parts} work={`${run.outcome} ${run.steps?.list.length}`} near={0}><div ref={parts} className="plan-run-parts">
  <p className="plan-run-who">{t('routineRunAsked')}</p>
  {run.prompt?<p className="plan-run-text" dir="auto">{run.prompt}</p>:<p className="plan-run-note">{t('routineRunPromptUnavailable')}</p>}
  {run.outcome==='running'&&<p className="plan-run-note" role="status">{t('routineRunning')}</p>}
  {!!run.steps?.list.length&&<TurnWork steps={run.steps.list} now={run.outcome==='running'?{call:run.steps.list.findLast(step=>step.state==='started')??null}:undefined} c={c} cb={cb}/>}
  {run.outcome==='failed'&&run.text&&<p className="plan-run-note">{t('routineRunOutcomeFailed')}</p>}
  {run.text||run.files?.length||run.missed?.length?<MadeArea chat={session} texts={[run.text??'']} files={run.files??[]} c={c}><div className="plan-run-reply">
   {(!!run.text||!!run.files?.length)&&<AgentBubble text={run.text??''} c={c} files={run.files} href={fileHref} agent={run.agentName}/>}
   <ReplyFiles files={run.files} missed={run.missed} href={fileHref}/></div></MadeArea>:theEnd&&<p className="plan-run-note">{theEnd}</p>}
  {run.cause&&<p className="plan-run-note">{t(routineCauseKey[run.cause])}<CauseFix cause={run.cause}/></p>}
  {canWrite&&run.outcome!=='running'&&run.text&&<p className="plan-run-note"><RoutineAsk slug={slug} agent={agent} routine={run.routineName} text={run.text}
   when={inZone(t,fullTimeOf(locale,ranAt,run.routineTimezone??null),run.routineTimezone??null,reader,ranAt)}/></p>}
  {earlier!==undefined&&<section className="plan-run-earlier" aria-labelledby="run-earlier-h">
   <h2 className="plan-run-who" id="run-earlier-h">{t('routineEarlierRuns')}</h2>
   {earlier===null?<p className="plan-run-note" role="alert"><span>{t('routineEarlierRunsUnread')}</span> <SettingsReadAgain/></p>
    :<div className="rt-runs"><RunHistory first={earlier.runs} next={earlier.next} company={company} agent={agent} routine={routine} timezone={run.routineTimezone??null} now={at} shown={session}/></div>}
  </section>}
 </div></HeldWork>;
}
