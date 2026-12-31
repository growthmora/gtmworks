'use client';
import { readOrder } from '@/lib/read-order';
import { sendAct, withinLimit } from '@/lib/within-limit';
import { useEffect, useState, type FormEvent } from 'react';
import { useFocusNext, whileSaving } from './while-saving';
import { useI18n } from '@/lib/i18n-client';
import { AgentsOlder, agentsOlder } from './agents-older';

// An Agent's quick commands (#3707 closing slice; design-reference-layout/app/agent-settings.js "Quick commands"): each a
// short name for a gtmworks command with optional fixed words, kept on the Agent's own Engine profile and shown in its
// chats (app/api/agent-quick-commands, lib/engine/quick-commands.mjs). Only aliases are offered; the Engine's shell
// quick commands are never written or run (ADR 0018). Any Member who sees the Agent reads them; an Administrator adds
// or removes one.
type Quick={name:string,target:string};
const nameOk=/^[a-z0-9][a-z0-9_-]{0,31}$/;
const targetOk=/^\/[a-z][a-z0-9_-]{0,31}(?: [^\u0000-\u001f\u007f]{1,200})?$/;
async function fetchQuick(company:string,agent:string,asked:AbortSignal):Promise<{state:'found'|'failed'|'older',commands:Quick[]}>{
 try {
  return await withinLimit(asked,async signal=>{
   const response=await fetch(`/api/agent-quick-commands?${new URLSearchParams({company,agent})}`,{cache:'no-store',signal});
   const body=await response.json().catch(()=>({})) as {commands?:Quick[],error?:string};
   return response.ok&&Array.isArray(body.commands)?{state:'found',commands:body.commands}:{state:body.error===agentsOlder?'older':'failed',commands:[]};
  });
 } catch { return {state:'failed',commands:[]}; }
}


export function AgentQuickCommands({company,agent,owner}:{company:string;agent:string;owner:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<{state:'reading'|'found'|'failed'|'older',commands:Quick[]}>({state:'reading',commands:[]});
 const [name,setName]=useState(''); const [target,setTarget]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const [asked,setAsked]=useState(0); const [reads]=useState(readOrder);
 useEffect(()=>reads.ask(signal=>fetchQuick(company,agent,signal),setRead),[company,agent,asked,reads]);
 const act=async(body:Record<string,unknown>)=>{
  setError(''); setBusy(true);
  try {
   const {ok,body:answer}=await sendAct<{commands:Quick[],error:string}>('/api/agent-quick-commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,...body})});
   if(!ok||!Array.isArray(answer.commands)) { setError(answer.error??'quickCommandsFailed'); return false; }
   reads.fence(); setRead({state:'found',commands:answer.commands});
   return true;
  // No answer came: it may be done, so the list is read again and says.
  } catch { setError('quickCommandsLost'); setAsked(count=>count+1); return false; }
  finally { setBusy(false); }
 };
 const add=async(event:FormEvent)=>{
  event.preventDefault();
  if(busy) return;
  const key=name.trim().toLowerCase(), value=target.trim();
  if(!nameOk.test(key)||!targetOk.test(value)||value.split(/\s+/)[0]===`/${key}`) { setError('quickCommandsInvalid'); return; }
  if(await act({action:'create',name:key,target:value})) { setName(''); setTarget(''); }
 };
 const focusNext=useFocusNext();
 // Its button is disabled while it is sent, and its row leaves once it is done: the keyboard goes back to it, or on to
 // the next row's, or the one before it, or the name field.
 const remove=async(key:string)=>{
  const at=read.commands.findIndex(one=>one.name===key), other=(read.commands[at+1]??read.commands[at-1])?.name;
  focusNext(()=>{
   const to=document.querySelector<HTMLButtonElement>(`#set-quick-${key} button`)??(other?document.querySelector<HTMLButtonElement>(`#set-quick-${other} button`):null)??document.querySelector<HTMLInputElement>('#quick-name');
   return to&&!to.disabled?to:null;
  });
  await act({action:'remove',name:key});
 };
 return <>
  {read.state==='reading'?<div className="panel-card"><p className="panel-empty" role="status">{t('quickCommandsReading')}</p></div>
  :read.state==='older'?<div className="panel-card"><p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setAsked(count=>count+1)}/></p></div>
  :read.state==='failed'?<div className="panel-card"><p className="panel-empty" role="alert">{t('quickCommandsUnread')} <button type="button" className="link-btn" onClick={()=>{ setRead({state:'reading',commands:[]}); setAsked(count=>count+1); }}>{t('tryAgain')}</button></p></div>
  :!read.commands.length?<div className="panel-card"><p className="panel-empty">{t('quickCommandsNone')}</p></div>
  :<ul className="panel-card" aria-label={t('quickCommandsTitle')}>{read.commands.map(command=><li key={command.name} className="panel-row" id={`set-quick-${command.name}`}>
   <span className="panel-row__text"><span className="panel-row__t"><code dir="ltr">/{command.name}</code></span><span className="panel-row__d"><code dir="ltr">{command.target}</code></span></span>
   {owner&&<button type="button" className="btn btn--secondary btn--sm" aria-label={t('quickCommandsRemoveLabel',`/${command.name}`)} disabled={busy} onClick={()=>void remove(command.name)}>{t('quickCommandsRemove')}</button>}
  </li>)}</ul>}
  {read.state==='older'?null:owner?<form className="ag-list__add quick-add" onSubmit={add} noValidate>
   <label className="sr-only" htmlFor="quick-name">{t('quickCommandsName')}</label>
   <input className="set-input" id="quick-name" dir="ltr" value={name} placeholder={t('quickCommandsNamePlaceholder')} maxLength={32} readOnly={busy}
    aria-invalid={!!error&&!nameOk.test(name.trim().toLowerCase())||error==='quickCommandsInvalid'||undefined} onChange={event=>{ setName(event.target.value); setError(''); }}/>
   <label className="sr-only" htmlFor="quick-target">{t('quickCommandsTarget')}</label>
   <input className="set-input" id="quick-target" dir="ltr" value={target} placeholder={t('quickCommandsTargetPlaceholder')} maxLength={232} readOnly={busy}
    aria-invalid={!!error&&!targetOk.test(target.trim())||error==='quickCommandsInvalid'||undefined} onChange={event=>{ setTarget(event.target.value); setError(''); }}/>
   <button type="submit" className="btn btn--secondary btn--sm" {...whileSaving(busy)}>{t('quickCommandsAdd')}</button>
  </form>:<p className="ag-note">{t('quickCommandsAdminOnly')}</p>}
  {error===agentsOlder&&read.state!=='older'?<p className="panel-empty"><AgentsOlder company={company} onUpdated={()=>setError('')}/></p>:error&&error!==agentsOlder&&<p className="set-err" role="alert">{t(error)}</p>}
 </>;
}
