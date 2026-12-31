'use client';
import { useState } from 'react';
import { useFocusNext } from './while-saving';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import type { AgentMemorySettings, MemoryProviders, MemoryWorks } from '@/lib/agent-memory-settings.d.mts';
import type { MemoryProviderField, MemoryProviderState } from '@/lib/engine.mjs';
import { PartUnread, usePart } from './agent-details-parts';
import { savedToast, send, useSave } from './settings-saved';
import { toast } from './toast';

// What an Agent's Memory tab shows past its notes (#3707; design-reference-layout/app/agent-memory.js "How its memory
// works" and "Long-term memory"): the Engine's own five keys of how its memory works and the long-term memory provider
// its profile uses, read for every Member who sees the Agent (lib/agent-memory-settings.mjs). An Administrator changes
// each key through the one write path for an Engine setting (POST /api/agent-settings), the control saying "Saving"
// until the Engine has read it back, and uses a provider the Engine says is ready. One that needs its key set is set up
// here with its other fields; its key is kept in Settings › Tools' keys and never shown.
// The five keys carry when they were read, so keys kept over an unread answer never pass for newer than a save made since (#5356).
type Loaded={own:boolean,works:{settings:MemoryWorks,readAt:number}|null,provider:MemoryProviders|null};
const loadedOf=(body:unknown):Loaded|null=>{
 const read=body as Partial<Extract<AgentMemorySettings,{state:'found'}>&{readAt:number}>|null;
 if(read?.state!=='found'||typeof read.own!=='boolean') return null;
 return {own:read.own,works:read.settings?{settings:read.settings,readAt:typeof read.readAt==='number'?read.readAt:Date.now()}:null,provider:read.provider??null};
};
const unreadOf=(loaded:Loaded)=>(['works','provider'] as const).filter(key=>!loaded[key]);
// The prototype's sizes, the Engine's own default in the middle of each (2200 and 1375, docs/engine-probes/memory-learning.md M1).
const noteSizes=[1100,2200,4400]; const peopleSizes=[690,1375,2750];
const nudges=[5,10,15,30,0];
const keyOf={on:'memory.memory_enabled',peopleOn:'memory.user_profile_enabled',limit:'memory.memory_char_limit',peopleLimit:'memory.user_char_limit',nudge:'memory.nudge_interval'} as const;
const stateWords:Record<MemoryProviderState,string>={ready:'memoryProviderReady',needs_config:'memoryProviderNeedsKey',unavailable:'memoryProviderUnavailable',missing:'memoryProviderMissing'};
const refusalWords=(error:string)=>error==='settingNotAllowed'||error==='memorySettingsNotAllowed'?'memoryWorksOwnerOnly':error==='settingAgentShared'||error==='memorySettingsShared'?'memoryWorksShared':error==='memoryProviderRefused'?'memoryProviderNotReady':'memoryWorksFailed';

export function AgentMemoryWorks({company,agent,name,owner,toolKeysHref}:{company:string,agent:string,name:string,owner:boolean,toolKeysHref?:string}) {
 const {t}=useI18n();
 const [read,reread,asking]=usePart(`/api/agent-memory-settings?company=${company}&agent=${agent}`,loadedOf,{unreadOf});
 if(read.state==='loading') return <section className="dp-sec" aria-busy="true"><p className="panel-empty">{t('memoryWorksReading')}</p></section>;
 if(read.state==='failed') return <section className="dp-sec"><PartUnread words={t('memoryWorksUnread')} again={reread} asking={asking}/></section>;
 const loaded=read.value;
 const canChange=owner&&loaded.own;
 return <>
  <section className="dp-sec" aria-labelledby="mw-h">
   <h3 className="dp-label" id="mw-h"><span>{t('memoryWorks')}</span></h3>
   {loaded.works?<Works company={company} agent={agent} name={name} works={loaded.works.settings} readAt={loaded.works.readAt} canChange={canChange}/>
    :<PartUnread words={t('memoryWorksUnread')} again={reread} asking={asking}/>}
   {!owner&&<p className="ag-note" id="mw-owner">{t('memoryWorksOwnerOnly')}</p>}
   {owner&&!loaded.own&&<p className="ag-note">{t('memoryWorksShared')}</p>}
  </section>
  <section className="dp-sec" aria-labelledby="lm-h">
   <h3 className="dp-label" id="lm-h"><span>{t('memoryLongTerm')}</span></h3>
   {loaded.provider?<Providers company={company} agent={agent} provider={loaded.provider} canChange={canChange} toolKeysHref={toolKeysHref} reread={reread}/>
    :<PartUnread words={t('memoryLongTermUnread')} again={reread} asking={asking}/>}
  </section>
 </>;
}

// The five keys, each saved on its own as it changes.
function Works({company,agent,name,works,readAt,canChange}:{company:string,agent:string,name:string,works:MemoryWorks,readAt:number,canChange:boolean}) {
 const {t}=useI18n();
 const held=(key:keyof MemoryWorks)=>`memory:${company}:${agent}:${key}`;
 const on=useSave<boolean|null>(held('on'),works.on,readAt);
 const peopleOn=useSave<boolean|null>(held('peopleOn'),works.peopleOn,readAt);
 const limit=useSave<number|null>(held('limit'),works.limit,readAt);
 const peopleLimit=useSave<number|null>(held('peopleLimit'),works.peopleLimit,readAt);
 const nudge=useSave<number|null>(held('nudge'),works.nudge,readAt);
 const write=async<T,>(saved:ReturnType<typeof useSave<T>>,key:keyof MemoryWorks,value:T,label:string)=>{
  if(!canChange||value===saved.value) return;
  const answer=await saved.save(value,()=>send('/api/agent-settings',{company,agent,setting:keyOf[key],value}),found=>(found.data?.value as T)??value);
  if(answer.newest&&answer.ok) savedToast(t,answer,t('memoryWorksSaved',name,label));
  if(answer.newest&&!answer.ok) toast(t(refusalWords(answer.error)),{icon:'shield'});
 };
 const flag=(saved:ReturnType<typeof useSave<boolean|null>>,key:'on'|'peopleOn',title:string)=><li className="panel-row">
  <span className="panel-row__text"><span className="panel-row__t" id={`mw-${key}-t`}>{t(title)}</span></span>
  <button type="button" className="switch" role="switch" id={`mw-${key}`} aria-checked={saved.value===true} aria-labelledby={`mw-${key}-t`}
   aria-busy={saved.saving||undefined} disabled={!canChange||saved.value===null} onClick={()=>write(saved,key,saved.value!==true,t(title))}/>
 </li>;
 const size=(saved:ReturnType<typeof useSave<number|null>>,key:'limit'|'peopleLimit',title:string,sizes:number[])=>{
  const value=saved.value; const choices=value!==null&&!sizes.includes(value)?[...sizes,value]:sizes;
  return <li className="panel-row mw-size">
   <span className="panel-row__text"><span className="panel-row__t" id={`mw-${key}-t`}>{t(title)}</span>
    <span className="panel-row__d">{value===null?t('memoryWorksUnknown'):t('memoryWorksChars',value.toLocaleString('en-US'))}</span></span>
   <span className="seg" role="radiogroup" aria-labelledby={`mw-${key}-t`} aria-busy={saved.saving||undefined}>
    {choices.map((choice,at)=><button key={choice} type="button" role="radio" className="seg__b" aria-checked={value===choice} disabled={!canChange}
     onClick={()=>write(saved,key,choice,t(title))}>{at<3&&sizes.includes(choice)?t(['memorySizeSmall','memorySizeNormal','memorySizeLarge'][at]):choice.toLocaleString('en-US')}</button>)}
   </span>
  </li>;
 };
 const nudgeValue=nudge.value; const nudgeChoices=nudgeValue!==null&&!nudges.includes(nudgeValue)?[...nudges,nudgeValue]:nudges;
 return <>
  <ul className="panel-card">
   {flag(on,'on','memoryKeepNotes')}
   {flag(peopleOn,'peopleOn','memoryRememberPeople')}
   {size(limit,'limit','memoryNotesSpace',noteSizes)}
   {size(peopleLimit,'peopleLimit','memoryPeopleSpace',peopleSizes)}
   <li className="panel-row">
    <span className="panel-row__text"><label className="panel-row__t" htmlFor="mw-nudge">{t('memoryNudge')}</label></span>
    <select className="set-input" id="mw-nudge" value={nudgeValue===null?'':String(nudgeValue)} disabled={!canChange||nudgeValue===null} aria-busy={nudge.saving||undefined}
     onChange={event=>write(nudge,'nudge',Number(event.target.value),t('memoryNudge'))}>
     {nudgeValue===null&&<option value="">{t('memoryWorksUnknown')}</option>}
     {nudgeChoices.map(choice=><option key={choice} value={String(choice)}>{choice===0?t('memoryNudgeNever'):choice===10?t('memoryNudgeDefault',String(choice)):t('memoryNudgeEvery',String(choice))}</option>)}
    </select>
   </li>
  </ul>
  <p className="set-hint">{t('memorySizeHint')}</p>
 </>;
}

// The built-in notes and every provider the Engine finds, one in use. A ready one is used with one press; one that needs
// its key opens its setup; one that cannot run on this install says so and cannot be chosen.
function Providers({company,agent,provider,canChange,toolKeysHref,reread}:{company:string,agent:string,provider:MemoryProviders,canChange:boolean,toolKeysHref?:string,reread:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState<string|null>(null);
 const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 // Its radio has the keyboard again once a choice is taken: the radios were disabled meanwhile, and a setup form closes.
 const focusNext=useFocusNext();
 const radio=(name:string)=>document.getElementById(`lm-${name||'builtin'}`);
 const choose=async(name:string,values?:Record<string,string>)=>{
  setBusy(true); setError('');
  const answer=await send('/api/agent-memory-settings',{company,agent,provider:name,...(values?{values}:{})});
  setBusy(false);
  if(!answer.ok) { setError(t(refusalWords(answer.error))); return; }
  focusNext(()=>radio(name)); setOpen(null); toast(name?t('memoryProviderUsed',name):t('memoryProviderBuiltInUsed')); reread();
 };
 const choices=[{name:'',description:t('memoryBuiltInD'),status:'ready' as MemoryProviderState},...provider.providers];
 return <>
  <div className="ag-choices" role="radiogroup" aria-labelledby="lm-h" aria-busy={busy||undefined}>
   {choices.map(choice=>{
    const active=provider.active===choice.name;
    const pick=()=>{ if(active) return; if(choice.status==='ready') void choose(choice.name); else if(choice.status==='needs_config') setOpen(choice.name); };
    return <button key={choice.name||'builtin'} type="button" role="radio" className="ag-choice" aria-checked={active} id={`lm-${choice.name||'builtin'}`}
     disabled={!canChange||busy||(!active&&(choice.status==='unavailable'||choice.status==='missing'))} onClick={pick}>
     <span className="ag-choice__t">{choice.name?choice.name:t('memoryBuiltIn')}</span>
     <span className="ag-choice__d" dir="auto">{choice.description}</span>
     <span className={`badge${active?' is-on':''}`}>{active?t('memoryProviderInUse'):t(stateWords[choice.status])}</span>
    </button>;
   })}
  </div>
  {error&&<p className="set-err" role="alert">{error}</p>}
  {open&&canChange&&<ProviderSetup key={open} company={company} agent={agent} name={open} busy={busy} toolKeysHref={toolKeysHref} onUse={values=>choose(open,values)} onCancel={()=>{ radio(open)?.focus(); setOpen(null); setError(''); }}/>}
 </>;
}

const fieldsOf=(body:unknown)=>{ const read=body as {fields?:unknown}|null; return Array.isArray(read?.fields)?read.fields as MemoryProviderField[]:null; };
function ProviderSetup({company,agent,name,busy,toolKeysHref,onUse,onCancel}:{company:string,agent:string,name:string,busy:boolean,toolKeysHref?:string,onUse:(values:Record<string,string>)=>void,onCancel:()=>void}) {
 const {t}=useI18n();
 const [read,again,asking]=usePart(`/api/agent-memory-settings?company=${company}&agent=${agent}&provider=${encodeURIComponent(name)}`,fieldsOf);
 const [values,setValues]=useState<Record<string,string>>({});
 if(read.state==='loading') return <div className="ag-setup"><p className="panel-empty">{t('memoryWorksReading')}</p></div>;
 if(read.state==='failed') return <div className="ag-setup"><PartUnread words={t('memoryLongTermUnread')} again={again} asking={asking}/></div>;
 const fields=read.value;
 const shown=(field:MemoryProviderField)=>values[field.key]??String(field.value??'');
 return <form className="ag-setup" aria-labelledby="lm-setup-h" onSubmit={event=>{ event.preventDefault(); onUse(values); }}>
  <p className="ag-setup__t" id="lm-setup-h">{t('memoryProviderSetUp',name)}</p>
  {fields.map(field=>field.kind==='secret'
   ?<p key={field.key} className="panel-row__d" id={`lm-f-${field.key}`}>{t(field.set?'memoryProviderKeySet':'memoryProviderKeyMissing',field.label)}{' '}
     {toolKeysHref&&<Link className="link-btn" href={toolKeysHref}>{t('memoryProviderKeyWhere')}</Link>}</p>
   :<div key={field.key} className="od-field"><label className="set-label" htmlFor={`lm-f-${field.key}`}>{field.label}</label>
     {field.kind==='select'
      ?<select className="set-input" id={`lm-f-${field.key}`} value={shown(field)} onChange={event=>setValues(was=>({...was,[field.key]:event.target.value}))}>{field.options.map(option=><option key={option} value={option}>{option}</option>)}</select>
      :<input className="set-input" id={`lm-f-${field.key}`} dir="ltr" inputMode={field.kind==='integer'||field.kind==='number'?'decimal':undefined} value={shown(field)} aria-describedby={field.description?`lm-f-${field.key}-d`:undefined}
        onChange={event=>setValues(was=>({...was,[field.key]:event.target.value}))}/>}
     {field.description&&<span className="set-hint" id={`lm-f-${field.key}-d`} dir="auto">{field.description}</span>}
    </div>)}
  <div className="set-actions"><button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{t('memoryProviderTestUse')}</button>
   <button type="button" className="btn btn--secondary btn--sm" onClick={onCancel}>{t('cancel')}</button></div>
 </form>;
}
