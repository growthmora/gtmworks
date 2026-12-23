'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { writeClipboard } from '@/lib/clipboard';
import { ShellIcon } from '@/components/shell-icon';

// Incoming webhooks that wake one Agent (#3707 closing slice; design-reference-layout/app/agent-tools.js "Webhooks that
// wake it"): the Engine's own webhook routes on the Agent's profile (app/api/agent-webhooks, lib/engine/webhooks.mjs).
// Any Member who sees the Agent reads them; an Administrator turns the platform on, adds a route, toggles or deletes one.
// The Engine shows a new route's secret once; gtmworks keeps none of it. Delivery is the Engine's log, as messaging
// channels left the product (ADR 0036).
type Hook={name:string,description:string,events:string[],deliver:string,prompt:string,url:string,enabled:boolean,secretSet:boolean};
type Read={state:'reading'|'found'|'failed',enabled:boolean,items:Hook[]};
const nameOk=/^[a-z0-9][a-z0-9_-]{0,63}$/;
async function fetchHooks(company:string,agent:string):Promise<Read>{
 try {
  const response=await fetch(`/api/agent-webhooks?${new URLSearchParams({company,agent})}`,{cache:'no-store'});
  const body=await response.json().catch(()=>({})) as {enabled?:boolean,items?:Hook[]};
  return response.ok&&Array.isArray(body.items)?{state:'found',enabled:body.enabled===true,items:body.items}:{state:'failed',enabled:false,items:[]};
 } catch { return {state:'failed',enabled:false,items:[]}; }
}


export function AgentWebhooks({company,agent,owner}:{company:string;agent:string;owner:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading',enabled:false,items:[]});
 const [error,setError]=useState('');
 const [open,setOpen]=useState(false);
 const [form,setForm]=useState({name:'',events:'',prompt:''});
 const [made,setMade]=useState<{item:Hook,secret:string|null}|null>(null);
 const [confirm,setConfirm]=useState<string|null>(null);
 const [copied,setCopied]=useState(''); const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const load=async()=>{ setRead(await fetchHooks(company,agent)); };
 useEffect(()=>{ let live=true; void (async()=>{ const found=await fetchHooks(company,agent); if(live) setRead(found); })(); return ()=>{ live=false; }; },[company,agent]);
 // One act at a time (#4222): a second press on Make the webhook would make another in its place, its secret with it.
 const acting=useRef(false); const [busy,setBusy]=useState(false);
 const act=async(body:Record<string,unknown>)=>{
  if(acting.current) return null;
  acting.current=true; setBusy(true); setError('');
  try { return await ask(body); } finally { acting.current=false; setBusy(false); }
 };
 const ask=async(body:Record<string,unknown>)=>{
  const response=await fetch('/api/agent-webhooks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,...body})}).catch(()=>null);
  // No answer came: it may be done, so the list is read again and says.
  if(!response) { setError('webhooksLost'); await load(); return null; }
  const answer=await response.json().catch(()=>({})) as {error?:string,item?:Hook,secret?:string};
  if(!response.ok) { setError(answer.error??'webhooksFailed'); return null; }
  return answer;
 };
 const enable=async()=>{ if(await act({action:'enable'})) await load(); };
 const create=async()=>{
  const key=form.name.trim().toLowerCase();
  if(!nameOk.test(key)) { setError('webhooksNameBad'); return; }
  if(!form.prompt.trim()) { setError('webhooksPromptBad'); return; }
  const events=form.events.split(',').map(word=>word.trim()).filter(Boolean);
  const answer=await act({action:'create',name:key,events,prompt:form.prompt.trim()});
  if(!answer?.item) return;
  setMade({item:answer.item,secret:typeof answer.secret==='string'?answer.secret:null}); setOpen(false); setForm({name:'',events:'',prompt:''}); setError(''); await load();
 };
 const toggle=async(hook:Hook)=>{ if(await act({action:'toggle',name:hook.name,enabled:!hook.enabled})) await load(); };
 const remove=async(hook:Hook)=>{ if(await act({action:'remove',name:hook.name})) { setConfirm(null); await load(); } };
 const copy=async(value:string)=>{ if(!await writeClipboard(value)) return; setCopied(value); clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(''),2000); };
 const copyButton=(value:string)=><button type="button" className="btn btn--secondary btn--sm" onClick={()=>void copy(value)}><ShellIcon name="copy"/><span aria-live="polite">{copied===value?t('webhooksCopied'):t('webhooksCopy')}</span></button>;
 return <section className="dp-sec" aria-labelledby="ag-wh-h" id="ag-webhooks">
  <h3 className="dp-label" id="ag-wh-h"><span>{t('webhooksTitle')}</span></h3>
  <p className="ag-note">{t('webhooksHint')}</p>
  {read.state==='reading'?<div className="panel-card"><p className="panel-empty" role="status">{t('webhooksReading')}</p></div>
   :read.state==='failed'?<div className="panel-card"><p className="panel-empty" role="alert">{t('webhooksUnread')}<button type="button" className="link-btn" onClick={()=>void load()}>{t('engineRetry')}</button></p></div>
   :<div className="panel-card">
    {!read.enabled&&<div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('webhooksOff')}</span><span className="panel-row__d">{t('webhooksDelivery')}</span></span>
     {owner&&<button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={()=>void enable()}>{t('webhooksEnable')}</button>}</div>}
    {read.items.length?<ul className="ag-lines" aria-label={t('webhooksTitle')}>{read.items.map(hook=><li key={hook.name} className="panel-row" id={`ag-wh-${hook.name}`}>
     <span className="panel-row__text"><span className="panel-row__t"><bdi>{hook.name}</bdi> <span className="badge">{hook.enabled?t('webhooksOn'):t('webhooksOffRow')}</span></span>
      <span className="panel-row__d"><code dir="ltr">{hook.url}</code></span>
      <span className="panel-row__d">{hook.events.length?hook.events.join(', '):t('webhooksAny')}{hook.prompt?` · ${hook.prompt}`:''}</span></span>
     <span className="od-row ag-wrap">{copyButton(hook.url)}
      {owner&&<button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={()=>void toggle(hook)}>{hook.enabled?t('webhooksDisableRow'):t('webhooksEnableRow')}</button>}
      {owner&&<button type="button" className="btn btn--secondary btn--sm" onClick={()=>setConfirm(confirm===hook.name?null:hook.name)} aria-expanded={confirm===hook.name}>{t('webhooksDelete')}</button>}</span>
     {confirm===hook.name&&<div className="danger-confirm" role="group" aria-label={t('webhooksDeleteAsk',hook.name)}>
      <p>{t('webhooksDeleteAsk',hook.name)}</p><div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>setConfirm(null)}>{t('webhooksCancel')}</button>
       <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={()=>void remove(hook)}>{t('webhooksDeleteGo')}</button></div></div>}
    </li>)}</ul>:<p className="panel-empty">{t('webhooksNone')}</p>}
    {made&&<div className="ag-setup" role="status"><p className="semi">{t('webhooksCreated')}</p><p className="t-12">{t('webhooksUrl')}: <code dir="ltr">{made.item.url}</code></p>
     {made.secret&&<p className="t-12">{t('webhooksSecret')}: <code dir="ltr">{made.secret}</code></p>}<p className="muted t-12">{t('webhooksSecretOnce')}</p>
     <button type="button" className="btn btn--secondary btn--sm" onClick={()=>setMade(null)}>{t('webhooksDone')}</button></div>}
    {owner&&(read.enabled||read.items.length>0)&&(open?<div className="ag-setup" id="ag-wh-form">
     <label className="set-field"><span className="set-label">{t('webhooksName')}</span><input className="set-input" value={form.name} placeholder={t('webhooksNamePlaceholder')} onChange={event=>setForm({...form,name:event.target.value})}/></label>
     <label className="set-field"><span className="set-label">{t('webhooksEvents')}</span><input className="set-input" value={form.events} placeholder={t('webhooksEventsPlaceholder')} onChange={event=>setForm({...form,events:event.target.value})}/></label>
     <label className="set-field"><span className="set-label">{t('webhooksPrompt')}</span><textarea className="set-input set-textarea" rows={2} value={form.prompt} placeholder={t('webhooksPromptPlaceholder')} onChange={event=>setForm({...form,prompt:event.target.value})}/></label>
     <div className="panel-form__row"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>setOpen(false)}>{t('webhooksCancel')}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} aria-busy={busy||undefined} onClick={()=>void create()}>{t('webhooksMake')}</button></div>
    </div>:<button type="button" className="btn btn--secondary btn--sm" id="ag-wh-add" onClick={()=>setOpen(true)}><ShellIcon name="plus"/><span>{t('webhooksAdd')}</span></button>)}
    {!owner&&<p className="ag-note">{t('webhooksAdminOnly')}</p>}
   </div>}
  {error&&<p className="set-err" role="alert">{t(error)}</p>}
 </section>;
}
