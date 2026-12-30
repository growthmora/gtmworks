'use client';
import { useDeferredValue, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { settingsSections } from '@/lib/settings-sections.mjs';
import { capabilities, capabilityHref, findCapabilities, type Capability, type CapabilityHome } from '@/lib/engine-capabilities.mjs';
import { SettingsIcon } from './settings-icons';
import { agentPageTabLabels } from '@/lib/agent-page.mjs';
import en from '@/lib/messages/engine-capabilities.en.json';
import { named } from '@/lib/bidi';

// Settings › Everything the Engine can do (#3707; design-reference-layout/app/r7-hermes.js): every capability of the
// pinned Engine under its heading, each saying where it lives in gtmworks and opening it for a reader whose Role may. Only
// a row that is not simply there carries a state: one held off, with why, and one not shown (#4459). The list is
// gtmworks's own (lib/engine-capabilities.mjs); nothing here is read from the Engine. It loads only when its section is
// open (settings-lazy.tsx), and its strings live in engine-capabilities.en.json, in this component's own chunk, not in the
// catalogue every route loads; a section's or a tab's name is still the shared catalogue's.
const own:Record<string,string>=en;
const pages: Record<string, string> = {
 chat: 'capHomeChat', conversations: 'capHomeConversations', skills: 'capHomeSkills', 'work/kanban': 'capHomeKanban', team: 'capHomeTeam', agents: 'capHomeAgents',
};

export default function EngineCapabilities({slug,role,installOwner,main}:{slug:string,role:string,installOwner:boolean,main:{id:string,name:string}|null}) {
 const shared=useI18n().t;
 const t=(key:string,...values:unknown[])=>Object.hasOwn(own,key)?own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??'')):shared(key,...values);
 const [query,setQuery]=useState('');
 const wanted=useDeferredValue(query);
 const groups=findCapabilities(wanted,t);
 const count=groups.reduce((sum,[,rows])=>sum+rows.length,0);
 // The Agent's name is isolated: the row takes its direction from its own words (settings.css), so an Arabic name at the
 // start of "…’s Memory tab" turned the whole line round.
 const where=(home?:CapabilityHome)=>home?.settings?t(settingsSections.find(([key])=>key===home.settings)?.[1]??home.settings)
  :home?.path?t(pages[home.path])
  :home?.advanced?(main?named(t,'capHomeAdvanced',main.name):t('capHomeAdvancedMain'))
  :home&&main?named(t,'capHomeAgent',main.name,t(agentPageTabLabels[home.agent!])):home?t('capHomeAgentMain',t(agentPageTabLabels[home.agent!])):'';
 const row=(item:Capability)=>{
  const name=t(`cap.${item.id}`);
  const href=capabilityHref(item.home??null,{slug,role,installOwner,main:main?.id});
  return <li key={item.id} className="panel-row cap-row" id={`cap-${item.id}`}>
   <span className="panel-row__text">
    <span className="panel-row__t">{name}</span>
    <span className="panel-row__d">{item.state==='shown'?where(item.home)
     :<><span className="badge cap-state">{item.state==='held'&&<SettingsIcon name="shield"/>}{t(item.state==='held'?'capHeld':'capOff')}</span>{item.why&&<> {t(`capWhy.${item.why}`)}</>}</>}</span>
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
