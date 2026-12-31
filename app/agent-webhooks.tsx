'use client';
import { focusBack, useFocusNext, whileSaving } from './while-saving';
import { readOrder } from '@/lib/read-order';
import { sendAct, withinLimit } from '@/lib/within-limit';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';
import { writeClipboard } from '@/lib/clipboard';
import { saveKey } from '@/lib/save-key';
import { ShellIcon } from '@/components/shell-icon';
import { named } from '@/lib/bidi';
import { filterWords } from '@/lib/webhook-words.mjs';

// Incoming webhooks that wake one Agent (#3707 closing slice; design-reference-layout/app/agent-tools.js "Webhooks that
// wake it"): the Engine's own webhook routes on the Agent's profile (app/api/agent-webhooks, lib/engine/webhooks.mjs).
// Any Member who sees the Agent reads them; an Administrator adds a route, toggles or deletes one. The Engine shows a new
// route's secret once; gtmworks keeps none of it. The address is gtmworks's own public door (#4203, ADR 0078), and the
// person who makes one reads how to sign beside the secret.
type Hook={name:string,description:string,events:string[],deliver:string,prompt:string,url:string,enabled:boolean,secretSet:boolean,power?:'full'|'read',routine?:{name:string|null,own:boolean,toTeamChat:boolean}|null,filters?:unknown,skills?:string[]};
type Read={state:'reading'|'found'|'failed'|'older',items:Hook[]};
// An act asks the Engine up to three times, 15 seconds each, and whether its plugin knows the route (lib/engine/webhooks.mjs).
const actWithin=75_000;
const nameOk=/^[a-z0-9][a-z0-9_-]{0,63}$/;
async function fetchHooks(company:string,agent:string,asked:AbortSignal):Promise<Read>{
 try {
  return await withinLimit(asked,async signal=>{
   const response=await fetch(`/api/agent-webhooks?${new URLSearchParams({company,agent})}`,{cache:'no-store',signal});
   const body=await response.json().catch(()=>({})) as {items?:Hook[],error?:string};
   return response.ok&&Array.isArray(body.items)?{state:'found',items:body.items}:{state:body.error===agentsOlder?'older':'failed',items:[]};
  });
 } catch { return {state:'failed',items:[]}; }
}


// What its Runs may do, where its events go and which of them count (#5330), each on its own line. A person changes them by
// asking the main Agent.
function HookFacts({hook}:{hook:Hook}) {
 const {t}=useI18n(); const {routine}=hook; const filters=filterWords(t,hook.filters);
 return <>
  <span className="panel-row__d" data-fact="power">{t(hook.power==='full'?'webhooksPowerFull':'webhooksPowerRead')}</span>
  {routine&&!(routine.own&&!routine.toTeamChat)&&<span className="panel-row__d" data-fact="routine">{routine.name===null?t('webhooksRoutineGone'):routine.own?t('webhooksToTeamChat'):named(t,'webhooksRoutine',routine.name)}</span>}
  {!!filters.length&&<span className="panel-row__d" data-fact="filters">{t('webhooksOnlyWhen',filters.join('; '))}</span>}
  {!!hook.skills?.length&&<span className="panel-row__d" data-fact="skills">{named(t,'webhooksSkills',hook.skills.join(', '))}</span>}
 </>;
}

export function AgentWebhooks({company,agent,owner}:{company:string;agent:string;owner:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading',items:[]});
 const [error,setError]=useState('');
 const [open,setOpen]=useState(false);
 // The form, its Cancel and the new webhook's Done each leave: the keyboard goes to what is drawn in their place.
 const focusNext=useFocusNext(); const addButton=()=>document.getElementById('ag-wh-add');
 const [form,setForm]=useState({name:'',events:'',prompt:''});
 const [made,setMade]=useState<{item:Hook,secret:string|null}|null>(null);
 const [confirm,setConfirm]=useState<string|null>(null);
 const [copied,setCopied]=useState(''); const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const [reads]=useState(readOrder);
 // Leaving the part cancels its read, one asked again by a press or a change too (#5054).
 const left=useRef<AbortSignal>(undefined);
 const load=async()=>{ const taken=await reads.take(signal=>fetchHooks(company,agent,signal),left.current); if(taken?.answer) setRead(taken.answer); };
 useEffect(()=>{
  const leaving=new AbortController(); left.current=leaving.signal;
  const leave=reads.ask(signal=>fetchHooks(company,agent,signal),setRead);
  return ()=>{ leave(); leaving.abort(); };
 },[company,agent,reads]);
 // One act at a time (#4222): a second press on Make the webhook would make another in its place, its secret with it.
 const acting=useRef(false); const [busy,setBusy]=useState(false);
 const act=async(body:Record<string,unknown>)=>{
  if(acting.current) return null;
  acting.current=true; setBusy(true); setError('');
  try { return await ask(body); } finally { acting.current=false; setBusy(false); }
 };
 const ask=async(body:Record<string,unknown>)=>{
  const came=await sendAct<{error:string,item:Hook,secret:string}>('/api/agent-webhooks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,...body})},actWithin).catch(()=>null);
  // No answer came: it may be done, so the list is read again and says.
  if(!came) { setError('webhooksLost'); await load(); return null; }
  if(!came.ok) {
   setError(came.body.error??'webhooksFailed');
   // Somebody else deleted it (#5090): the list read again no longer shows it.
   if(came.body.error==='webhooksGone') await load();
   return null;
  }
  return came.body;
 };
 const create=async()=>{
  const key=form.name.trim().toLowerCase();
  if(!nameOk.test(key)) { setError('webhooksNameBad'); return; }
  if(!form.prompt.trim()) { setError('webhooksPromptBad'); return; }
  const events=form.events.split(',').map(word=>word.trim()).filter(Boolean);
  const answer=await act({action:'create',name:key,events,prompt:form.prompt.trim()});
  if(!answer?.item) return;
  focusNext(()=>document.getElementById('ag-wh-made'));
  setMade({item:answer.item,secret:typeof answer.secret==='string'?answer.secret:null}); setOpen(false); setForm({name:'',events:'',prompt:''}); setError(''); await load();
 };
 const toggle=async(hook:Hook)=>{ if(await act({action:'toggle',name:hook.name,enabled:!hook.enabled})) await load(); };
 // The deleted row takes its buttons with it: the part has the keyboard, so the next Tab goes on from it.
 const remove=async(hook:Hook)=>{ if(await act({action:'remove',name:hook.name})) { focusBack(document.getElementById('ag-webhooks'),document.getElementById(`ag-wh-${hook.name}`)); setConfirm(null); await load(); } };
 const copy=async(value:string)=>{ if(!await writeClipboard(value)) return; setCopied(value); clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(''),2000); };
 const copyButton=(value:string)=><button type="button" className="btn btn--secondary btn--sm" onClick={()=>void copy(value)}><ShellIcon name="copy"/><span aria-live="polite">{copied===value?t('webhooksCopied'):t('webhooksCopy')}</span></button>;
 return <section className="dp-sec" aria-labelledby="ag-wh-h" id="ag-webhooks" tabIndex={-1}>
  <h3 className="dp-label" id="ag-wh-h"><span>{t('webhooksTitle')}</span></h3>
  <p className="ag-note">{t('webhooksTools')}</p>
  {read.state==='reading'?<div className="panel-card"><p className="panel-empty" role="status">{t('webhooksReading')}</p></div>
   :read.state==='older'?<div className="panel-card"><p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>void load()}/></p></div>
   :read.state==='failed'?<div className="panel-card"><p className="panel-empty" role="alert">{t('webhooksUnread')}<button type="button" className="link-btn" onClick={()=>void load()}>{t('engineRetry')}</button></p></div>
   :<div className="panel-card">
    {read.items.length?<ul className="ag-lines" aria-label={t('webhooksTitle')}>{read.items.map(hook=><li key={hook.name} className="panel-row" id={`ag-wh-${hook.name}`}>
     <span className="panel-row__text"><span className="panel-row__t"><bdi>{hook.name}</bdi>{!hook.enabled&&<> <span className="badge">{t('webhooksOffRow')}</span></>}</span>
      <span className="panel-row__d"><code dir="ltr">{hook.url}</code></span>
      <span className="panel-row__d" data-fact="prompt"><bdi>{hook.events.join(', ')||t('webhooksAny')}</bdi>{hook.prompt&&<> · <bdi>{hook.prompt}</bdi></>}</span>
      <HookFacts hook={hook}/></span>
     <span className="od-row ag-wrap">{copyButton(hook.url)}
      {owner&&<button type="button" className="btn btn--secondary btn--sm" {...whileSaving(busy)} onClick={()=>void toggle(hook)}>{hook.enabled?t('webhooksDisableRow'):t('webhooksEnableRow')}</button>}
      {owner&&<button type="button" className="btn btn--secondary btn--sm" id={`ag-wh-${hook.name}-delete`} onClick={()=>setConfirm(confirm===hook.name?null:hook.name)} aria-expanded={confirm===hook.name}>{t('webhooksDelete')}</button>}</span>
     {confirm===hook.name&&<div className="danger-confirm" role="group" aria-label={t('webhooksDeleteAsk',hook.name)}>
      <p>{t('webhooksDeleteAsk',hook.name)}</p><div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ document.getElementById(`ag-wh-${hook.name}-delete`)?.focus(); setConfirm(null); }}>{t('webhooksCancel')}</button>
       <button type="button" className="btn btn--primary btn--sm" {...whileSaving(busy)} onClick={()=>void remove(hook)}>{t('webhooksDeleteGo')}</button></div></div>}
    </li>)}</ul>:<p className="panel-empty">{t('webhooksNone')}</p>}
    {made&&<div className="ag-setup" role="status" id="ag-wh-made" tabIndex={-1}><p className="semi">{t('webhooksCreated')}</p><p className="t-12">{t('webhooksUrl')}: <code dir="ltr">{made.item.url}</code></p>
     {made.secret&&<p className="t-12">{t('webhooksSecret')}: <code dir="ltr">{made.secret}</code></p>}<p className="muted t-12">{t('webhooksSecretOnce')}</p>
     <p className="muted t-12">{t('webhooksSignKnown')}</p><p className="muted t-12">{t('webhooksSign')}</p>
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ focusNext(addButton); setMade(null); }}>{t('webhooksDone')}</button></div>}
    {owner&&(open?<div className="ag-setup" id="ag-wh-form">
     <label className="set-field"><span className="set-label">{t('webhooksName')}</span><input className="set-input" autoFocus value={form.name} placeholder={t('webhooksNamePlaceholder')} onChange={event=>setForm({...form,name:event.target.value})}/></label>
     <label className="set-field"><span className="set-label">{t('webhooksEvents')}</span><input className="set-input" value={form.events} placeholder={t('webhooksEventsPlaceholder')} onChange={event=>setForm({...form,events:event.target.value})}/></label>
     <label className="set-field"><span className="set-label">{t('webhooksPrompt')}</span><textarea className="set-input set-textarea" rows={2} value={form.prompt} data-pasted="words" placeholder={t('webhooksPromptPlaceholder')} onChange={event=>setForm({...form,prompt:event.target.value})} onKeyDown={event=>saveKey(event,()=>{ if(!busy) void create(); })}/></label>
     <div className="panel-form__row"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ focusNext(addButton); setOpen(false); }}>{t('webhooksCancel')}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} aria-busy={busy||undefined} onClick={()=>void create()}>{t('webhooksMake')}</button></div>
    </div>:<button type="button" className="btn btn--secondary btn--sm" id="ag-wh-add" onClick={()=>setOpen(true)}><ShellIcon name="plus"/><span>{t('webhooksAdd')}</span></button>)}
    {!owner&&<p className="ag-note">{t('webhooksAdminOnly')}</p>}
   </div>}
  {error===agentsOlder&&read.state!=='older'?<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setError('')}/></p>:error&&error!==agentsOlder&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}
