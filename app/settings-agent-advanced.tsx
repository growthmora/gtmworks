'use client';
import { useDeferredValue, useState, type KeyboardEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { AdvancedCategory, AdvancedSetting } from '@/lib/agent-advanced-settings.mjs';
import { matchesSetting } from '@/lib/setting-search.mjs';
import { SettingsIcon } from './settings-icons';
import { useSettingsPart, firstReading, PartReading } from './settings-part-read';
import { holdSaved, savedAt, savedToast, send, useSave } from './settings-saved';
import { toast } from './toast';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

// An Agent's Advanced settings tab (#1211, spec #1126): every setting the Engine publishes for the Agent's profile,
// grouped in the Engine's own category order, each with Hermes's description, its value and its choices. The frame (the
// words, the left-out line and the search box) is drawn at once; the settings arrive after it, read by the browser
// through the Settings parts' queue (ADR 0030, app/settings-part-read.tsx). A setting's name, its category, its
// description, its value and its choices are Hermes's own, shown as Hermes writes them, in English and left to right in
// the Arabic interface too, so a setting can be looked up by the name Hermes's documentation uses. A text, number, yes/no
// or choice setting is changed in place (#1212) through the one write path for an Engine setting (POST
// /api/agent-settings): the row says "Saving" while the Engine writes it and reads it back, then shows the value the
// Engine reports, held as Settings holds every saved value (app/settings-saved.ts). Every screen reads the same Engine
// profile, so a change made on another screen shows here from the tab's next read. A write the Engine did not keep, or a
// value it refused, puts the row back on the value before it and says why. Once a change is kept, the row offers to apply
// that value to every Agent of the Company (#1213, ADR 0036 item 8): one act, through the Company-wide apply the default
// model uses (lib/company-apply.mjs), and nothing is kept. Each Agent's tab then reads its own
// value from the Engine; an Agent the value was not written to is named, and applying again tries it again.
type Read={state:string,categories:AdvancedCategory[]|null,leftOut:number|null};
const url=(company:string,agent:string)=>`/api/agent-advanced-settings?${new URLSearchParams({company,agent})}`;
// A value as Hermes's config holds it: text as it is, a number, true or false, a list or a group as JSON; none is a dash.
const shown=(value:unknown)=>value===null||value===undefined||value===''?'—':typeof value==='string'?value:JSON.stringify(value);
// The tab's own key for a saved value: a change made on another screen shows here from the tab's next read of the Engine.
const heldKey=(company:string,agent:string,setting:string)=>`advanced:${company}:${agent}:${setting}`;
// The route's refusal as the row's line: a wrong value says why, a write the Engine did not keep says so.
function refusalKey(error:string,problem:unknown) {
 if(error==='settingInvalid') return problem==='choice'?'advancedNotAChoice':problem==='limit'?'advancedOutOfRange':problem==='shape'?'advancedNotEditable':'advancedWrongType';
 if(error==='settingMismatch') return 'advancedNotKept';
 if(error==='settingHeld') return 'advancedHeldRefused';
 if(error==='settingNotAllowed') return 'advancedOwnerOnly';
 if(error==='settingAgentShared') return 'advancedShared';
 return 'advancedError';
}
// The answer's Agents that did not take the value, by name.
type Outcome={agent?:unknown,name?:unknown,outcome?:unknown};
const outcomesOf=(data:Record<string,unknown>|null)=>Array.isArray(data?.agents)?data.agents as Outcome[]:[];
const onEnter=(event:KeyboardEvent<HTMLInputElement>)=>{ if(event.key==='Enter') event.currentTarget.blur(); };

// One setting's control: a switch for a yes/no, the description's choices for a choice, a field for a number or a text.
function AdvancedValue({company,agent,setting,readAt}:{company:string,agent:string,setting:AdvancedSetting,readAt:number}) {
 const {t}=useI18n();
 const saved=useSave<unknown>(heldKey(company,agent,setting.key),setting.value,readAt);
 const [problem,setProblem]=useState<unknown>(null);
 // The value just kept, offered to every Agent of the Company; gone once another change is made. Wrapped, so a kept
 // empty value is still an offer.
 const [kept,setKept]=useState<{value:unknown}|null>(null);
 const [applying,setApplying]=useState(false);
 const [missed,setMissed]=useState<string[]>([]); const [applyError,setApplyError]=useState('');
 const id=`adv-v-${setting.key}`;
 // A refusal is named by the control it belongs to, for a screen reader coming back to it.
 const described=saved.error?`${id}-err`:undefined;
 const write=async(value:unknown)=>{
  if(value===saved.value) return;
  const answer=await saved.save(value,()=>send('/api/agent-settings',{company,agent,setting:setting.key,value}),found=>found.data?.value);
  if(!answer.newest) return;
  setProblem(answer.ok?null:answer.data?.problem??null);
  setMissed([]); setApplyError('');
  if(answer.ok) { savedToast(t,answer,t('advancedSaved',setting.key,shown(answer.data?.value))); setKept({value:answer.data?.value}); }
  else setKept(null);
 };
 const applyEvery=async()=>{
  if(!kept) return;
  setApplying(true); setMissed([]); setApplyError('');
  const answer=await send('/api/agent-settings',{company,setting:setting.key,value:kept.value,every:true});
  setApplying(false);
  if(!answer.ok) { setApplyError(t(refusalKey(answer.error,answer.data?.problem))); return; }
  const at=savedAt(answer); const outcomes=outcomesOf(answer.data);
  // Each Agent written holds the value on its own tab until that tab reads the Engine again.
  for(const row of outcomes) if((row.outcome==='written'||row.outcome==='unchanged')&&typeof row.agent==='string') holdSaved(heldKey(company,row.agent,setting.key),answer.data?.value,at);
  const notWritten=outcomes.filter(row=>row.outcome!=='written'&&row.outcome!=='unchanged');
  setMissed(notWritten.map(row=>String(row.name||'')||'—'));
  if(!notWritten.length) { toast(t('advancedAppliedEvery',setting.key,shown(answer.data?.value))); setKept(null); }
 };
 const value=saved.value;
 // Keyed by the value it shows, so a refused or dropped write puts the field back on the value held before it.
 const control=setting.type==='boolean'
  ?<button type="button" className="switch" role="switch" id={id} aria-checked={value===true} aria-label={setting.key} aria-describedby={described} aria-busy={saved.saving||undefined} onClick={()=>write(value!==true)}/>
  :setting.type==='select'
  ?<select className="set-input adv-input" id={id} dir="ltr" aria-label={setting.key} aria-describedby={described} value={typeof value==='string'?value:''} aria-busy={saved.saving||undefined} onChange={event=>write(event.target.value)}>
    {/* The value the Engine was read with and the one it now holds stay offered when they are not among the choices. */}
    {[...new Set([...[setting.value,value].filter((held):held is string=>typeof held==='string'&&!setting.choices?.includes(held)),...setting.choices??[]])].map(choice=><option key={choice||'none'} value={choice}>{choice||'—'}</option>)}
   </select>
  :setting.type==='number'
  ?<input className="set-input adv-input" id={id} key={String(value)} type="number" step="any" dir="ltr" aria-label={setting.key} aria-describedby={described} defaultValue={typeof value==='number'?String(value):''} aria-busy={saved.saving||undefined}
    onKeyDown={onEnter} onBlur={event=>{ const next=event.target.valueAsNumber; if(Number.isFinite(next)) void write(next); else event.target.value=typeof value==='number'?String(value):''; }}/>
  :<input className="set-input adv-input" id={id} key={String(value)} type="text" dir="ltr" autoComplete="off" aria-label={setting.key} aria-describedby={described} defaultValue={typeof value==='string'?value:value==null?'':String(value)} aria-busy={saved.saving||undefined}
    onKeyDown={onEnter} onBlur={event=>{ const next=event.target.value; if(!(next===''&&value==null)) void write(next); }}/>;
 return <span className="panel-row__meta adv-val adv-edit">
  {control}
  {saved.saving&&<span className="set-hint is-saving" role="status">{t('settingsSaving')}</span>}
  {saved.error&&<span className="set-err adv-err" id={described} role="alert">{t(refusalKey(saved.error,problem))}</span>}
  {kept&&!saved.saving&&!saved.error&&<button type="button" className="btn btn--secondary btn--sm adv-every" id={`${id}-every`} {...whileSaving(applying)}
   onClick={()=>{ if(!applying) applyEvery(); }}>{applying?t('settingsApplying'):t('advancedApplyEvery')}</button>}
  {applyError&&<span className="set-err adv-err" role="alert">{applyError}</span>}
  {missed.length>0&&<span className="set-err adv-err" role="alert">{t('settingsApplyNotWritten',missed.join(', '))}</span>}
 </span>;
}

export function AdvancedSettingsPart({company,agent,asked}:{company:string,agent:string,asked:number}) {
 const {t}=useI18n();
 const [query,setQuery]=useState('');
 const wanted=useDeferredValue(query);
 const read=useSettingsPart<Read>(url(company,agent),asked,data=>data?.state==='found'&&Array.isArray(data.categories));
 const categories=read.data?.state==='found'?read.data.categories:null;
 const matching=categories?.map(category=>({...category,settings:category.settings.filter(setting=>matchesSetting(setting,wanted))})).filter(category=>category.settings.length)??[];
 return <div className="dp-sections adv">
  <p className="ro-note" id="adv-left-out"><SettingsIcon name="shield"/><span>{t('advancedLeftOut')}</span></p>
  <div className="adv-search"><label className="sr-only" htmlFor="adv-q">{t('advancedSearch')}</label>
   <input type="search" id="adv-q" className="set-input" autoComplete="off" placeholder={t('advancedSearch')} value={query} onChange={event=>setQuery(event.target.value)}/></div>
  {firstReading(read)?<PartReading/>
   :!categories?<div className="panel-card"><p className="panel-empty" id="adv-unread"><span>{t('advancedUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></p></div>
   :!matching.length?<div className="panel-card"><p className="panel-empty" id="adv-none">{t('advancedNone')}</p></div>
   :matching.map(category=><section key={category.name} className="dp-sec adv-cat" aria-labelledby={`adv-h-${category.name}`}>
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
     {setting.editable?<AdvancedValue company={company} agent={agent} setting={setting} readAt={read.readAt}/>
      :<span className="panel-row__meta ro-val adv-val" dir="ltr" title={t('advancedReadOnly')}>{shown(setting.value)}</span>}
    </li>)}</ul>
   </section>)}
 </div>;
}
