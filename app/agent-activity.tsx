'use client';
import { use, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { useAgentState } from '@/app/sidebar-live';
import { useChatKnows } from '@/lib/live-runs';
import type { AgentFaceState } from '@/lib/agent-face-states';
import type { LogEntryData } from '@/lib/log-entry';
import type { OpenRun } from '@/lib/agent-details-read';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { FeedText, LogEntry } from '@/app/c/[slug]/log/entries';
import { Empty } from '@/app/agent-details-tabs';
import { PartUnread } from '@/app/agent-details-parts';
import { DetailsChat } from '@/app/details-routines';

// What a part drawn from the Agent's log says when the server could not read the log (#5845), which is no empty log. Try
// again reads the details afresh: by the panel's own read when the browser holds them (an Agent picked in New), else with the page.
export function AgentLogUnread() {
 const {t}=useI18n(); const router=useRouter(); const {reread}=use(DetailsChat); const [asking,start]=useTransition();
 return <PartUnread words={t('agentLogUnread')} asking={asking} pressOnly again={()=>start(async()=>{ if(reread) await reread(); else router.refresh(); })}/>;
}

// The details' "Latest activity" (design-reference: activityHTML): the "Working now" row (dp-now), then what the Agent
// did this week (`recent`, each line as the server read it). The row follows the state the details' head follows (app/sidebar-live
// useAgentState, from `state`, the one the server drew), and shows only while it is working, so the two never disagree
// once a Run ends or begins while the panel stays open (#1606). The server's Run gives the row its start and says
// whether it is a teammate's; once the Agent has stopped working, a later Run's row says neither, which the server
// did not read; a Run the server draws later says both again.
export function AgentActivity({agent,state,run,recent=[],unread=false,slug,role}:{agent:string,state:AgentFaceState,run?:OpenRun|null,recent?:LogEntryData[],unread?:boolean,slug?:string,role?:string}) {
 const {t}=useI18n();
 const working=useAgentState(agent,state)==='working';
 // A Run the open chat sees waiting out the Engine's retry of a provider's usage limit is not worked on now (#3194): the
 // row says what it waits on.
 const limited=useChatKnows(agent).run==='limited';
 // The start of the server's Run when the Agent was seen to stop working: that Run is over. Only a change seen here
 // counts: a Run the server draws later (a new start) gives the row its start again, also while the live state still
 // holds the state from before that draw.
 const [was,setWas]=useState(working); const [ended,setEnded]=useState<string|null|undefined>(null);
 if(was!==working) { setWas(working); if(!working&&run) setEnded(run.startedAt); }
 const serverRun=run&&ended!==run.startedAt?run:undefined;
 if(!working&&unread) return <AgentLogUnread/>;
 if(!working&&!recent.length) return <Empty text={t('agentActivityEmpty')}/>;
 return <><ul className="panel-card">
  {working&&<li className="panel-row dp-now"><span className="panel-row__text">
   <span className="panel-row__t"><span className={`dot dot--${limited?'limited':'working'}`} aria-hidden="true"/>{t(limited?'agentStatusLimited':'agentWorkingNow')}</span>
   {/* A Run of the reader's own Conversation is theirs; a teammate's says only that it is a teammate's (#141, #883). */}
   {serverRun&&!serverRun.mine&&<span className="panel-row__d">{t('agentOnTeammateRequest')}</span>}
   {serverRun?.startedAt&&<FeedWhen value={serverRun.startedAt} className="panel-row__d"/>}
  </span></li>}
  {recent.map(entry=><li key={entry.id} className="panel-row"><span className="panel-row__text">
   <span className="panel-row__t"><FeedText entry={entry} t={t} slug={slug} role={role}/></span>
   <FeedWhen value={entry.at} className="panel-row__d"/>
  </span></li>)}
 </ul>{unread&&<AgentLogUnread/>}</>;
}

/** The details' log: the Agent's newest lines by day. */
export function AgentLogLines({entries,me,slug,role}:{entries:LogEntryData[],me:string,slug:string,role:string}) {
 const {t}=useI18n();
 return <div className="lg-wrap"><LogDays items={entries.map(entry=>({id:entry.id,at:entry.at,node:<LogEntry entry={entry} me={me} t={t} faceSize={24} slug={slug} role={role}/>}))}/></div>;
}
