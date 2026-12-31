import type { ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import type { supabase } from '@/lib/supabase';
import { feedSince } from '@/lib/numbers.mjs';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { agentLogFilter, agentTurns, latestActivity, pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import type { LogRow } from '@/lib/activity-log.mjs';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { FeedText, LogEntry } from '@/app/c/[slug]/log/entries';
import { entryOf, logColumns, logPeople } from '@/lib/activity-log-read';
import { detailsTabs } from '@/app/agent-details-tabs';
import { ConnectedTools } from '@/app/connected-tools';
import { AgentLibrary } from '@/app/agent-library';
import { AgentScreen } from '@/app/agent-screen';
import { AgentMemoryPart, ConversationFilesPart } from '@/app/agent-details-parts';
import { AgentPermissionsPart } from '@/app/whiteboard-permissions';
import { AgentRoutines } from '@/app/agent-routines';
import { companyKnowledgeHref } from '@/lib/settings-sections.mjs';
import { AgentBoardTasks } from '@/app/agent-board-tasks';
import { AgentActivity } from '@/app/agent-activity';
import { AgentNeeds, AgentUsagePart } from '@/app/agent-usage';
import { AgentConversations } from '@/app/agent-conversations';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { openTurnsRead, renderOf } from '@/lib/open-turns-read.mjs';
import { headers } from 'next/headers';

type Db=Awaited<ReturnType<typeof supabase>>;
export type DetailsParts=Parameters<typeof detailsTabs>[0];
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,tabs:Record<DetailsTab,ReactNode>};
const logShown=50;

// Opened from a Conversation (`conversation`), the Files tab lists that Conversation's files (#1331); the reader's `own` one
// is waited for in the Agent's Conversations, which list only the reader's (#4132).
// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
type DetailsAsk={company:string,companyName:string,agent:string,name:string|PromiseLike<string>,slug:string,me:string,role:string|PromiseLike<string>,tab?:string,conversation?:string,own?:boolean,tests?:boolean,asked?:number,memoryAsHelp?:boolean,appLinks?:boolean};
export async function agentDetails(db:Db,ask:DetailsAsk):Promise<AgentDetailsView> {
 const {status,parts}=await agentDetailsParts(db,ask);
 return {status,tab:pickTab(ask.tab),tabs:detailsTabs(parts)};
}

// Each part of the details on its own (#3707): the Agent's page in the Agents place gives each its own tab, where the
// panel beside a chat puts them in five.
export async function agentDetailsParts(db:Db,{company,companyName,agent,name:named,slug,me,role:roled,conversation,own=false,tests,asked=0,memoryAsHelp=false,appLinks=false}:DetailsAsk):Promise<{status:AgentFaceState,parts:DetailsParts}> {
 // Each owner read carries the id of the render it is made for (#3591, lib/open-turns-read.mjs).
 const render=renderOf(await headers());
 // The Agent's state for the reader (#699), the sidebar's own read; the open Turn above says only what it is doing.
 const stateRead=agentFaceStates(db,company,undefined,render);
 // The Turns the owner holds open for the Agent on the Engine's socket (#1473, #1511), in anyone's Conversation, read
 // from the owner wherever this render runs (#3532); the rows read with the reader's session name only theirs, so a
 // teammate's Turn says only that it is a teammate's.
 const {privateOpen,run:runOf}=agentTurns(await openTurnsRead(company,{render}),agent);
 const [{t},name,role,{data:logRows,count},{data:mine}]=await Promise.all([i18n(),named,roled,
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).or(agentLogFilter(agent)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(logShown),
  privateOpen.length?db.from('conversations').select('id').eq('company_id',company).eq('person_id',me).in('id',privateOpen):Promise.resolve({data:[]}),
 ]);
 const writer=canCreateCard({role});
 const rows=(logRows||[]) as LogRow[];
 // The earliest of its open Turns gives the row its start (#1606).
 const run=runOf(!!mine?.length);
 const [{of:faceOf},people]=await Promise.all([stateRead,logPeople(db,company)]);
 const recent=latestActivity(rows,feedSince());

 // "Working now" follows the Agent's live state, as the head does (#1606, app/agent-activity.tsx).
 const activity=<AgentActivity agent={agent} state={faceOf(agent).state} run={run}
  recent={recent.length?recent.map(row=><li key={row.id} className="panel-row"><span className="panel-row__text">
   <span className="panel-row__t"><FeedText entry={entryOf(row,people,t)} t={t} slug={slug} role={role}/></span>
   <FeedWhen value={row.created_at} className="panel-row__d"/>
  </span></li>):undefined}/>;

 // Its Cards on the Company's Engine board (spec #831, #846), read in the browser after the panel is drawn (ADR 0030).
 const tasksTab=<AgentBoardTasks key={`tasks-${agent}`} company={company} companyName={companyName} slug={slug} agent={agent}/>;

 const log=rows.length?<div className="lg-wrap"><LogDays items={rows.map(row=>({id:row.id,at:row.created_at,node:<LogEntry entry={entryOf(row,people,t)} me={me} t={t} faceSize={24} slug={slug} role={role}/>}))}/></div>:undefined;

 // The Agent's Library (#194): the Owner and Managers open it, and the route refuses anyone below them. Its folder is
 // read in the browser after the panel is drawn, so no page waits on the Engine.
 const library=roleAtLeast(role,'manager')?<AgentLibrary company={company} slug={slug} agent={agent} name={name}/>:undefined;

 // The Agent's Screen (#712): read in the browser after the panel is drawn; Wake it is for a Member who is not a Viewer.
 const parts:DetailsParts={t,slug,agent,agentName:name,screen:<AgentScreen key={`screen-${agent}`} company={company} agent={agent} name={name} canWake={writer}/>,needs:<AgentNeeds key={`needs-${agent}`} company={company} agent={agent} slug={slug}/>,usage:<AgentUsagePart key={`usage-${agent}`} company={company} agent={agent} asked={asked}/>,conversations:<AgentConversations key={`conversations-${agent}-${conversation??''}`} company={company} agent={agent} agentName={name} slug={slug} writer={writer} asked={asked} ownChat={own?conversation:undefined}/>,activity,tools:<ConnectedTools company={company} agent={agent} owner={roleAtLeast(role,'owner')} tests={tests===true} slug={appLinks?slug:undefined} canOpen={writer}/>,
   // The Agent's Routines (#205): read in the browser too; the Owner and Managers change them, as in Settings (#31).
   routines:<AgentRoutines key={agent} company={company} person={me} agent={agent} name={name} canManage={roleAtLeast(role,'manager')} canWrite={writer}/>,
   // Its standing permissions (#166) and its memory (#350) are its own Engine profile's: each is read from the browser
   // when shown (#769, ADR 0030), so the details never wait on the Engine and no part holds another.
   permissions:<AgentPermissionsPart key={`standing-${agent}`} company={company} slug={slug} agent={agent} name={name} owner={roleAtLeast(role,'owner')} canRevoke={roleAtLeast(role,'manager')}/>,tasks:tasksTab,library,
   // The files of the Conversation it is opened from (#1331): read from the browser when shown, from the Conversation's
   // Engine session, as the thread's own files are (#880).
   files:conversation?<ConversationFilesPart key={`files-${conversation}`} slug={slug} conversation={conversation} agentName={name}/>:undefined,
   memory:<AgentMemoryPart key={agent} company={company} person={me} agent={{id:agent,name}} canReset={roleAtLeast(role,'owner')} canEdit={roleAtLeast(role,'manager')} canForget={roleAtLeast(role,'owner')} knowledgeHref={companyKnowledgeHref(slug,role)} introAsHelp={memoryAsHelp}/>,
   log,logCount:count??rows.length};
 return {status:faceOf(agent).state,parts};
}
