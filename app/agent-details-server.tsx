import type { ReactNode } from 'react';
import { getI18n } from '@/lib/i18n-server';
import type { supabase } from '@/lib/supabase';
import { feedSince } from '@/lib/numbers.mjs';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import { agentLogFilter, latestActivity, pickTab, type DetailsTab } from '@/lib/agent-details.mjs';
import { agentFaceStates, type AgentFaceState } from '@/lib/agent-face-states';
import type { LogRow } from '@/lib/activity-log.mjs';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { FeedText, LogEntry } from '@/app/c/[slug]/log/entries';
import { logColumns, logPeople } from '@/lib/activity-log-read';
import { detailsTabs } from '@/app/agent-details-tabs';
import { ConnectedTools } from '@/app/connected-tools';
import { AgentLibrary } from '@/app/agent-library';
import { AgentScreen } from '@/app/agent-screen';
import { AgentMemoryPart, AgentPermissionsPart, ConversationFilesPart } from '@/app/agent-details-parts';
import { AgentRoutines } from '@/app/agent-routines';
import { companyKnowledgeHref } from '@/lib/settings-overlay.mjs';
import { AgentBoardTasks } from '@/app/agent-board-tasks';
import { AgentActivity } from '@/app/agent-activity';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { openTurnsOf } from '@/lib/open-turns.mjs';

type Db=Awaited<ReturnType<typeof supabase>>;
export type AgentDetailsView={status:AgentFaceState,tab:DetailsTab,tabs:Record<DetailsTab,ReactNode>};
const logShown=50;

// Opened from a Conversation (`conversation`), the Files tab lists that Conversation's files (#1331).
// The Agent's name and the reader's role may still be on their way: a page can start the details' reads beside its own
// (the chat does) and they are awaited with the first of them.
export async function agentDetails(db:Db,{company,companyName,agent,name:named,slug,me,role:roled,tab,conversation}:{company:string,companyName:string,agent:string,name:string|PromiseLike<string>,slug:string,me:string,role:string|PromiseLike<string>,tab?:string,conversation?:string}):Promise<AgentDetailsView> {
 // The Agent's state for the reader (#699), the sidebar's own read; the open Turn above says only what it is doing.
 const stateRead=agentFaceStates(db,company);
 // The Turns this server holds open for the Agent on the Engine's socket (#1473, #1511), in anyone's Conversation; the
 // rows read with the reader's session name only theirs, so a teammate's Turn says only that it is a teammate's.
 const turns=openTurnsOf(company).filter(turn=>turn.agent===agent);
 const open=turns.map(turn=>turn.conversation);
 // A Team chat's Turn (#2081) is held under a key that is no Conversation's id, and no Member's own: it is only looked up
 // among the rows a Member started, which would fail on it as a uuid.
 const privateOpen=turns.filter(turn=>!turn.team).map(turn=>turn.conversation);
 const [{t,language},name,role,{data:logRows,count},{data:mine}]=await Promise.all([getI18n(),named,roled,
  db.from('company_log').select(logColumns,{count:'exact'}).eq('company_id',company).or(agentLogFilter(agent)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(logShown),
  privateOpen.length?db.from('conversations').select('id').eq('company_id',company).in('id',privateOpen):Promise.resolve({data:[]}),
 ]);
 const writer=canCreateCard({role});
 const rows=(logRows||[]) as LogRow[];
 // The earliest of its open Turns gives the row its start (#1606).
 const since=Math.min(...turns.map(turn=>turn.since??Infinity));
 const run=open.length?{startedAt:Number.isFinite(since)?new Date(since).toISOString():undefined,mine:!!mine?.length}:undefined;
 const [{of:faceOf},people]=await Promise.all([stateRead,logPeople(db,company)]);
 const recent=latestActivity(rows,feedSince());

 // "Working now" follows the Agent's live state, as the head does (#1606, app/agent-activity.tsx).
 const activity=<AgentActivity agent={agent} state={faceOf(agent).state} run={run}
  recent={recent.length?recent.map(row=><li key={row.id} className="panel-row"><span className="panel-row__text">
   <span className="panel-row__t"><FeedText row={row} people={people} t={t} language={language} slug={slug} role={role}/></span>
   <FeedWhen value={row.created_at} className="panel-row__d"/>
  </span></li>):undefined}/>;

 // Its Cards on the Company's Engine board (spec #831, #846), read in the browser after the panel is drawn (ADR 0030).
 const tasksTab=<AgentBoardTasks key={`tasks-${agent}`} company={company} companyName={companyName} slug={slug} agent={agent}/>;

 const log=rows.length?<div className="lg-wrap"><LogDays items={rows.map(row=>({id:row.id,at:row.created_at,node:<LogEntry row={row} people={people} me={me} t={t} language={language} faceSize={24} slug={slug} role={role}/>}))}/></div>:undefined;

 // The Agent's Library (#194): the Owner and Managers open it, and the route refuses anyone below them. Its folder is
 // read in the browser after the panel is drawn, so no page waits on the Engine.
 const library=roleAtLeast(role,'manager')?<AgentLibrary company={company} slug={slug} agent={agent} name={name}/>:undefined;

 return {status:faceOf(agent).state,tab:pickTab(tab),
  // The Agent's Screen (#712): read in the browser after the panel is drawn; Wake it is for a Member who is not a Viewer.
  tabs:detailsTabs({t,slug,agent,agentName:name,screen:<AgentScreen key={`screen-${agent}`} company={company} agent={agent} name={name} canWake={writer}/>,activity,tools:<ConnectedTools company={company} agent={agent} name={name} owner={roleAtLeast(role,'owner')}/>,
   // The Agent's Routines (#205): read in the browser too; the Owner and Managers change them, as in Settings (#31).
   routines:<AgentRoutines key={agent} company={company} agent={agent} name={name} canManage={roleAtLeast(role,'manager')} canWrite={writer}/>,
   // Its standing permissions (#166) and its memory (#350) are its own Engine profile's: each is read from the browser
   // when shown (#769, ADR 0030), so the details never wait on the Engine and no part holds another.
   permissions:<AgentPermissionsPart key={`standing-${agent}`} company={company} agent={agent} canRevoke={roleAtLeast(role,'manager')}/>,tasks:tasksTab,library,
   // The files of the Conversation it is opened from (#1331): read from the browser when shown, from the Conversation's
   // Engine session, as the thread's own files are (#880).
   files:conversation?<ConversationFilesPart key={`files-${conversation}`} slug={slug} conversation={conversation} agentName={name}/>:undefined,
   memory:<AgentMemoryPart key={agent} company={company} agent={{id:agent,name}} canReset={roleAtLeast(role,'owner')} canEdit={roleAtLeast(role,'manager')} canForget={roleAtLeast(role,'owner')} knowledgeHref={companyKnowledgeHref(slug,role)}/>,
   log,logCount:count??rows.length})};
}
