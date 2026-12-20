'use client';
import { usePathname } from 'next/navigation';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { faceStateWords } from '@/lib/agent-face-states';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { useAgentState, useShownState } from './sidebar-live';

// The Agent strip (#3809; design-reference-layout/system/shell.js astrip(), components.css .astrip): down the frame's end
// edge on a computer, a face for each Agent the reader sees, Lead first, each opening that Agent's page, and New agent
// for an Owner, as the sidebar's own New agent. Each face says the Agent's name and state, following the sidebar's poll;
// the Agent whose page is open is the current one. A phone has no strip: its Agents are in the drawer.
export function AgentStrip({slug,agents,owner}:{slug:string,agents:{id:string,name:string}[],owner:boolean}) {
 const {t}=useI18n();
 return <aside className="astrip" aria-label={t('agentStripLabel')}>
  {agents.map(agent=><StripFace key={agent.id} slug={slug} agent={agent}/>)}
  {owner&&<><span className="astrip-sep" aria-hidden="true"/>
   <Link className="astrip-new" href={`/c/${slug}/chat?new=agent`} aria-label={t('newAgent')} title={t('newAgent')}><ShellIcon name="plus"/></Link></>}
 </aside>;
}

function StripFace({slug,agent}:{slug:string,agent:{id:string,name:string}}) {
 const {t}=useI18n();
 const href=agentPageHref(slug,agent.id); const pathname=usePathname();
 const current=pathname===href||pathname.startsWith(`${href}/`);
 const state=useAgentState(agent.id); const words=t(faceStateWords[useShownState(agent.id)]);
 return <Link className="aface" href={href} aria-current={current?'page':undefined} aria-label={`${agent.name}, ${words}`} title={`${agent.name} · ${words}`}>
  <AgentFace agent={agent.id} size={24} state={state} dot live/>
 </Link>;
}
