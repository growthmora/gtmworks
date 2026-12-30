'use client';
// "Only when something is new" (#4204, ADR 0079): what a Routine looks at before its Agent is woken. gtmworks makes the look
// with no model, so a Routine that finds nothing new costs nothing; one that finds something runs and is told what it is.
// Anyone who reads the Routines sees on the row what it looks at, when it last looked and the wake-ups it saved (`LookFact`);
// those who may change it choose it in "How it runs" (`LookFields`): an App, a kind of record and a filter, each read from
// the App when the choice is opened (/api/agent-routines/looks) and kept by the Engine. No script and no command is taken.
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useState } from 'react';
import { AgentsOlder, agentsOlder } from './agents-older';
import { lookSources as sources } from '@/lib/look-sources.mjs';
import type { LookFilter, LookFields as FieldsRead, LookKinds, RoutineLook } from '@/lib/engine.mjs';

type T=(key:string,...values:unknown[])=>string;
const sourceName=(id:string)=>sources.find(source=>source.id===id)?.name??id;
export type LookChoice={source:string,kind:string,filter:LookFilter|null};
// What the form holds: `on` apart, so switching it off and on again keeps what was chosen.
export type LookDraft={on:boolean,source:string,kind:string,filter:LookFilter};
const noFilter:LookFilter={field:'',compare:'is',value:''};
export const draftOf=(look:RoutineLook|null):LookDraft=>look?.state==='found'?{on:true,source:look.source,kind:look.kind,filter:look.filter??noFilter}:{on:look!==null,source:sources[0].id,kind:'',filter:noFilter};
export const choiceOf=(draft:LookDraft):LookChoice|null=>draft.on?{source:draft.source,kind:draft.kind,filter:draft.filter.field?{...draft.filter,value:draft.filter.value.trim()}:null}:null;
// Whether the draft asks for something else than the Routine holds; one whose look could not be read is only turned off.
export function lookChanged(held:RoutineLook|null,draft:LookDraft) {
 if(held===null||!draft.on) return draft.on||held!==null;
 if(held.state==='unread') return !!draft.kind;
 return JSON.stringify(choiceOf(draft))!==JSON.stringify(choiceOf(draftOf(held)));
}
export const lookWrong=(held:RoutineLook|null,draft:LookDraft):'kind'|'value'|null=>!draft.on||(held?.state==='unread'&&!draft.kind)?null:!draft.kind?'kind':draft.filter.field&&!draft.filter.value.trim()?'value':null;

export function LookFact({t,look,when}:{t:T,look:RoutineLook|null,when:(iso:string)=>string}) {
 if(!look) return null;
 if(look.state==='unread') return <span className="rt-uses rt-facts rt-look"><span>{t('routineLookFactUnread')}</span></span>;
 const {where}=look; const app=sourceName(look.source);
 return <span className="rt-uses rt-facts rt-look">
  <span><bdi>{where?t('routineLookFactWhere',app,look.name,where.field,t(`routineLookCompare.${where.compare}`),where.value):t('routineLookFact',app,look.name)}</bdi></span>
  <span>{look.lookedAt?t(look.outcome==='failed'?'routineLookedFailed':'routineLooked',when(look.lookedAt)):t('routineLookedNever')}</span>
  <span>{t('routineLookSaved',look.saved)}</span></span>;
}

// One read of the App, `no` when the Agent does not have it and `unread` when it did not answer, tried again on a press.
type Read<Found>={state:'loading'}|{state:'no'|'unread'|'older'}|({state:'found'}&Found);
// The server gives the App up to a minute (`ask`, lib/engine/routine-looks.mjs), so this waits a little longer for its answer.
const answerWithin=75_000;
function useLookRead<Found>(address:string|null,again:number):Read<Found> {
 const [read,setRead]=useState<{for:string,read:Read<Found>}|null>(null);
 const [reads]=useState(readOrder);
 const key=`${address}#${again}`;
 useEffect(()=>{
  if(!address) return;
  return reads.ask(asked=>withinLimit(asked,signal=>fetch(address,{cache:'no-store',signal}).then(async response=>{
   const body=await response.json().catch(()=>null);
   return response.ok&&body?{state:'found' as const,...body}:{state:body?.error===agentsOlder?'older' as const:body?.error==='routineLookNoApp'?'no' as const:'unread' as const};
  }),answerWithin).catch(()=>({state:'unread' as const})),found=>setRead({for:key,read:found}));
 },[address,key,reads]);
 return read?.for===key?read.read:{state:'loading'};
}

export function LookFields({t,company,agent,idPrefix,held,draft,wrong,limited,onChange}:{t:T,company:string,agent:string,idPrefix:string,held:RoutineLook|null,draft:LookDraft,wrong:'kind'|'value'|null,limited:boolean,onChange:(next:LookDraft)=>void}) {
 const [again,setAgain]=useState(0);
 const id=(part:string)=>`${idPrefix}-look-${part}`;
 const base=`/api/agent-routines/looks?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}&source=${encodeURIComponent(draft.source)}`;
 const kinds=useLookRead<{kinds:Extract<LookKinds,{state:'found'}>['kinds']}>(draft.on?base:null,again);
 const fields=useLookRead<{fields:Extract<FieldsRead,{state:'found'}>['fields']}>(draft.on&&draft.kind&&kinds.state==='found'?`${base}&kind=${encodeURIComponent(draft.kind)}`:null,again);
 const app=sourceName(draft.source); const {filter}=draft;
 const known=held?.state==='found'?held:null;
 // What the Routine holds is always offered, also while the App does not answer.
 const kindChoices=kinds.state==='found'?kinds.kinds:known?[{id:known.kind,name:known.name}]:[];
 const fieldChoices=fields.state==='found'?fields.fields:[];
 const field=fieldChoices.find(each=>each.id===filter.field);
 const compares=field?.compares??[filter.compare];
 const options=field?.type==='boolean'?[{id:'yes',name:t('routineLookYes')},{id:'no',name:t('routineLookNo')}]:field?.options??[];
 const filterTo=(next:Partial<LookFilter>)=>onChange({...draft,filter:{...filter,...next}});
 const pick=(name:string)=>{
  const next=fieldChoices.find(each=>each.id===name);
  onChange({...draft,filter:next?{field:name,compare:next.compares[0]??'is',value:''}:noFilter});
 };
 const trouble=(read:Read<unknown>)=>read.state==='older'?<p className="set-hint"><AgentsOlder company={company} onUpdated={()=>setAgain(now=>now+1)}/></p>:(read.state==='no'||read.state==='unread')&&<p className="set-hint" role="alert">{t(read.state==='no'?'routineLookNoAppHint':'routineLookUnreadHint',app)}{' '}
  {read.state==='unread'&&<button type="button" className="link-btn" onClick={()=>setAgain(again+1)}>{t('routineLookAgain')}</button>}</p>;
 return <fieldset className="rt-field rt-group" aria-describedby={id('d')}>
  <legend className="rt-field__l">{t('routineLook')}</legend>
  <label className="rt-skill"><input type="checkbox" id={id('on')} checked={draft.on} onChange={event=>onChange({...draft,on:event.target.checked})}/><span className="rt-skill__text">{t('routineLookOn')}</span></label>
  <span className="set-hint" id={id('d')}>{t('routineLookHint')}</span>
  {draft.on&&<>
   <div className="rt-field"><label className="rt-field__l" htmlFor={id('source')}>{t('routineLookAt')}</label>
    <select className="set-input" id={id('source')} value={draft.source} onChange={event=>onChange({...draft,source:event.target.value,kind:'',filter:noFilter})}>
     {sources.map(source=><option key={source.id} value={source.id}>{t('routineLookSource',source.name)}</option>)}</select></div>
   {kinds.state==='loading'&&<p className="set-hint shimmer" role="status">{t('routineLookLoading',app)}</p>}
   {trouble(kinds)}
   {kindChoices.length>0&&<div className="rt-field"><label className="rt-field__l" htmlFor={id('kind')}>{t('routineLookKind')}</label>
    <select className="set-input" id={id('kind')} value={draft.kind} aria-invalid={wrong==='kind'} aria-describedby={wrong==='kind'?id('kind-d'):undefined} onChange={event=>onChange({...draft,kind:event.target.value,filter:noFilter})}>
     <option value="">{t('routineLookKindChoose')}</option>{kindChoices.map(kind=><option key={kind.id} value={kind.id}>{`${kind.name} (${kind.id})`}</option>)}
     {draft.kind&&!kindChoices.some(kind=>kind.id===draft.kind)&&<option value={draft.kind}>{known?.name??draft.kind}</option>}</select>
    {wrong==='kind'&&<span className="set-hint" id={id('kind-d')}>{t('routineLookKindWrong')}</span>}</div>}
   {kinds.state==='found'&&draft.kind&&<>
    {trouble(fields)}
    {fields.state!=='unread'&&fields.state!=='older'&&<div className="rt-field"><label className="rt-field__l" htmlFor={id('field')}>{t('routineLookWhere')}</label>
     <select className="set-input" id={id('field')} value={filter.field} disabled={fields.state==='loading'} onChange={event=>pick(event.target.value)}>
      <option value="">{t('routineLookAny')}</option>{fieldChoices.map(each=><option key={each.id} value={each.id}>{`${each.name} (${each.id})`}</option>)}
      {filter.field&&!field&&<option value={filter.field}>{known?.where?.field??filter.field}</option>}</select></div>}
    {filter.field&&<div className="rt-when">
     <div className="rt-field"><label className="rt-field__l" htmlFor={id('compare')}>{t('routineLookHow')}</label>
      <select className="set-input" id={id('compare')} value={filter.compare} disabled={!field} onChange={event=>filterTo({compare:event.target.value as LookFilter['compare']})}>
       {compares.map(compare=><option key={compare} value={compare}>{t(`routineLookCompare.${compare}`)}</option>)}</select></div>
     <div className="rt-field"><label className="rt-field__l" htmlFor={id('value')}>{t('routineLookValue')}</label>
      {options.length?<select className="set-input" id={id('value')} value={filter.value} aria-invalid={wrong==='value'} aria-describedby={wrong==='value'?id('value-d'):undefined} onChange={event=>filterTo({value:event.target.value})}>
        <option value="">{t('routineLookValueChoose')}</option>{options.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select>
       :<input className="set-input" id={id('value')} dir="auto" maxLength={200} inputMode={field&&['integer','float','monetary'].includes(field.type)?'decimal':undefined} readOnly={!field} value={filter.value}
         aria-invalid={wrong==='value'} aria-describedby={wrong==='value'?id('value-d'):undefined} onChange={event=>filterTo({value:event.target.value})}/>}
      {wrong==='value'&&<span className="set-hint" id={id('value-d')}>{t('routineLookValueWrong')}</span>}</div>
    </div>}
   </>}
   <span className="set-hint">{t('routineLookFromNow')}</span>
   {/* The Engine counts every time its schedule comes, whatever the look found (docs/engine-probes/routine-look.md). */}
   {limited&&<span className="set-hint">{t('routineLookCounts')}</span>}
  </>}
 </fieldset>;
}
