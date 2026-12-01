'use client';
import { useDeferredValue, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { AdvancedCategory } from '@/lib/agent-advanced-settings.mjs';
import { matchesSetting } from '@/lib/setting-search.mjs';
import { SettingsIcon } from './settings-icons';
import { useSettingsPart, firstReading, PartReading } from './settings-part-read';

// An Agent's Advanced settings tab (#1211, spec #1126): every setting the Engine publishes for the Agent's profile,
// grouped in the Engine's own category order, each with Hermes's description, its value and its choices. The frame (the
// words, the left-out line and the search box) is drawn at once; the settings arrive after it, read by the browser
// through the Settings parts' queue (ADR 0030, app/settings-part-read.tsx). A setting's name, its category, its
// description, its value and its choices are Hermes's own, shown as Hermes writes them, in English and left to right in
// the Arabic interface too, so a setting can be looked up by the name Hermes's documentation uses. Read-only in this
// ticket; the next makes it editable.
type Read={state:string,categories:AdvancedCategory[]|null,leftOut:number|null};
const url=(company:string,agent:string)=>`/api/agent-advanced-settings?${new URLSearchParams({company,agent})}`;
// A value as Hermes's config holds it: text as it is, a number, true or false, a list or a group as JSON; none is a dash.
const shown=(value:unknown)=>value===null||value===undefined||value===''?'—':typeof value==='string'?value:JSON.stringify(value);

export function AdvancedSettingsPart({company,agent,asked}:{company:string,agent:{id:string,name:string},asked:number}) {
 const {t}=useI18n();
 const [query,setQuery]=useState('');
 const wanted=useDeferredValue(query);
 const read=useSettingsPart<Read>(url(company,agent.id),asked,data=>data?.state==='found'&&Array.isArray(data.categories));
 const categories=read.data?.state==='found'?read.data.categories:null;
 const found=categories?.map(category=>({...category,settings:category.settings.filter(setting=>matchesSetting(setting,wanted))})).filter(category=>category.settings.length)??[];
 return <div className="dp-sections adv">
  <p className="set-hint" id="adv-intro">{t('advancedIntro',agent.name)}</p>
  <p className="ro-note" id="adv-left-out"><SettingsIcon name="shield"/><span>{t('advancedLeftOut')}</span></p>
  <div className="adv-search"><label className="sr-only" htmlFor="adv-q">{t('advancedSearch')}</label>
   <input type="search" id="adv-q" className="set-input" autoComplete="off" placeholder={t('advancedSearchPh')} value={query} onChange={event=>setQuery(event.target.value)}/></div>
  {firstReading(read)?<PartReading/>
   :!categories?<div className="panel-card"><p className="panel-empty" id="adv-unread">{t('advancedUnread')}</p></div>
   :!found.length?<div className="panel-card"><p className="panel-empty" id="adv-none">{t('advancedNone')}</p></div>
   :found.map(category=><section key={category.name} className="dp-sec adv-cat" aria-labelledby={`adv-h-${category.name}`}>
    <h5 className="dp-label" id={`adv-h-${category.name}`}><bdi dir="ltr">{category.name}</bdi></h5>
    <ul className="panel-card">{category.settings.map(setting=><li key={setting.key} className="panel-row adv-row" data-key={setting.key}>
     <span className="panel-row__text">
      <span className="panel-row__t adv-key" dir="ltr">{setting.key}</span>
      {setting.description&&<span className="panel-row__d adv-desc" dir="ltr">{setting.description}</span>}
      {setting.choices&&<details className="adv-choices"><summary>{t('advancedChoices')} <span className="num">{setting.choices.length}</span></summary>
       <span className="panel-row__d" dir="ltr">{setting.choices.map(choice=>choice||'—').join(', ')}</span></details>}
      {setting.held&&<span className="panel-row__d adv-held"><SettingsIcon name="shield"/><span>{t('advancedHeld')}: {t(setting.held)}</span></span>}
      {setting.shape&&<span className="panel-row__d adv-shape">{t('advancedNotEditable')}</span>}
     </span>
     <span className="panel-row__meta ro-val adv-val" dir="ltr" title={t('advancedReadOnly')}>{shown(setting.value)}</span>
    </li>)}</ul>
   </section>)}
 </div>;
}
