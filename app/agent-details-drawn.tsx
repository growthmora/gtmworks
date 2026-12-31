import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import type { AgentFaceState } from '@/lib/agent-face-states';
import type { LogEntryData } from '@/lib/log-entry';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { companyKnowledgeHref } from '@/lib/settings-sections.mjs';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { FeedText, LogEntry } from '@/app/c/[slug]/log/entries';
import { detailsTabs } from '@/app/agent-details-tabs';
import { ConnectedTools } from '@/app/connected-tools';
import { AgentLibrary } from '@/app/agent-library';
import { AgentScreen } from '@/app/agent-screen';
import { AgentMemoryPart, ConversationFilesPart } from '@/app/agent-details-parts';
import { AgentPermissionsPart } from '@/app/whiteboard-permissions';
import { AgentRoutines } from '@/app/agent-routines';
import { AgentBoardTasks } from '@/app/agent-board-tasks';
import { AgentActivity, type OpenRun } from '@/app/agent-activity';
import { AgentNeeds, AgentUsagePart } from '@/app/agent-usage';
import { AgentConversations } from '@/app/agent-conversations';

/** An Agent's details as they were read (app/agent-details-server.ts): plain data, which the panel beside a chat, the Agent's
 * page and a screen's route (docs/agents/screen-reads.md) all take (#5784). `conversation` and `own`: the Conversation they are
 * opened from, and whether it is the reader's. `run`: the Agent's open Turn. `recent`: what it did this week; `log`: its newest entries
 * of the Activity log, of `logCount`. */
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,company:string,companyName:string,slug:string,agent:string,name:string,me:string,role:string,
 conversation:string|null,own:boolean,run:OpenRun|null,recent:LogEntryData[],log:LogEntryData[],logCount:number};
type DetailsParts=Parameters<typeof detailsTabs>[0];

/** Each part of the details on its own (#3707): the Agent's page in the Agents place gives each its own tab, where the panel beside
 * a chat puts them in five. The server draws them for the page, and the browser for the panel. */
export function detailsParts({status,company,companyName,slug,agent,name,me,role,conversation,own,run,recent,log,logCount}:AgentDetailsView,{tests=false,asked=0,memoryAsHelp=false,appLinks=false}:{tests?:boolean,asked?:number,memoryAsHelp?:boolean,appLinks?:boolean}={}):DetailsParts {
 const {t}=i18n(); const writer=canCreateCard({role});

 // "Working now" follows the Agent's live state, as the head does (#1606, app/agent-activity.tsx).
 const activity=<AgentActivity agent={agent} state={status} run={run??undefined}
  recent={recent.length?recent.map(entry=><li key={entry.id} className="panel-row"><span className="panel-row__text">
   <span className="panel-row__t"><FeedText entry={entry} t={t} slug={slug} role={role}/></span>
   <FeedWhen value={entry.at} className="panel-row__d"/>
  </span></li>):undefined}/>;

 // Its Cards on the Company's Engine board (spec #831, #846), read in the browser after the panel is drawn (ADR 0030).
 const tasksTab=<AgentBoardTasks key={`tasks-${agent}`} company={company} companyName={companyName} slug={slug} agent={agent}/>;

 const entries=log.length?<div className="lg-wrap"><LogDays items={log.map(entry=>({id:entry.id,at:entry.at,node:<LogEntry entry={entry} me={me} t={t} faceSize={24} slug={slug} role={role}/>}))}/></div>:undefined;

 // The Agent's Library (#194): the Owner and Managers open it, and the route refuses anyone below them. Its folder is
 // read in the browser after the panel is drawn, so no page waits on the Engine.
 const library=roleAtLeast(role,'manager')?<AgentLibrary company={company} slug={slug} agent={agent} name={name}/>:undefined;

 // The Agent's Screen (#712): read in the browser after the panel is drawn; Wake it is for a Member who is not a Viewer.
 return {t,slug,agent,agentName:name,screen:<AgentScreen key={`screen-${agent}`} company={company} agent={agent} name={name} canWake={writer}/>,needs:<AgentNeeds key={`needs-${agent}`} company={company} agent={agent} slug={slug}/>,usage:<AgentUsagePart key={`usage-${agent}`} company={company} agent={agent} asked={asked}/>,conversations:<AgentConversations key={`conversations-${agent}-${conversation??''}`} company={company} agent={agent} agentName={name} slug={slug} writer={writer} asked={asked} ownChat={own&&conversation?conversation:undefined}/>,activity,tools:<ConnectedTools company={company} agent={agent} owner={roleAtLeast(role,'owner')} tests={tests} slug={appLinks?slug:undefined} canOpen={writer}/>,
   // The Agent's Routines (#205): read in the browser too; the Owner and Managers change them, as in Settings (#31).
   routines:<AgentRoutines key={agent} company={company} person={me} agent={agent} name={name} canManage={roleAtLeast(role,'manager')} canWrite={writer}/>,
   // Its standing permissions (#166) and its memory (#350) are its own Engine profile's: each is read from the browser
   // when shown (#769, ADR 0030), so the details never wait on the Engine and no part holds another.
   permissions:<AgentPermissionsPart key={`standing-${agent}`} company={company} slug={slug} agent={agent} name={name} owner={roleAtLeast(role,'owner')} canRevoke={roleAtLeast(role,'manager')}/>,tasks:tasksTab,library,
   // The files of the Conversation it is opened from (#1331): read from the browser when shown, from the Conversation's
   // Engine session, as the thread's own files are (#880).
   files:conversation?<ConversationFilesPart key={`files-${conversation}`} slug={slug} conversation={conversation} agentName={name}/>:undefined,
   memory:<AgentMemoryPart key={agent} company={company} person={me} agent={{id:agent,name}} canReset={roleAtLeast(role,'owner')} canEdit={roleAtLeast(role,'manager')} canForget={roleAtLeast(role,'owner')} knowledgeHref={companyKnowledgeHref(slug,role)} introAsHelp={memoryAsHelp}/>,
   log:entries,logCount};
}

/** One tab of the details panel, from what was read. */
export const AgentDetailsTab=({view,tab}:{view:AgentDetailsView,tab:DetailsTab}):ReactNode=>detailsTabs(detailsParts(view))[tab];
