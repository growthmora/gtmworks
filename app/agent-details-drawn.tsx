import type { ReactNode } from 'react';
import { i18n, type I18n } from '@/lib/i18n.mjs';
import type { DetailsTab } from '@/lib/agent-details.mjs';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { detailsTabs } from '@/app/agent-details-tabs';
import type { AgentFaceState } from '@/lib/agent-face-states';
import type { AgentDetailsRead } from '@/lib/agent-details-read';
import { ConnectedTools } from '@/app/connected-tools';
import { AgentLibrary } from '@/app/agent-library';
import { AgentScreen } from '@/app/agent-screen';
import { AgentMemoryPart, ConversationFilesPart } from '@/app/agent-details-parts';
import { AgentPermissionsPart } from '@/app/whiteboard-permissions';
import { AgentRoutines } from '@/app/agent-routines';
import { companyKnowledgeHref } from '@/lib/settings-sections.mjs';
import { AgentBoardTasks } from '@/app/agent-board-tasks';
import { AgentActivity, AgentLogLines, AgentLogUnread } from '@/app/agent-activity';
import { AgentNeeds, AgentUsagePart } from '@/app/agent-usage';
import { AgentConversations } from '@/app/agent-conversations';
import { roleAtLeast } from '@/lib/member-roles.mjs';

// Opened from a Conversation (`conversation`), the Files tab lists that Conversation's files (#1331); the reader's `own` one
// is waited for in the Agent's Conversations, which list only the reader's (#4132).
export type DetailsOf={company:string,companyName:string,agent:string,name:string,slug:string,me:string,role:string,conversation?:string,own?:boolean,tests?:boolean,asked?:number,memoryAsHelp?:boolean,appLinks?:boolean};

// Each part of the details on its own (#3707): the Agent's page in the Agents place gives each its own tab, where the
// panel beside a chat puts them in five. Drawn from what was read of the Agent (lib/agent-details-read.ts) and nothing else, so it reads nothing itself.
export function agentDetailsParts(t:I18n['t'],{company,companyName,agent,name,slug,me,role,conversation,own=false,tests,asked=0,memoryAsHelp=false,appLinks=false}:DetailsOf,{state,run,recent,log,unread}:{state:AgentFaceState}&Partial<AgentDetailsRead>):Parameters<typeof detailsTabs>[0] {
 const writer=canCreateCard({role});
 const manager=roleAtLeast(role,'manager'), owner=roleAtLeast(role,'owner');
 return {t,slug,agent,agentName:name,
  // The Agent's Screen (#712): read in the browser after the panel is drawn; Wake it is for a Member who is not a Viewer.
  screen:<AgentScreen key={`screen-${agent}`} company={company} agent={agent} name={name} canWake={writer}/>,
  needs:<AgentNeeds key={`needs-${agent}`} company={company} agent={agent} slug={slug}/>,
  usage:<AgentUsagePart key={`usage-${agent}`} company={company} agent={agent} asked={asked}/>,
  conversations:<AgentConversations key={`conversations-${agent}-${conversation??''}`} company={company} agent={agent} agentName={name} slug={slug} writer={writer} asked={asked} ownChat={own?conversation:undefined}/>,
  // "Working now" follows the Agent's live state, as the head does (#1606, app/agent-activity.tsx).
  activity:<AgentActivity agent={agent} state={state} run={run} recent={recent} unread={unread} slug={slug} role={role}/>,
  tools:<ConnectedTools company={company} agent={agent} owner={owner} tests={tests===true} slug={appLinks?slug:undefined} canOpen={writer}/>,
  // The Agent's Routines (#205): read in the browser too; the Owner and Managers change them, as in Settings (#31).
  routines:<AgentRoutines key={agent} company={company} person={me} agent={agent} name={name} canManage={manager} canWrite={writer}/>,
  // Its standing permissions (#166) and its memory (#350) are its own Engine profile's: each is read from the browser
  // when shown (#769, ADR 0030), so the details never wait on the Engine and no part holds another.
  permissions:<AgentPermissionsPart key={`standing-${agent}`} company={company} slug={slug} agent={agent} name={name} owner={owner} canRevoke={manager}/>,
  // Its Cards on the Company's Engine board (spec #831, #846), read in the browser after the panel is drawn (ADR 0030).
  tasks:<AgentBoardTasks key={`tasks-${agent}`} company={company} companyName={companyName} slug={slug} agent={agent}/>,
  // The Agent's Library (#194): the Owner and Managers open it, and the route refuses anyone below them. Its folder is
  // read in the browser after the panel is drawn, so no page waits on the Engine.
  library:manager?<AgentLibrary company={company} slug={slug} agent={agent} name={name}/>:undefined,
  // The files of the Conversation it is opened from (#1331): read from the browser when shown, from the Conversation's
  // Engine session, as the thread's own files are (#880).
  files:conversation?<ConversationFilesPart key={`files-${conversation}`} slug={slug} conversation={conversation} agentName={name}/>:undefined,
  memory:<AgentMemoryPart key={agent} company={company} person={me} agent={{id:agent,name}} canReset={owner} canEdit={manager} canForget={owner} knowledgeHref={companyKnowledgeHref(slug,role)} introAsHelp={memoryAsHelp}/>,
  // A log that could not be read says so in both parts drawn from it, and its count is unknown (#5845).
  log:unread?<AgentLogUnread/>:log?.entries.length?<AgentLogLines entries={log.entries} me={me} slug={slug} role={role}/>:undefined,logCount:unread?null:log?.count??0};
}

/** The details as a chat's read answers them (app/agent-details-server.ts, #5784): plain data, which the page, a picked Agent and a
 * screen's route all take. `of`: whose they are and who reads them. */
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,of:DetailsOf}&AgentDetailsRead;
/** One tab of the details panel, drawn in the browser from what was read. */
export const AgentDetailsTab=({view:{status,of,...read},tab}:{view:AgentDetailsView,tab:DetailsTab}):ReactNode=>detailsTabs(agentDetailsParts(i18n().t,of,{state:status,...read}))[tab];
