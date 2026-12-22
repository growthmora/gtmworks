'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';

// A Conversation's context gauge and own options (#3707, #4042; design-reference-layout/app/agent-settings.js AG.gauge
// and "This chat's options"), drawn in its Agent's Activity Conversations section (app/agent-conversations.tsx): the
// Engine's context count and token use, the chat's own model, fast mode and whether its reasoning shows, and a press
// that opens the chat with /plan in its box. The choices stay on the Engine's session (`config.set`;
// app/api/conversation-options, lib/engine/turns/options.mjs), never on the Agent's profile.
type Options={model:string|null,provider:string|null,fast:boolean,showReasoning:boolean,reasoningEffort?:string};
type Usage={input?:number,output?:number,context?:{used:number,max:number,percent:number}};
type Model={provider:string,providerName:string,model:string};
type Read={state:'reading'|'found'|'gone'|'failed',options:Options|null,usage:Usage,models:Model[]};
const compact=(value:number)=>value>=1_000_000?`${(value/1_000_000).toFixed(1).replace(/\.0$/,'')}M`:value>=1000?`${(value/1000).toFixed(value>=100000?0:1).replace(/\.0$/,'')}k`:String(value);
const keyOf=(model:string|null,provider:string|null)=>model&&provider?`${provider}/${model}`:model??'';
async function fetchOptions(company:string,conversation:string):Promise<Read>{
 try {
  const response=await fetch(`/api/conversation-options?${new URLSearchParams({company,conversation})}`,{cache:'no-store'});
  const body=await response.json().catch(()=>({})) as {state?:string,options?:Options,usage?:Usage,models?:Model[]};
  if(!response.ok) return {state:'failed',options:null,usage:{},models:[]};
  if(body.state!=='found'||!body.options) return {state:'gone',options:null,usage:{},models:[]};
  return {state:'found',options:body.options,usage:body.usage??{},models:Array.isArray(body.models)?body.models:[]};
 } catch { return {state:'failed',options:null,usage:{},models:[]}; }
}

export function ChatOptions({company,conversation,writer,onPlan,refresh}:{company:string;conversation:string;writer:boolean;onPlan?:()=>void;refresh:string}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>({state:'reading',options:null,usage:{},models:[]});
 const [open,setOpen]=useState(false); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 useEffect(()=>{ if(!refresh) return; let live=true; void (async()=>{ const found=await fetchOptions(company,conversation); if(live) setRead(found); })(); return ()=>{ live=false; }; },[company,conversation,refresh]);
 const change=async(key:'model'|'fast'|'reasoning',value:unknown)=>{
  if(!writer||busy) return;
  setBusy(true); setError('');
  try {
   const response=await fetch('/api/conversation-options',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,key,value})});
   const body=await response.json().catch(()=>({})) as {state?:string,options?:Options,error?:string};
   if(!response.ok||body.state!=='saved'||!body.options) { setError(body.error??'chatOptionFailed'); return; }
   setRead(now=>({...now,state:'found',options:body.options!}));
  } catch { setError('chatOptionFailed'); }
  finally { setBusy(false); }
 };
 if(read.state==='reading'||read.state==='gone') return <div className="chat-options" aria-hidden="true"/>;
 if(read.state==='failed') return <div className="chat-options"><p className="chat-usage" role="status">{t('chatOptionNoEngine')}</p></div>;
 const {options,usage,models}=read;
 if(!options) return null;
 const context=usage.context;
 const current=keyOf(options.model,options.provider);
 const choices=[...models];
 if(options.model&&!choices.some(row=>keyOf(row.model,row.provider)===current)) choices.push({provider:options.provider??'',providerName:options.provider??'',model:options.model});
 return <div className="chat-options">
  {context&&<div className="chat-gauge" role="group" aria-label={t('chatContextGauge')}>
   <p className="chat-gauge__t">{t('chatContextPercent',context.percent)} · {t('chatContextTokens',compact(context.used),compact(context.max))}</p>
   <div className="chat-gauge__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={context.percent} aria-label={t('chatContextGauge')}><span style={{width:`${Math.max(2,context.percent)}%`}}/></div>
   {context.percent>=85&&<p className="chat-gauge__warn">{t('chatContextNearlyFull')}</p>}
  </div>}
  <button type="button" className="link-btn chat-options__toggle" aria-expanded={open} aria-controls={`chat-options-${conversation}`} onClick={()=>setOpen(value=>!value)}>{t('chatOptions')}</button>
  {open&&<div className="chat-options__panel" id={`chat-options-${conversation}`} role="region" aria-label={t('chatOptions')}>
   <label className="set-field"><span className="set-label">{t('chatOptionModel')}</span>
    <select className="set-input" value={current} disabled={!writer||busy} onChange={event=>void change('model',event.target.value)}>
     {choices.map(row=>{ const value=keyOf(row.model,row.provider); return <option key={`${value}-${row.providerName}`} value={value}>{row.model} · {row.providerName}</option>; })}
    </select></label>
   <div className="chat-options__flag">
    <span className="chat-options__flag-t" id={`chat-fast-${conversation}`}>{t('chatOptionFast')}</span>
    <span className="chat-options__flag-d">{t('chatOptionFastHint')}</span>
    <button type="button" className="switch" role="switch" aria-checked={options.fast} aria-labelledby={`chat-fast-${conversation}`} disabled={!writer||busy} onClick={()=>void change('fast',!options.fast)}/>
   </div>
   <div className="chat-options__flag">
    <span className="chat-options__flag-t" id={`chat-reason-${conversation}`}>{t('chatOptionReasoning')}</span>
    <span className="chat-options__flag-d">{t('chatOptionReasoningHint')}</span>
    <button type="button" className="switch" role="switch" aria-checked={options.showReasoning} aria-labelledby={`chat-reason-${conversation}`} disabled={!writer||busy} onClick={()=>void change('reasoning',!options.showReasoning)}/>
   </div>
   {writer&&onPlan&&<div className="chat-options__plan"><button type="button" className="btn btn--secondary btn--sm" onClick={onPlan}>{t('chatOptionPlan')}</button><span className="chat-options__flag-d">{t('chatOptionPlanHint')}</span></div>}
   {!writer&&<p className="ag-note">{t('chatOptionNotAllowed')}</p>}
   {error&&<p className="set-err" role="alert">{t(error)}</p>}
  </div>}
 </div>;
}
