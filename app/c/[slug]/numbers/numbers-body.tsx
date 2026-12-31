'use client';
import { useI18n } from '@/lib/i18n-client';
import type { Period } from '@/lib/numbers.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { visibleSections } from '@/lib/settings-sections.mjs';
import { AgentFace } from '@/components/agent-face';
import { PersonFace } from '@/app/person-face';
import { FeedWhen } from '../log/log-client';
import { FeedText, WhoFace } from '../log/entries';
import { SystemMark } from '../log/icons';
import { AgentsFigures, AgentsWeek, WaitingPanel } from './numbers-board';
import { NoApp, WaitingItems } from './parts';
import { NumbersTiles } from './tiles';
import type { NumbersRest } from './screen-read';

const waitFace=(item:WaitingItem)=>{
 // A permission request (#165) is its Agent's, so it shows the Agent's face (design-reference: renderDashboard's face(w.agent)).
 if(item.agent) return <span className="lg-face" aria-hidden="true"><AgentFace agent={item.agent.id} size={28}/></span>;
 if(item.asked_by) return <PersonFace name={item.asked_by} className="lg-av"/>;
 return <SystemMark/>;
};

/** Numbers under its head, from the screen's read: the figures as the Company laid them out, for a Role that is shown them,
 * then the Agents' work, their week and what waits on the reader. */
export function NumbersBody({slug,person,company,period,role,read:{readAt,week,waiting,layout}}:{slug:string,person:string,company:string,period:Period,role:string,read:NumbersRest}) {
 const {t}=useI18n();
 const agents=<>
  {/* The Agents' own figures for the period (#3369): from the board's read and Settings' Usage read, for the Roles that
      may open Usage. */}
  <AgentsFigures company={company} slug={slug} period={period} canUsage={roleAtLeast(role,'manager')} asked={readAt}/>
  <div className="dash-row">
   <AgentsWeek company={company} slug={slug} role={role} asked={readAt} logUnread={week.unread} unlisted={week.unlisted} logged={week.logged.map(entry=>({id:entry.id,at:entry.at,node:<><WhoFace who={entry.who}/><div className="feed__body"><span className="feed__t"><FeedText entry={entry} t={t} slug={slug} role={role}/></span><FeedWhen value={entry.at}/></div></>}))}/>
   <WaitingPanel company={company} slug={slug} writer={roleAtLeast(role,'contributor')} count={waiting.items.length} listUnread={waiting.unread}><WaitingItems t={t} slug={slug} items={waiting.items} face={waitFace}/></WaitingPanel>
  </div>
 </>;
 if(!layout) return <div className="dash__inner">{agents}</div>;
 return <NumbersTiles company={company} person={person} period={period} owner={roleAtLeast(role,'owner')} drawn={layout}
  noApp={<NoApp t={t} slug={slug} apps={visibleSections(role).some(([key])=>key==='apps')}/>}>{agents}</NumbersTiles>;
}
