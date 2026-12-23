'use client';
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { usePart } from './agent-details-parts';
import { savedToast, send, useSave, type Answer } from './settings-saved';
import { toast } from './toast';
import { PageIcon } from './c/[slug]/log/icons';
import { ShellIcon } from '@/components/shell-icon';

// How an Agent asks first and what it keeps away from (#3707; design-reference-layout/app/agent-tools.js "When it asks
// first" and "Safety and network", r5-fixes.js for the editable lists): the Engine's own keys of the Agent's profile, read
// for every Member who sees the Agent through the read of its listed settings (GET /api/agent-settings) and changed by an
// Administrator through the one write path for an Engine setting (POST /api/agent-settings, lib/engine-settings.mjs
// designedSafety), each saved as it changes and logged. gtmworks keeps nothing of them.
// The Engine takes a Routine's risky step as refused or run (`cron_mode`), not the prototype's wait for an OK, and a Run
// or a board card is held to run its code by the managed configuration, so that row is drawn held. "It may reach" is not
// drawn: the Engine's egress proxy does not reach the work sandbox (written on #3707 for Omar).
type Setting={key:string,value:unknown};
type Loaded={own:boolean,settings:Setting[]|null,readAt:number};
const loadedOf=(body:unknown):Loaded|null=>{
 const read=body as {agents?:{own?:unknown,settings?:unknown}[]|null,readAt?:unknown}|null;
 const agent=read?.agents?.[0]; if(!agent) return null;
 return {own:agent.own===true,settings:Array.isArray(agent.settings)?agent.settings as Setting[]:null,readAt:typeof read?.readAt==='number'?read.readAt:Date.now()};
};
const keys={mode:'approvals.mode',deny:'approvals.deny',routine:'approvals.cron_mode',breaker:'approvals.denial_breaker_threshold',
 redact:'security.redact_secrets',blockOn:'security.website_blocklist.enabled',blocked:'security.website_blocklist.domains'} as const;
type Key=keyof typeof keys;
const modes=[['manual','safetyModeManual'],['smart','safetyModeSmart'],['off','safetyModeOff']] as const;
const breakers=[2,3,5,0];
// The rules lib/engine-settings.mjs checks again on the server: a command up to 200 characters, a site as the Engine's
// blocklist matches it.
const commandOk=(value:string,list:string[])=>value.length>0&&value.length<=200&&!/[\u0000-\u001f]/.test(value)&&!list.includes(value);
const siteOk=(value:string,list:string[])=>/^(?=.*\.)(\*\.)?([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)*[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(value)&&value.length<=253&&!list.includes(value);
const refusalWords=(error:string)=>error==='settingNotAllowed'?'safetyAdminOnly':error==='settingAgentShared'?'safetyShared':'safetyFailed';

export function AgentSafety({company,agent,name,owner}:{company:string,agent:string,name:string,owner:boolean}) {
 const {t}=useI18n();
 const [read]=usePart(`/api/agent-settings?company=${company}&agent=${agent}`,loadedOf);
 if(read.state==='loading') return <section className="dp-sec" aria-busy="true"><p className="panel-empty">{t('safetyReading')}</p></section>;
 const loaded=read.state==='found'?read.value:null;
 if(!loaded?.settings) return <section className="dp-sec"><div className="panel-card"><p className="panel-empty">{t('safetyUnread')}</p></div></section>;
 return <Safety company={company} agent={agent} name={name} settings={loaded.settings} readAt={loaded.readAt} owner={owner} own={loaded.own}/>;
}

function Safety({company,agent,name,settings,readAt,owner,own}:{company:string,agent:string,name:string,settings:Setting[],readAt:number,owner:boolean,own:boolean}) {
 const {t}=useI18n();
 const server=(key:Key)=>settings.find(setting=>setting.key===keys[key])?.value;
 const text=(key:Key)=>{ const value=server(key); return typeof value==='string'?value:null; };
 const list=(key:Key)=>{ const value=server(key); return Array.isArray(value)?value.filter((item):item is string=>typeof item==='string'):[]; };
 const held=(key:Key)=>`safety:${company}:${agent}:${key}`;
 const mode=useSave<string|null>(held('mode'),text('mode'),readAt);
 const deny=useSave<string[]>(held('deny'),list('deny'),readAt);
 const routine=useSave<string|null>(held('routine'),text('routine'),readAt);
 const breaker=useSave<number|null>(held('breaker'),typeof server('breaker')==='number'?server('breaker') as number:null,readAt);
 const redact=useSave<boolean|null>(held('redact'),typeof server('redact')==='boolean'?server('redact') as boolean:null,readAt);
 const blocked=useSave<string[]>(held('blocked'),list('blocked'),readAt);
 const [confirmOff,setConfirmOff]=useState(false);
 const canChange=owner&&own;
 const write=async<T,>(saved:ReturnType<typeof useSave<T>>,value:T,body:object,label:string,now?:(answer:Answer)=>T)=>{
  if(!canChange) return;
  const answer=await saved.save(value,()=>send('/api/agent-settings',{company,agent,...body}),now);
  if(answer.newest&&answer.ok) savedToast(t,answer,t('safetySaved',name,label));
  if(answer.newest&&!answer.ok) toast(t(refusalWords(answer.error)),{icon:'shield'});
 };
 const one=<T,>(saved:ReturnType<typeof useSave<T>>,key:Key,value:T,label:string)=>write(saved,value,{setting:keys[key],value},label);
 // A list is saved with the one this page changed (#4246), so the server puts the change onto the list as it is now, and the
 // page shows what the Agent then holds, another Administrator's lines included.
 const lines=(saved:ReturnType<typeof useSave<string[]>>,key:Key,next:string[],label:string,more:object={})=>write(saved,next,{settings:{[keys[key]]:next,...more},was:{[keys[key]]:saved.value}},label,
  answer=>{ const now=(answer.data?.values as Record<string,unknown>|undefined)?.[keys[key]]; return Array.isArray(now)?now.filter((item):item is string=>typeof item==='string'):next; });
 // The sites it never opens are on while the list holds one: the list and the switch are one save.
 const sites=(next:string[])=>lines(blocked,'blocked',next,t('safetyBlocked'),{[keys.blockOn]:next.length>0});
 const chooseMode=(value:string)=>{ if(value===mode.value) return; if(value==='off') { setConfirmOff(true); return; } setConfirmOff(false); void one(mode,'mode',value,t('safetyMode')); };
 const breakerValue=breaker.value;
 const breakerChoices=breakerValue!==null&&!breakers.includes(breakerValue)?[...breakers,breakerValue]:breakers;
 return <>
  <section className="dp-sec ag-safety" aria-labelledby="sa-h">
   <h3 className="dp-label" id="sa-h"><span>{t('safetyAsksFirst')}</span></h3>
   <p className="ag-note">{t('safetyAsksFirstSub')}</p>
   <div className="ag-choices" role="radiogroup" aria-label={t('safetyMode')} aria-busy={mode.saving||undefined}>
    {modes.map(([value,words])=><button key={value} type="button" role="radio" id={`sa-mode-${value}`} className={`ag-choice${value==='off'?' is-risk':''}`}
     aria-checked={mode.value===value} disabled={!canChange} onClick={()=>chooseMode(value)}>
     <span className="ag-choice__t">{t(words)}</span><span className="ag-choice__d">{t(`${words}D`)}</span></button>)}
   </div>
   {confirmOff&&<div className="panel-card danger-confirm" role="alertdialog" aria-labelledby="sa-off-q">
    <p id="sa-off-q">{t('safetyModeOffConfirm',name)}</p>
    <div className="od-row"><button type="button" className="btn btn-danger" onClick={()=>{ setConfirmOff(false); void one(mode,'mode','off',t('safetyMode')); }}>{t('safetyModeOffGo')}</button>
     <button type="button" className="btn" onClick={()=>setConfirmOff(false)}>{t('cancel')}</button></div>
   </div>}
   <Chips id="sa-deny" label={t('safetyNeverRun')} none={t('safetyNeverRunNone')} items={deny.value} saving={deny.saving} canChange={canChange}
    field={t('safetyNeverRunAdd')} placeholder={t('safetyNeverRunPlaceholder')} bad={t('safetyNeverRunBad')} ok={commandOk}
    onChange={next=>lines(deny,'deny',next,t('safetyNeverRun'))}/>
   <ul className="panel-card">
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="sa-routine">{t('safetyRoutine')}</label></span>
     <select className="set-input" id="sa-routine" value={routine.value??''} disabled={!canChange||routine.value===null} aria-busy={routine.saving||undefined}
      onChange={event=>one(routine,'routine',event.target.value,t('safetyRoutine'))}>
      {routine.value===null&&<option value="">{t('safetyReading')}</option>}
      <option value="deny">{t('safetyRoutineDeny')}</option><option value="approve">{t('safetyRoutineApprove')}</option>
     </select>
    </li>
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="sa-breaker">{t('safetyBreaker')}</label></span>
     <select className="set-input" id="sa-breaker" value={breakerValue===null?'':String(breakerValue)} disabled={!canChange||breakerValue===null} aria-busy={breaker.saving||undefined}
      onChange={event=>one(breaker,'breaker',Number(event.target.value),t('safetyBreaker'))}>
      {breakerValue===null&&<option value="">{t('safetyReading')}</option>}
      {breakerChoices.map(choice=><option key={choice} value={String(choice)}>{choice===0?t('safetyBreakerNever'):choice===3?t('safetyBreakerDefault',String(choice)):String(choice)}</option>)}
     </select>
    </li>
    <li className="panel-row"><span className="panel-row__icon"><PageIcon name="lock"/></span><span className="panel-row__text"><span className="panel-row__d" id="sa-unattended">{t('safetyHeldUnattended')}</span></span></li>
   </ul>
   {!owner&&<p className="ag-note" id="sa-owner">{t('safetyAdminOnly')}</p>}
   {owner&&!own&&<p className="ag-note">{t('safetyShared')}</p>}
  </section>
  <section className="dp-sec" aria-labelledby="sn-h">
   <h3 className="dp-label" id="sn-h"><span>{t('safetyNetwork')}</span></h3>
   <ul className="panel-card">
    <li className="panel-row">
     <span className="panel-row__text"><span className="panel-row__t" id="sn-redact-t">{t('safetyRedact')}</span><span className="panel-row__d" id="sn-redact-d">{t('safetyRedactD')}</span></span>
     <button type="button" className="switch" role="switch" id="sn-redact" aria-checked={redact.value===true} aria-labelledby="sn-redact-t" aria-describedby="sn-redact-d"
      aria-busy={redact.saving||undefined} disabled={!canChange||redact.value===null} onClick={()=>one(redact,'redact',redact.value!==true,t('safetyRedact'))}/>
    </li>
   </ul>
   <Chips id="sn-blocked" label={t('safetyBlocked')} none={t('safetyBlockedNone')} items={blocked.value} saving={blocked.saving} canChange={canChange}
    field={t('safetyBlockedAdd')} placeholder={t('safetyBlockedPlaceholder')} bad={t('safetyBlockedBad')} ok={siteOk} onChange={sites}/>
   <p className="ag-note">{t('safetyConnections')}</p>
  </section>
 </>;
}

// A list the Engine keeps whole: each item a chip, removed with its own button, and one added from the field under it.
function Chips({id,label,none,items,saving,canChange,field,placeholder,bad,ok,onChange}:{id:string,label:string,none:string,items:string[],saving:boolean,canChange:boolean,
 field:string,placeholder:string,bad:string,ok:(value:string,list:string[])=>boolean,onChange:(next:string[])=>void}) {
 const {t}=useI18n();
 const [draft,setDraft]=useState(''); const [wrong,setWrong]=useState(false);
 const add=(event:FormEvent)=>{
  event.preventDefault();
  const value=draft.trim();
  if(!ok(value,items)) { setWrong(true); return; }
  setWrong(false); setDraft(''); onChange([...items,value]);
 };
 return <div className="ag-list" role="group" aria-labelledby={`${id}-t`} aria-busy={saving||undefined}>
  <span className="ag-list__t" id={`${id}-t`}>{label}</span>
  {items.length?<ul className="ag-chips">{items.map(item=><li key={item} className="chip"><bdi dir="ltr">{item}</bdi>
   {canChange&&<button type="button" className="ag-chip-x" aria-label={t('safetyRemove',item)} onClick={()=>onChange(items.filter(each=>each!==item))}><ShellIcon name="x"/></button>}</li>)}</ul>
   :<p className="panel-empty">{none}</p>}
  {canChange&&<form className="ag-list__add" onSubmit={add} noValidate>
   <label className="sr-only" htmlFor={`${id}-new`}>{field}</label>
   <input className="set-input" id={`${id}-new`} dir="ltr" value={draft} placeholder={placeholder} aria-invalid={wrong||undefined} aria-describedby={wrong?`${id}-bad`:undefined}
    onChange={event=>{ setDraft(event.target.value); setWrong(false); }}/>
   <button type="submit" className="btn">{t('safetyAdd')}</button>
  </form>}
  {wrong&&<p className="set-err" id={`${id}-bad`} role="alert">{bad}</p>}
 </div>;
}
