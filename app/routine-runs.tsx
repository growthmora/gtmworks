'use client';
import { flushSync } from 'react-dom';
import { readOrder } from '@/lib/read-order';
import { useRef, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { useParams } from 'next/navigation';
import { whenOf } from '@/lib/routine-schedule.mjs';
import { AgentsOlder, agentsOlder } from './agents-older';
import type { RoutineRunSummary } from '@/lib/engine.mjs';

// The earlier runs of a Routine (#3996): each with when it started, how long it took, how it ended and what it answered,
// newest first. The Engine's run history is the only record and is kept nowhere; a run it holds a session for opens its
// run page. Drawn under a Routine's row in Settings and on a Routine's run page (design-reference-layout: S.run). It is read
// a few at a time, to the first run the Engine still holds, and says when that one is reached: a Routine of every hour is
// past its newest ten before the day is out.
const outcomeKeys={running:'routineRunOutcomeRunning',failed:'routineRunOutcomeFailed',cancelled:'routineRunOutcomeCancelled',missed:'routineRunOutcomeMissed',finished:'routineRunOutcomeFinished'} as const;
function runDuration(t:ReturnType<typeof useI18n>['t'],seconds:number|null) {
 if(seconds===null) return null;
 if(seconds<60) return t('routineRunDurationSeconds',seconds);
 const minutes=Math.floor(seconds/60), rest=seconds%60;
 return rest?t('routineRunDurationMinutesSeconds',minutes,rest):t('routineRunDurationMinutes',minutes);
}
export type RunsPart={state:'found',runs:RoutineRunSummary[],next:number|null}|{state:'unread',older?:boolean};
// How long a read of a Routine's last result or of its earlier runs may be out before it counts as unread (#5021). The server
// reads the Engine four times for either, one after another and each up to five seconds (lib/engine/routines.mjs
// readLastResult, readRoutineRuns): about 20 seconds when every one is slow, whose answer a shorter limit would drop.
const answerWithin=45_000;
/** What ends a read of a Routine: its order letting it go (`signal`), or no answer in time. */
export const routineReadEnds=(signal:AbortSignal)=>AbortSignal.any([signal,AbortSignal.timeout(answerWithin)]);
export async function readRuns(company:string,agent:string,routine:string,signal:AbortSignal,before:number|null=null):Promise<RunsPart> {
 const response=await fetch(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&routine=${encodeURIComponent(routine)}&runs=1${before===null?'':`&before=${before}`}`,{cache:'no-store',signal:routineReadEnds(signal)}).catch(()=>null);
 const body=await response?.json().catch(()=>null) as {error?:string,runs?:RoutineRunSummary[],next?:number|null}|null;
 return response?.ok&&body&&Array.isArray(body.runs)?{state:'found',runs:body.runs,next:body.next??null}:{state:'unread',older:body?.error===agentsOlder};
}
// The runs of a Routine from its newest, `first`, on. `shown` is the run whose own page this is, left out of the list.
export function RunHistory({first,next:start,company,agent,routine,timezone,now,shown}:{first:RoutineRunSummary[],next:number|null,company:string,agent:string,routine:string,timezone:string|null,now:string,shown?:string}) {
 const {t}=useI18n();
 const [runs,setRuns]=useState(first); const [next,setNext]=useState(start);
 const [busy,setBusy]=useState(false); const [unread,setUnread]=useState<{older?:boolean}|null>(null); const [reads]=useState(readOrder);
 const end=useRef<HTMLParagraphElement>(null);
 const more=async()=>{
  if(busy||next===null) return;
  setBusy(true); setUnread(null);
  const read=(await reads.take(signal=>readRuns(company,agent,routine,signal,next)))?.answer;
  if(!read) return;
  setBusy(false);
  if(read.state!=='found') { setUnread(read); return; }
  // The button that had the focus is gone once the last run is read: the line in its place takes it, drawn before it is asked for.
  flushSync(()=>{ setRuns(now=>[...now,...read.runs]); setNext(read.next); });
  if(read.next===null) end.current?.focus();
 };
 const listed=runs.filter(run=>!shown||run.session!==shown);
 return <>
  {listed.length>0&&<RunHistoryList runs={listed} agent={agent} routine={routine} timezone={timezone} now={now}/>}
  {unread&&(unread.older?<p className="rt-runs__none"><AgentsOlder company={company} onUpdated={()=>void more()}/></p>:<p className="set-err" role="alert">{t('routineEarlierRunsUnread')}</p>)}
  {next!==null?<button type="button" className="link-btn rt-runs__more" aria-busy={busy||undefined} aria-disabled={busy||undefined} onClick={()=>void more()}>{t('routineEarlierRunsMore')}</button>
   :runs.length>first.length?<p className="rt-runs__none" ref={end} tabIndex={-1}>{t('routineEarlierRunsEnd')}</p>:!listed.length&&<p className="rt-runs__none">{t('routineEarlierRunsNone')}</p>}
 </>;
}
function RunHistoryList({runs,agent,routine,timezone,now}:{runs:RoutineRunSummary[],agent:string,routine:string,timezone:string|null,now:string}) {
 const {t,locale}=useI18n();
 const {slug}=useParams<{slug:string}>();
 return <ol className="rt-runs__list">{runs.map((run,index)=>{
  const when=run.at?whenOf(t,locale,run.at,timezone,new Date(now)):null;
  const took=runDuration(t,run.duration);
  return <li className="rt-runs__run" key={`${run.at??index}:${index}`} data-outcome={run.outcome}>
   <span className="rt-runs__head">
    {when&&<span className="rt-runs__when">{when}</span>}
    {took&&<span className="rt-runs__dur">{took}</span>}
    <span className={`rt-runs__outcome is-${run.outcome}`}>{t(outcomeKeys[run.outcome])}</span>
    {run.session&&<Link className="link-btn rt-result__open" href={`/c/${slug}/routines/${agent}/runs/${encodeURIComponent(run.session)}?routine=${encodeURIComponent(routine)}`}>{t('routineOpenRun')}</Link>}
   </span>
   {run.result?<span className="rt-result__text" dir="auto">{run.result}</span>:<span className="rt-runs__none">{t('routineRunNoResult')}</span>}
  </li>;
 })}</ol>;
}
