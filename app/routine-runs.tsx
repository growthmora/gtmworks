'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { useParams } from 'next/navigation';
import { whenOf } from '@/lib/routine-schedule.mjs';
import type { RoutineRunSummary } from '@/lib/engine.mjs';

// The earlier runs of a Routine (#3996): each with when it started, how long it took, how it ended and what it answered,
// newest first. The Engine's run history is the only record and is kept nowhere; a run it holds a session for opens its
// run page. Drawn under a Routine's row in Settings and on a Routine's run page (design-reference-layout: S.run).
const outcomeKeys={running:'routineRunOutcomeRunning',failed:'routineRunOutcomeFailed',cancelled:'routineRunOutcomeCancelled',missed:'routineRunOutcomeMissed',finished:'routineRunOutcomeFinished'} as const;
function runDuration(t:ReturnType<typeof useI18n>['t'],seconds:number|null) {
 if(seconds===null) return null;
 if(seconds<60) return t('routineRunDurationSeconds',seconds);
 const minutes=Math.floor(seconds/60), rest=seconds%60;
 return rest?t('routineRunDurationMinutesSeconds',minutes,rest):t('routineRunDurationMinutes',minutes);
}
export function RunHistoryList({runs,agent,routine,timezone,now}:{runs:RoutineRunSummary[],agent:string,routine:string,timezone:string|null,now:string}) {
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
