'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useAgentState } from '@/app/sidebar-live';
import { useChatKnows } from '@/lib/live-runs';
import type { AgentFaceState } from '@/lib/agent-face-states';
import type { EntrySaid } from '@/lib/activity-log-read';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { EntryDrawn, FeedDrawn } from '@/app/c/[slug]/log/entry-drawn';
import { Empty } from '@/app/agent-details-tabs';

// The open Turn the server held when it drew the details: when it began (none for a send the Engine has not begun), and
// whether it is of the reader's own Conversation.
export type OpenRun={startedAt?:string,mine:boolean};

// The details' "Latest activity" (design-reference: activityHTML): the "Working now" row (dp-now), then what the Agent
// did this week (`recent`, each line as the server read it). The row follows the state the details' head follows (app/sidebar-live
// useAgentState, from `state`, the one the server drew), and shows only while it is working, so the two never disagree
// once a Run ends or begins while the panel stays open (#1606). The server's Run gives the row its start and says
// whether it is a teammate's; once the Agent has stopped working, a later Run's row says neither, which the server
// did not read; a Run the server draws later says both again.
export function AgentActivity({agent,state,run,recent=[]}:{agent:string,state:AgentFaceState,run?:OpenRun|null,recent?:EntrySaid[]}) {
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
 if(!working&&!recent.length) return <Empty text={t('agentActivityEmpty')}/>;
 return <ul className="panel-card">
  {working&&<li className="panel-row dp-now"><span className="panel-row__text">
   <span className="panel-row__t"><span className={`dot dot--${limited?'limited':'working'}`} aria-hidden="true"/>{t(limited?'agentStatusLimited':'agentWorkingNow')}</span>
   {/* A Run of the reader's own Conversation is theirs; a teammate's says only that it is a teammate's (#141, #883). */}
   {serverRun&&!serverRun.mine&&<span className="panel-row__d">{t('agentOnTeammateRequest')}</span>}
   {serverRun?.startedAt&&<FeedWhen value={serverRun.startedAt} className="panel-row__d"/>}
  </span></li>}
  {recent.map(said=><li key={said.id} className="panel-row"><span className="panel-row__text">
   <span className="panel-row__t"><FeedDrawn said={said}/></span>
   <FeedWhen value={said.at} className="panel-row__d"/>
  </span></li>)}
 </ul>;
}

/** The details' log: the Agent's newest lines by day. */
export function AgentLogLines({entries,me}:{entries:EntrySaid[],me:string}) {
 const {t}=useI18n();
 return <div className="lg-wrap"><LogDays items={entries.map(said=>({id:said.id,at:said.at,node:<EntryDrawn said={said} me={me} t={t} faceSize={24}/>}))}/></div>;
}
