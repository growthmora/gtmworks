'use client';
import { useEffect, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { readAgentSeersPage } from './agent-visibility-actions';
import type { AgentSeers } from '@/lib/agent-seers.mjs';

// Who sees an Agent, by name, on its page (#3486): the active Members with their Roles and whether they see it, shown
// to those who may manage access (Managers and Administrators). A read that fails draws nothing rather than a guess.
export function AgentSeersSection({slug,company,agent}:{slug:string,company:string,agent:{id:string;name:string;is_default:boolean}}) {
 const {t}=useI18n(); const [seers,setSeers]=useState<AgentSeers|null>(null);
 useEffect(()=>{
  let live=true;
  readAgentSeersPage(company,agent.id).then(answer=>{ if(live) setSeers(answer); },()=>{});
  return ()=>{ live=false; };
 },[company,agent.id]);
 if(!seers) return null;
 const shown=seers.members?.filter(member=>member.on)??[];
 const summary=seers.seen==='everyone'?t('settingsWhoSeesEveryone',agent.name):seers.seen==='admins'?t('settingsWhoSeesAdmins'):t('settingsWhoSeesChosen');
 return <section className="dp-sec" aria-labelledby="set-h-seen">
  <h5 className="dp-label" id="set-h-seen">{t('settingsWhoSees')}</h5>
  <div className="panel-card">
   <div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{summary}</span></span></div>
   {shown.map(member=><div className="panel-row" key={member.person}>
    <span className="panel-row__text"><span className="panel-row__t"><bdi>{member.name||t('member')}</bdi></span><span className="panel-row__d">{t(member.role)}</span></span>
   </div>)}
   <div className="panel-row"><span className="panel-row__text"><Link className="link-btn" href={settingsHref(slug,'members')}>{t('settingsWhoSeesManage')}</Link></span></div>
  </div>
 </section>;
}
