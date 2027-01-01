'use client';
// What a Routine starts after, chosen in its settings (#5426, ADR 0099). An Administrator picks from every Agent's Routines in the one
// list that handed it its own Agent's (`context_from`, #3707): with "Start when they finish" off it is handed what this Agent's
// Routines found, as before; on, it starts once all of those chosen finished, whoever's they are. The Engine keeps and checks
// the choice (/api/agent-routines `after`); the Members who would newly read an Agent's words are named and agreed to first.
import { AgentFace } from '@/components/agent-face';
import type { AfterChoices } from '@/lib/routine-after.mjs';
import type { NewReader } from '@/lib/agent-seers.mjs';
import type { RoutineSchedule } from '@/lib/engine.mjs';
import { dailyClock, inZone } from '@/lib/routine-schedule.mjs';
import { useReaderZone } from '@/app/routine-runs';
import { whileSaving } from './while-saving';
import { TryAgain } from './try-again';

type T=(key:string,...values:unknown[])=>string;
export type AfterDraft={on:boolean,chosen:string[]};
// One Routine among every Agent's: two Agents' may hold the same id. An Agent that is no more has none of its own.
const keyOf=(agent:string|null,id:string)=>`${agent??''}/${id}`;
export const sourcesOf=(draft:AfterDraft)=>draft.chosen.map(key=>{ const [agent,routine]=key.split('/'); return {agent:agent||null,routine}; });
/** This Agent's own Routines among those chosen. */
export const ownOf=(draft:AfterDraft,agent:string)=>sourcesOf(draft).filter(one=>one.agent===agent).map(one=>one.routine);
/** What the Routine holds: the Routines it starts after, and those of its own Agent it is handed (`after`). Null when that is not known. */
export const heldAfter=(starts:AfterChoices|null|undefined,agent:string,after:string[]):AfterDraft|null=>!starts?.held?null
 :{on:starts.held.length>0,chosen:[...new Set([...starts.held.map(one=>keyOf(one.agent,one.id)),...after.map(id=>keyOf(agent,id))])]};
export const sameAfter=(one:AfterDraft,other:AfterDraft)=>one.on===other.on&&one.chosen.length===other.chosen.length&&one.chosen.every(key=>other.chosen.includes(key));

export function AfterFields({t,idPrefix,agent,schedule,zone,starts,base,draft,wrong,onChange,retry}:{retry:()=>void,t:T,idPrefix:string,agent:string,schedule:RoutineSchedule,zone:string|null,starts:AfterChoices,base:AfterDraft,draft:AfterDraft,wrong:boolean,onChange:(next:AfterDraft)=>void}) {
 const id=(part:string)=>`${idPrefix}-after-${part}`;
 const held=starts.held??[];
 type Choice={key:string,name:string,gone:boolean};
 const groups:{agent:string|null,name:string,unread:boolean,routines:Choice[]}[]=[...starts.agents].sort((a,b)=>Number(b.agent===agent)-Number(a.agent===agent))
  .map(one=>({agent:one.agent,name:one.name,unread:one.routines===null,routines:(one.routines??[]).map(each=>({key:keyOf(one.agent,each.id),name:each.name,gone:false}))}));
 // What it holds stays listed whatever became of it, so it can be unticked.
 for(const key of base.chosen) {
  if(groups.some(group=>group.routines.some(one=>one.key===key))) continue;
  const kept=held.find(one=>keyOf(one.agent,one.id)===key); const of=kept?kept.agent:agent;
  let group=groups.find(one=>of===null?one.agent===null&&one.name===kept?.agentName:one.agent===of);
  if(!group) groups.push(group={agent:of,name:kept?.agentName??'',unread:false,routines:[]});
  group.routines.push({key,name:kept?.name||t('routineAnother'),gone:kept?kept.gone:!group.unread});
 }
 const shown=groups.filter(group=>group.routines.length||group.unread);
 const pick=(key:string,on:boolean)=>onChange({on:draft.on||on&&!key.startsWith(`${agent}/`),chosen:on?[...draft.chosen,key]:draft.chosen.filter(one=>one!==key)});
 // Off, it is handed its own Agent's alone: another Agent's result comes only with a start.
 const turn=()=>onChange({on:!draft.on,chosen:draft.on?draft.chosen.filter(key=>key.startsWith(`${agent}/`)):draft.chosen});
 const reader=useReaderZone(); const daily=dailyClock(t,schedule); const clock=daily&&inZone(t,daily,zone,reader);
 return <fieldset className="rt-field rt-group rt-after">
  <legend className="rt-field__l">{t('routineAfter')}</legend>
  {shown.map((group,at)=><div key={group.agent??`gone ${group.name}`} role="group" aria-labelledby={id(`g${at}`)}>
   <span className="rt-after__agent" id={id(`g${at}`)}>{group.agent&&<AgentFace agent={group.agent} size={16}/>}<bdi>{group.name}</bdi></span>
   {group.routines.map(one=><label key={one.key} className="rt-skill"><input type="checkbox" checked={draft.chosen.includes(one.key)} onChange={event=>pick(one.key,event.target.checked)}/>
    <span className="rt-skill__text"><bdi>{one.name}</bdi>{one.gone&&<span className="rt-skill__d">{t('routineAfterGone')}</span>}</span></label>)}
   {group.unread&&<span className="set-hint"><span>{t('routineUnread')}</span> <TryAgain again={retry}/></span>}
  </div>)}
  {shown.some(group=>group.routines.length)?<>
   <div className="rt-after__on"><span id={id('on-l')}>{t('routineAfterOn')}</span>
    <button type="button" className="switch" role="switch" id={id('on')} aria-checked={draft.on} aria-labelledby={id('on-l')} aria-describedby={draft.on?id('on-d'):undefined} onClick={turn}/></div>
   {draft.on&&<span className="set-hint" id={id('on-d')}>{clock?t('routineAfterWhenLatest',clock):t('routineAfterWhen')}</span>}
   {wrong&&<span className="set-err" role="alert">{t('routineAfterChoose')}</span>}
  </>:!shown.length&&<span className="set-hint">{t('routineAfterNoOther')}</span>}
 </fieldset>;
}

export function AgreeToReaders({t,idPrefix,agentName,readers,pending,onAgree,onCancel}:{t:T,idPrefix:string,agentName:string,readers:NewReader[],pending:boolean,onAgree:()=>void,onCancel:()=>void}) {
 const id=`${idPrefix}-agree`;
 return <div className="rt-agree" role="alertdialog" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}>
  <p id={`${id}-t`}>{t('routineAfterAsk',agentName)}</p>
  <ul id={`${id}-d`}>{readers.map((one,at)=><li key={at}><bdi>{one.name}</bdi>: <bdi>{one.agents.join(', ')}</bdi></li>)}</ul>
  <div className="panel-form__row panel-form__row--end">
   <button type="button" className="btn btn--secondary btn--sm" autoFocus {...whileSaving(pending)} onClick={()=>{ if(!pending) onCancel(); }}>{t('routineCancel')}</button>
   <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) onAgree(); }}>{t('routineAfterAgree')}</button></div>
 </div>;
}
