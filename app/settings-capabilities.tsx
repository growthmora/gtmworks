'use client';
import { useDeferredValue, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { overlaySections } from '@/lib/settings-overlay.mjs';
import { capabilities, capabilityHref, findCapabilities, type Capability, type CapabilityHome } from '@/lib/engine-capabilities.mjs';
import { SettingsIcon } from './settings-icons';

// Settings › Everything the Engine can do (#3707; design-reference-layout/app/r7-hermes.js): every capability of the
// pinned Engine under its heading, each saying where it lives in gtmworks and opening it for a reader whose Role may, a
// held one naming the decision that holds it, and one shown only in part naming what finishes it. The list is
// gtmworks's own (lib/engine-capabilities.mjs); nothing here is read from the Engine.
const tabs: Record<string, string> = {
 activity: 'agentsPlaceTabActivity', tasks: 'agentsPlaceTabTasks', files: 'agentsPlaceTabFiles', memory: 'agentsPlaceTabMemory',
 routines: 'agentsPlaceTabRoutines', tools: 'agentsPlaceTabTools', learning: 'agentsPlaceTabLearning', log: 'agentsPlaceTabLog', settings: 'agentsPlaceTabSettings',
};
const pages: Record<string, string> = {
 chat: 'capHomeChat', conversations: 'capHomeConversations', skills: 'capHomeSkills', 'work/kanban': 'capHomeKanban', team: 'capHomeTeam', agents: 'capHomeAgents',
};
const stateKeys = { shown: 'capShown', partly: 'capPartly', held: 'capHeld' } as const;

export function EngineCapabilities({slug,role,installOwner,main}:{slug:string,role:string,installOwner:boolean,main:{id:string,name:string}|null}) {
 const {t}=useI18n();
 const [query,setQuery]=useState('');
 const wanted=useDeferredValue(query);
 const groups=findCapabilities(wanted,t);
 const count=groups.reduce((sum,[,rows])=>sum+rows.length,0);
 const where=(home:CapabilityHome)=>home.settings?t(overlaySections.find(([key])=>key===home.settings)?.[1]??home.settings)
  :home.path?t(pages[home.path])
  :home.advanced?(main?t('capHomeAdvanced',main.name):t('capHomeAdvancedMain'))
  :main?t('capHomeAgent',main.name,t(tabs[home.agent!])):t('capHomeAgentMain',t(tabs[home.agent!]));
 const row=(item:Capability)=>{
  const name=t(`cap.${item.id}`);
  const href=capabilityHref(item.home,{slug,role,installOwner,main:main?.id});
  return <li key={item.id} className="panel-row cap-row" id={`cap-${item.id}`}>
   <span className="panel-row__text">
    <span className="panel-row__t">{name}</span>
    <span className="panel-row__d"><span className={`badge cap-state is-${item.state}`}>{item.state==='held'&&<SettingsIcon name="shield"/>}{t(stateKeys[item.state])}</span> {t('capWhere',where(item.home))}</span>
    {item.state==='held'&&<span className="panel-row__d">{t('capHeldWhy',item.adr!,t(`capAdr.${item.adr}`))}</span>}
    {item.state==='partly'&&<span className="panel-row__d">{t('capPartlyRest',t(`capSlice.${item.slice}`))}</span>}
   </span>
   {href&&<Link className="btn btn--secondary btn--sm cap-open" href={href} aria-label={t(item.state==='held'?'capOpenHeldNamed':'capOpenNamed',name)}>{t(item.state==='held'?'capOpenHeld':'capOpen')}</Link>}
  </li>;
 };
 return <div className="dp-sections caps">
  <div className="adv-search cap-search"><label className="sr-only" htmlFor="cap-q">{t('capFind')}</label>
   <input type="search" id="cap-q" className="set-input" autoComplete="off" placeholder={t('capFind')} value={query} onChange={event=>setQuery(event.target.value)}/>
   <span className="cap-count" role="status">{t('capCount',String(count),String(capabilities.length))}</span></div>
  {groups.length?groups.map(([group,rows])=><section key={group} className="dp-sec" aria-labelledby={`cap-h-${group}`}>
   <h4 className="dp-label" id={`cap-h-${group}`}>{t(`capGroup.${group}`)}</h4>
   <ul className="panel-card">{rows.map(row)}</ul>
  </section>)
  :<div className="panel-card"><p className="panel-empty" id="cap-none">{t('capNone',query)}</p></div>}
 </div>;
}
