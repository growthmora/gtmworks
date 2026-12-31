'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { faceStateWords, type AgentFaceState } from '@/lib/agent-face-states';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { AgentAboutLine } from './agent-about-text';
import { AgentMissingMeta } from './agent-missing';
import { AgentsList } from './settings-agents-list';
import { FocusReturn } from './settings-page-frame';
import { Head } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';

// Settings › Agents: every Agent the reader sees, each a link to its own page, with its state as the section's read found it
// (app/c/[slug]/settings/screen-read.ts, #5786). Drawn by the browser: the list that finds and orders the rows is
// there, and the server hands it their values, never a row it drew.
export function AgentsSection({slug,company,agents,asked,canManage,owner}:{slug:string,company:string,agents:{id:string,name:string,is_default:boolean,state:AgentFaceState}[],asked:number,canManage:boolean,owner:boolean}) {
 const {t}=useI18n();
 const main=agents.find(agent=>agent.is_default);
 // Only the Owner adds an Agent; any other Member tells them (#1012).
 const add=owner&&main?<Link className="btn btn--secondary btn--sm" title={t('settingsAskLead',main.name)} href={`/c/${slug}/chat?new=agent`}><SettingsIcon name="chat"/><span>{t('settingsAskLead',main.name)}</span></Link>
  :owner&&<button type="button" className="btn btn--secondary btn--sm" aria-disabled="true" title={t('soon')}><SettingsIcon name="chat"/><span>{t('settingsAskAgent')}</span></button>;
 return <><Head title={t('agents')} info={t('settingsAgentsSub')} extra={add}/>
  {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsAgentsRO')}</span></p>}
  {/* The search, sort and filter of Settings' long lists (#3427): each row drawn here, found and ordered there. */}
  <AgentsList empty={<p className="panel-empty">{t('noAgentsYet')}</p>} agents={agents.map(agent=>({id:agent.id,name:agent.name,main:agent.is_default,state:agent.state,stateWords:t(faceStateWords[agent.state]),
   row:<Link className="panel-row sov-ag" id={`sov-ag-${agent.id}`} href={agentPageHref(slug,agent.id,'settings')}>
   <AgentFace agent={agent.id} size={36} state={agent.state} dot/>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{agent.name}</bdi>{agent.is_default&&<> <span className="badge sov-badge">{t('mainAgent')}</span></>}</span>
    <AgentAboutLine agent={agent.id}/></span>
   <AgentMissingMeta company={company} agent={agent.id} asked={asked}><span className="panel-row__meta">{t(faceStateWords[agent.state])}</span></AgentMissingMeta>
   <span className="panel-row__icon sov-chev"><SettingsIcon name="forward"/></span></Link>}))}/><FocusReturn/></>;
}
