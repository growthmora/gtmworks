'use client';
// A Routine made from one of the Engine's blueprints (#3707, the Routines slice): ready-made Routines, each a few slots that
// fill its text and its schedule (cron/blueprint_catalog.py). The blueprints are read from the chosen Agent's own profile
// when the form opens (/api/agent-routines/blueprints) and kept nowhere; their titles and slots are the Engine's own words.
// The time chosen is the person's wall time (the Routine is given their clock's zone), and its result goes to the Agent's
// team chat when asked, as an add's does; the Engine's other delivery choices are the row's to change afterwards. The
// Engine's suggested automations have no form: "Ask for suggestions" opens the Agent's chat with /suggestions in its box.
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState, useTransition } from 'react';
import { useParams } from 'next/navigation';
import Link from '@/lib/link';
import { sayHref } from '@/lib/said-command.mjs';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import type { Routine, RoutineBlueprint, RoutineBlueprintField } from '@/lib/engine.mjs';
import { browserZone } from '@/lib/time-zone.mjs';
import { toast } from './toast';
import { warnUnlogged } from './settings-routines';
import { useSettingsRedraw } from './settings-redraw';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

type T=(key:string,...values:unknown[])=>string;
type Read={state:'loading'}|{state:'unread'}|{state:'found',blueprints:RoutineBlueprint[]};
// The Engine's three weekday presets, in words (cron/blueprint_catalog.py WEEKDAY_PRESETS); any other option keeps its own.
const presetKey:Record<string,string>={everyday:'routineBlueprintEveryday',weekdays:'routineBlueprintWeekdays',weekends:'routineBlueprintWeekends'};

export function BlueprintPicker({t,company,agents,agent,onClose,onAdded}:{t:T,company:string,agents:AgentRoutines[],agent:string,onClose:()=>void,onAdded:(routine:Routine|null)=>void}) {
 const redraw=useSettingsRedraw(); const {slug}=useParams<{slug:string}>();
 const [pending,startTransition]=useTransition();
 const [who,setWho]=useState(agent);
 const [read,setRead]=useState<Read>({state:'loading'});
 const [reads]=useState(readOrder); const [tries,setTries]=useState(0);
 const [key,setKey]=useState('');
 const [values,setValues]=useState<Record<string,string>>({});
 const [toChat,setToChat]=useState(true);
 const [failed,setFailed]=useState<{key:string,reason?:string}|null>(null);
 useEffect(()=>{
  return reads.ask(asked=>withinLimit(asked,signal=>fetch(`/api/agent-routines/blueprints?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(who)}`,{cache:'no-store',signal})
   .then(async response=>{ const body=await response.json().catch(()=>null); return response.ok&&Array.isArray(body?.blueprints)?{state:'found' as const,blueprints:body.blueprints as RoutineBlueprint[]}:{state:'unread' as const}; }))
   .catch(()=>({state:'unread' as const})),setRead);
 },[company,who,reads,tries]);
 useEffect(()=>{ document.getElementById('rt-bp-pick')?.focus(); },[read.state]);
 const chosen=read.state==='found'?read.blueprints.find(each=>each.key===key)??null:null;
 // The delivery slot is the team chat's switch here; every other slot is the person's.
 const slots=chosen?.fields.filter(field=>field.name!=='deliver')??[];
 const delivers=!!chosen?.fields.some(field=>field.name==='deliver');
 const choose=(next:string)=>{
  setKey(next); setFailed(null);
  const found=read.state==='found'?read.blueprints.find(each=>each.key===next):null;
  setValues(Object.fromEntries((found?.fields??[]).filter(field=>field.name!=='deliver').map(field=>[field.name,field.default])));
 };
 const chatName=agents.find(each=>each.agent===who)?.name??'';
 const submit=(event:React.FormEvent)=>{
  event.preventDefault();
  if(pending||!chosen) return;
  startTransition(async()=>{
   setFailed(null);
   const response=await fetch('/api/agent-routines',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({company,agent:who,action:'blueprint',blueprint:chosen.key,values,timezone:browserZone(),toTeamChat:delivers&&toChat})}).catch(()=>null);
   const body=await response?.json().catch(()=>null) as {error?:string,reason?:string,routine?:Routine|null,logged?:boolean,zoneUnset?:boolean}|null;
   if(!response?.ok) {
    // A slot the Engine refused says which, in its own words; a failed add still refreshes the list, so a Routine the
    // Engine did make shows rather than inviting a second one.
    setFailed(body?.error==='routineRefused'&&body.reason?{key:'routineBlueprintRefused',reason:body.reason}:{key:body?.error==='routineZoneUnknown'?'routineZoneUnknown':'routineFailed'});
    redraw.inPlace(); return;
   }
   toast(t(body?.zoneUnset?'routineBlueprintAddedNoZone':'routineBlueprintAdded',chosen.title));
   warnUnlogged(t,body?.logged===false);
   onClose(); onAdded(body?.routine??null); redraw.inPlace();
  });
 };
 const slot=(field:RoutineBlueprintField)=>{
  const id=`rt-bp-${field.name}`; const value=values[field.name]??'';
  const set=(next:string)=>setValues(current=>({...current,[field.name]:next}));
  const help=field.help?<span className="set-hint" id={`${id}-d`}><bdi>{field.help}</bdi></span>:null;
  const described=field.help?`${id}-d`:undefined;
  if(field.type==='time') return <div className="rt-field" key={field.name}><label className="rt-field__l" htmlFor={id}><bdi>{field.label}</bdi></label>
   <input className="set-input" type="time" id={id} required={!field.optional} value={value} aria-describedby={described} onChange={event=>set(event.target.value)}/>{help}</div>;
  if(field.type==='enum'||field.type==='weekdays') return <div className="rt-field" key={field.name}><label className="rt-field__l" htmlFor={id}><bdi>{field.label}</bdi></label>
   <select className="set-input" id={id} value={value} aria-describedby={described} onChange={event=>set(event.target.value)}>
    {field.optional&&<option value="">{t('routineBlueprintNone')}</option>}
    {[...new Set([...field.options,...(value&&!field.options.includes(value)?[value]:[])])].map(option=><option key={option} value={option}>{presetKey[option]?t(presetKey[option]):option}</option>)}</select>{help}</div>;
  return <div className="rt-field" key={field.name}><label className="rt-field__l" htmlFor={id}><bdi>{field.label}</bdi></label>
   <input className="set-input" id={id} dir="auto" maxLength={2000} required={!field.optional} value={value} aria-describedby={described} onChange={event=>set(event.target.value)}/>{help}</div>;
 };
 return <div className="panel-card rt-new rt-blueprints"><form className="panel-form rt-form" onSubmit={submit} aria-labelledby="rt-bp-h">
  <h5 className="rt-options__h" id="rt-bp-h">{t('routineBlueprintTitle')}</h5>
  {agents.length>1&&<div className="rt-field"><label className="rt-field__l" htmlFor="rt-bp-agent">{t('routineAgent')}</label>
   <select className="set-input" id="rt-bp-agent" value={who} onChange={event=>{ setWho(event.target.value); setRead({state:'loading'}); setKey(''); setFailed(null); }}>{agents.map(each=><option key={each.agent} value={each.agent}>{each.name}</option>)}</select></div>}
  {read.state==='loading'&&<p className="set-hint shimmer" role="status">{t('routineBlueprintLoading')}</p>}
  {read.state==='unread'&&<p className="set-hint" role="status"><span>{t('routineBlueprintUnread')}</span> <TryAgain again={()=>setTries(count=>count+1)}/></p>}
  {read.state==='found'&&(read.blueprints.length?<div className="rt-field"><label className="rt-field__l" htmlFor="rt-bp-pick">{t('routineBlueprintPick')}</label>
   <select className="set-input" id="rt-bp-pick" value={key} aria-describedby={chosen?'rt-bp-about':undefined} onChange={event=>choose(event.target.value)}>
    <option value="">{t('routineBlueprintChoose')}</option>
    {read.blueprints.map(each=><option key={each.key} value={each.key}>{each.title}</option>)}</select>
   {chosen?.description&&<span className="set-hint" id="rt-bp-about"><bdi>{chosen.description}</bdi></span>}</div>
   :<p className="set-hint" role="status">{t('routineBlueprintNoneOffered')}</p>)}
  {slots.map(slot)}
  {chosen&&delivers&&<div className="rt-field"><label className="rt-skill"><input type="checkbox" checked={toChat} onChange={event=>setToChat(event.target.checked)}/>
   <span className="rt-skill__text"><bdi>{t('routineAddToTeamChat',chatName)}</bdi></span></label></div>}
  {failed&&<span className="set-err" role="alert">{failed.reason?<>{t(failed.key)} <bdi>{failed.reason}</bdi></>:t(failed.key)}</span>}
  {slug&&<p className="rt-suggest"><Link className="link-btn" href={sayHref(`/c/${slug}/chat/${who}`,'suggestions')}>{t('routineSuggestions')}</Link></p>}
  <div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) onClose(); }}>{t('routineCancel')}</button>
   <button type="submit" className="btn btn--primary btn--sm" {...whileSaving(pending)} disabled={!chosen||undefined}>{t('routineBlueprintAdd')}</button></div>
 </form></div>;
}
