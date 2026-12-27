// What a Routine starts after (#5424, ADR 0099): each source by its Agent and name, how it stands today and its last good run.
// The main Agent sets it for an Administrator, so the row only shows it. A source of an Agent the reader does not see is another
// Agent's Routine, and nothing more of it is told (lib/agent-routines.mjs asShown).
import type { RoutineSource, RoutineStarts } from '@/lib/engine.mjs';

type T=(key:string,...values:unknown[])=>string;
type When=(iso:string)=>string;

function standing(t:T,source:RoutineSource,when:When) {
 if(!source.state) return null;
 const at=source.at?when(source.at):null;
 if(source.state==='done') return at?t('routineSourceDone',at):t('routineSourceState.done');
 if(source.state==='failed'&&at) return t('routineSourceFailed',at);
 if(source.state==='running'&&at) return t('routineSourceRunning',at);
 return t(`routineSourceState.${source.state}`);
}

export function StartsFact({t,starts,when}:{t:T,starts:RoutineStarts,when:When}) {
 if(starts.state==='unread') return <span className="rt-uses rt-facts rt-starts"><span>{t('routineStartsAfterUnread')}</span></span>;
 return <div className="rt-uses rt-facts rt-starts">
  <span className="rt-starts__t">{t('routineStartsAfter')}</span>
  <ul className="rt-starts__list">{starts.sources.map((source,index)=>{
   const now=standing(t,source,when);
   return <li key={index}>
    {source.name?<><bdi className="rt-starts__n">{source.name}</bdi> <span>{t('routineSourceOf')} <bdi>{source.agent}</bdi></span></>:<span className="rt-starts__n">{t('routineSourceHidden')}</span>}
    {now&&<span className={source.state==='failed'?'rt-starts__bad':undefined}>{now}</span>}
    {source.name&&source.state!=='done'&&source.state!=='gone'&&source.state!=='webhook'&&<span>{source.goodAt?t('routineSourceLastGood',when(source.goodAt)):t('routineSourceNoGood')}</span>}
   </li>; })}</ul></div>;
}
