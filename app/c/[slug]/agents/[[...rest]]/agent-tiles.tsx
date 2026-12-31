'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { faceStateWords } from '@/lib/agent-face-states';
import { SharedFace, SharedState } from '@/app/sidebar-live';
import { AgentAboutLine } from '@/app/agent-about-text';
import { AgentMissingMeta } from '@/app/agent-missing';
import { Empty } from '@/app/agent-details-tabs';
import { AgentsList } from '@/app/settings-agents-list';
import type { AgentsScreen } from './screen-read';

// The Agents place's tiles (#3707), each opening its Agent's page. `asked` is one time for every tile, so they share one
// read of the Agents' profiles.
export function AgentTiles({slug,company,agents,asked}:{slug:string,company:string,agents:AgentsScreen['agents'],asked:number}) {
 const {t}=useI18n();
 return <AgentsList id="ag-list" empty={<Empty text={t('conversationNoAgent')}/>} grid={t('teamAgents')}
  agents={agents.map(({id,name,is_default:main,state})=>({id,name,main,state,stateWords:t(faceStateWords[state]),row:<li>
   <Link className="ag-tile" href={agentPageHref(slug,id)}>
    <SharedFace agent={id} size={40} drawn={state} dot/>
    <span className="ag-tile__t"><span className="ag-tile__name"><bdi>{name}</bdi>{main&&<span className="badge">{t('mainAgent')}</span>}</span>
     <span className="ag-tile__about"><AgentAboutLine agent={id}/></span>
     {/* Idle is what an Agent is when nothing is said (#4459): a tile names any other state. */}
     <AgentMissingMeta company={company} agent={id} asked={asked}><SharedState agent={id} drawn={state} quietIdle className="ag-tile__state"/></AgentMissingMeta></span>
   </Link></li>}))}/>;
}
