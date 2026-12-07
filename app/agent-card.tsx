// Lead's agent cards (design-reference: agentCardHTML).
import enText from '@/lib/messages/agent-card.en.json';
import arText from '@/lib/messages/agent-card.ar.json';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { Birth } from '@/components/face-moments';
import { ChangeLookLink } from '@/app/agent-look-window';
import { ShellIcon } from '@/components/shell-icon';
import { madeDay, useZone } from '@/app/agent-made';
import { AgentSwitch } from '@/app/agent-switch';
import { useAgentSeersPlace } from '@/app/agent-seers-client';
import { counted } from '@/lib/i18n.mjs';
import { seenBy, type AgentSeers } from '@/lib/agent-seers.mjs';
import type { MadeAgent } from '@/lib/conversations';

function useCardText() {
 const {language}=useI18n(); const own:Record<string,string>=language==='ar'?arText:enText;
 const c=(key:string,...values:unknown[])=>own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 return {c};
}

// The three things no Agent does without a person (ADR 0006, 0008).
const never=['madeAgentPublish','madeAgentSpend','madeAgentMessage'];
function AgentRows({job,apps,children}:{job:string,apps:string[],children?:ReactNode}) {
 const {c}=useCardText();
 return <dl className="kv ac-kv">
  <div className="kv__row"><dt>{c('madeAgentJob')}</dt><dd dir="auto">{job}</dd></div>
  <div className="kv__row"><dt>{c('madeAgentApps')}</dt><dd>{apps.length?apps.map((app,index)=><Fragment key={index}>{index>0&&c('madeAgentAppsJoin')}<bdi>{app}</bdi></Fragment>):c('madeAgentNoApps')}</dd></div>
  <div className="kv__row"><dt>{c('madeAgentNever')}</dt><dd><ul className="ac-never">{never.map(key=><li key={key}><ShellIcon name="hand"/><span>{c(key)}</span></li>)}</ul></dd></div>
  {children}
 </dl>;
}

// Who sees the made Agent (#1548), read when the card is drawn: Administrators always, another Member once given it. A
// reader who may change it (Manager and up, setAgentVisible's rule) has "Choose", which opens the Members who are not
// Administrators inside the card, each with the switch Settings › Members draws, saved and logged as there. Anyone else
// reads the row alone; a read that fails, or a card under no provider (app/agent-seers-client), draws no row.
function SeenRow({agent}:{agent:MadeAgent}) {
 const {t}=useI18n(); const {c}=useCardText(); const place=useAgentSeersPlace();
 const [seers,setSeers]=useState<AgentSeers|null>(null); const [open,setOpen]=useState(false);
 const company=place?.company, read=place?.read;
 useEffect(()=>{
  if(!company||!read) return;
  let live=true;
  read(company,agent.id).then(answer=>{ if(live) setSeers(answer); },()=>{});
  return ()=>{ live=false; };
 },[company,read,agent.id]);
 if(!seers||!place) return null;
 const members=seers.members;
 const words=seers.seen==='admins'?c('madeAgentSeenAdmins'):seers.seen==='everyone'?c('madeAgentSeenEveryone')
  :seers.count===null?c('madeAgentSeenChosen'):c(...counted('madeAgentSeenSome',seers.count) as [string,...unknown[]]);
 const turned=(person:string,on:boolean)=>setSeers(now=>{
  if(!now?.members) return now;
  const next=now.members.map(member=>member.person===person?{...member,on}:member);
  return {...seenBy(next),members:next};
 });
 const list=`ac-seers-${agent.id}`;
 return <div className="kv__row ac-seen"><dt>{c('madeAgentSeen')}</dt><dd>
  <span className="ac-seen__line"><span data-seen={seers.seen}>{words}</span>
   {members&&members.length>0&&<button type="button" className="link-btn" aria-expanded={open} aria-controls={list} aria-label={c('madeAgentChooseLabel',agent.name)} onClick={()=>setOpen(!open)}>{c('madeAgentChoose')}</button>}</span>
  {members&&open&&<ul className="ac-seers" id={list}>{members.map(member=><li key={member.person}>
   <span className="ac-seers__who"><bdi>{member.name||t('member')}</bdi><span className="ac-seers__role">{t(member.role)}</span></span>
   <AgentSwitch company={place.company} target={member.person} agent={agent.id} agentName={agent.name} personName={member.name||t('member')} on={member.on} label={`${member.name||t('member')} · ${agent.name}`} save={place.save} saved={on=>turned(member.person,on)}/>
  </li>)}</ul>}
 </dd></div>;
}

// `fresh`: Lead made it while the Conversation was open, so it rises in (design-reference: agentCardHTML's card-in).
export function MadeCard({slug,agent,fresh=false}:{slug:string,agent:MadeAgent,fresh?:boolean}) {
 const {t,language}=useI18n(); const zone=useZone(); const {c}=useCardText();
 return <div className={`ac-card${fresh?' card-in':''}`} role="group" aria-label={c('madeAgentLabel',agent.name)}>
  <div className="hcard__top"><span className="badge badge--made" data-utc={agent.fresh?undefined:zone}><ShellIcon name="check"/>{c('madeAgentMade')} · {agent.fresh?t('agentNew'):madeDay(agent.created_at,language,zone)}</span></div>
  <div className="card__head"><span aria-hidden="true" data-birth><AgentFace agent={agent.id} size={48}/></span><div className="card__titles"><span className="card__title"><bdi>{agent.name}</bdi></span></div></div>
  {agent.fresh&&<Birth agent={agent.id}/>}
  <AgentRows job={agent.job} apps={agent.apps}><SeenRow agent={agent}/></AgentRows>
  <div className="ac-actions"><Link className="btn btn--primary" href={`/c/${slug}/chat/${agent.id}`}>{c('madeAgentOpen',agent.name)}</Link><ChangeLookLink agent={agent}/></div>
  <p className="ac-tip"><ShellIcon name="chat"/><span>{c('madeAgentTip')}</span></p>
 </div>;
}
