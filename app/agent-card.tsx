// Lead's agent cards (design-reference: agentCardHTML).
import enText from '@/lib/messages/agent-card.en.json';
import arText from '@/lib/messages/agent-card.ar.json';
import { Fragment } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { Birth } from '@/components/face-moments';
import { ChangeLookLink } from '@/app/agent-look-window';
import { ShellIcon } from '@/components/shell-icon';
import { madeDay, useZone } from '@/app/agent-made';
import type { MadeAgent } from '@/lib/conversations';

function useCardText() {
 const {language}=useI18n(); const own:Record<string,string>=language==='ar'?arText:enText;
 const c=(key:string,...values:unknown[])=>own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 return {c};
}

// The three things no Agent does without a person (ADR 0006, 0008).
const never=['madeAgentPublish','madeAgentSpend','madeAgentMessage'];
function AgentRows({job,apps}:{job:string,apps:string[]}) {
 const {c}=useCardText();
 return <dl className="kv ac-kv">
  <div className="kv__row"><dt>{c('madeAgentJob')}</dt><dd dir="auto">{job}</dd></div>
  <div className="kv__row"><dt>{c('madeAgentApps')}</dt><dd>{apps.length?apps.map((app,index)=><Fragment key={index}>{index>0&&c('madeAgentAppsJoin')}<bdi>{app}</bdi></Fragment>):c('madeAgentNoApps')}</dd></div>
  <div className="kv__row"><dt>{c('madeAgentNever')}</dt><dd><ul className="ac-never">{never.map(key=><li key={key}><ShellIcon name="hand"/><span>{c(key)}</span></li>)}</ul></dd></div>
 </dl>;
}

// `fresh`: Lead made it while the Conversation was open, so it rises in (design-reference: agentCardHTML's card-in).
export function MadeCard({slug,agent,fresh=false}:{slug:string,agent:MadeAgent,fresh?:boolean}) {
 const {t,language}=useI18n(); const zone=useZone(); const {c}=useCardText();
 return <div className={`ac-card${fresh?' card-in':''}`} role="group" aria-label={c('madeAgentLabel',agent.name)}>
  <div className="hcard__top"><span className="badge badge--made" data-utc={agent.fresh?undefined:zone}><ShellIcon name="check"/>{c('madeAgentMade')} · {agent.fresh?t('agentNew'):madeDay(agent.created_at,language,zone)}</span></div>
  <div className="card__head"><span aria-hidden="true" data-birth><AgentFace agent={agent.id} size={48}/></span><div className="card__titles"><span className="card__title"><bdi>{agent.name}</bdi></span></div></div>
  {agent.fresh&&<Birth agent={agent.id}/>}
  <AgentRows job={agent.job} apps={agent.apps}/>
  <div className="ac-actions"><Link className="btn btn--primary" href={`/c/${slug}/chat/${agent.id}`}>{c('madeAgentOpen',agent.name)}</Link><ChangeLookLink agent={agent}/></div>
  <p className="ac-tip"><ShellIcon name="chat"/><span>{c('madeAgentTip')}</span></p>
 </div>;
}
