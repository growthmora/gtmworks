'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { partQueue, settingsReads } from '@/lib/settings-part-queue.mjs';
import { mostTogether, read as readRoute } from '@/lib/together.mjs';
import { effortLabelKey, effortLevels, knownEffort } from '@/lib/engine-effort.mjs';
import { whileSaving } from '../while-saving';

// A Conversation's context gauge and own options (#3707, #4042; design-reference-layout/app/agent-settings.js AG.gauge
// and "This chat's options"), drawn in its Agent's Activity Conversations section (app/agent-conversations.tsx): the
// Engine's context count and token use, the chat's own model, how much it thinks, fast mode and whether its reasoning shows, and a press
// that opens the chat with /plan in its box. It draws the whole row, so the gear stands on the line of the chat's title
// (`children`), in a place kept for it from the first draw: its read moves no title and adds no line (#5521). The choices stay on the Engine's session (`config.set`;
// app/api/conversation-options, lib/engine/turns/options.mjs), never on the Agent's profile.
// Each read resumes that chat's session on the Engine, and the list holds every chat its reader has with the Agent: read all
// at once, beside every chat opened, 58 of them were 50 resumes and 49 lists of the Agent's models (0.8 s of the Engine's own
// work each), which held the chat's own reads and every other call to that Engine for 12 s and marked it slow. So a row is
// read once it is on the screen, behind every read that has nothing to show yet, with the rows shown beside it in one request that
// asks the Engine for one after another (app/api/reads); it shows what this tab
// last read of it meanwhile; and the models, which only the open options draw, are asked for when they are opened.
// `model`, `provider`, `fast` and `reasoningEffort` come only to who may pick them, a Manager or an Administrator (#5604).
type Options={model?:string|null,provider?:string|null,fast?:boolean,showReasoning:boolean,reasoningEffort?:string};
type Key='model'|'effort'|'fast'|'reasoning';
type Usage={input?:number,output?:number,context?:{used:number,max:number,percent:number,estimated?:true}};
type Model={provider:string,providerName:string,model:string,levels?:string[]};
// `noEngine`: the route found no Engine profile for the Agent; any other failed read is the Engine's silence.
type Read={state:'reading'|'found'|'gone'|'failed',options:Options|null,usage:Usage,models:Model[],noEngine?:boolean};
const compact=(value:number)=>value>=1_000_000?`${(value/1_000_000).toFixed(1).replace(/\.0$/,'')}M`:value>=1000?`${(value/1000).toFixed(value>=100000?0:1).replace(/\.0$/,'')}k`:String(value);
const keyOf=(model?:string|null,provider?:string|null)=>model&&provider?`${provider}/${model}`:model??'';
const optionReads=partQueue(mostTogether,{after:settingsReads});
const againAfter=[3000,10000,30000];
// What this tab last read of each chat, the oldest let go past `mostKept`.
const last=new Map<string,Read>(); const mostKept=200;
async function fetchOptions(company:string,conversation:string,models:boolean,signal:AbortSignal):Promise<Read>{
 try {
  const response=await readRoute(`/api/conversation-options?${new URLSearchParams({company,conversation,...(models?{models:'1'}:{})})}`,{signal});
  const body=await response.json().catch(()=>({})) as {state?:string,options?:Options,usage?:Usage,models?:Model[],error?:string};
  if(!response.ok) return {state:'failed',options:null,usage:{},models:[],noEngine:body.error==='chatOptionNoEngine'};
  if(body.state!=='found'||!body.options) return {state:'gone',options:null,usage:{},models:[]};
  return {state:'found',options:body.options,usage:body.usage??{},models:Array.isArray(body.models)?body.models:[]};
 } catch(error) { if(signal.aborted) throw error; return {state:'failed',options:null,usage:{},models:[]}; }
}

// Opened at the foot of the side panel, the options are brought into sight, or the press seemed to do nothing (#5271).
const intoView=(panel:HTMLElement|null)=>panel?.scrollIntoView?.({block:'nearest'});

export function ChatOptions({company,conversation,writer,onPlan,refresh,children}:{company:string;conversation:string;writer:boolean;onPlan?:()=>void;refresh:string;children?:ReactNode}) {
 const {t}=useI18n();
 const id=`${company}|${conversation}`;
 const [read,setShown]=useState<Read>(()=>last.get(id)??{state:'reading',options:null,usage:{},models:[]});
 const [open,setOpen]=useState(false); const [picked,setPicked]=useState(0); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 const place=useRef<HTMLDivElement>(null); const [onScreen,setOnScreen]=useState(false); const [reads]=useState(readOrder); const [modelReads]=useState(readOrder);
 const setRead=useCallback((next:(was:Read)=>Read)=>setShown(was=>{ const now=next(was); if(now.state==='found') { last.delete(id); last.set(id,now); if(last.size>mostKept) last.delete(last.keys().next().value!); } return now; }),[id]);
 useEffect(()=>{
  if(onScreen||!place.current) return;
  const seen=new IntersectionObserver(entries=>{ if(entries.some(entry=>entry.isIntersecting)) setOnScreen(true); });
  seen.observe(place.current);
  return ()=>seen.disconnect();
 },[onScreen]);
 useEffect(()=>{
  if(!refresh||!onScreen) return;
  // A read that failed is asked again while the row is drawn, after a Settings part's pauses, so the row comes back once its
  // Engine answers (#5356); no profile is no silence, and is not asked again.
  let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let leave=()=>{};
  // A read that failed, or found the session gone, never takes away what is shown; the models an open panel read stay.
  const ask=()=>{ leave=reads.ask(signal=>optionReads(()=>fetchOptions(company,conversation,false,signal),signal),found=>{
   setRead(was=>found.state==='found'?{...found,models:was.models}:was.state==='found'?was:found);
   if(found.state==='failed'&&!found.noEngine) timer=setTimeout(ask,againAfter[Math.min(tries++,againAfter.length-1)]);
  }); };
  ask();
  return ()=>{ clearTimeout(timer); leave(); };
 },[company,conversation,refresh,onScreen,setRead,reads]);
 // The person is waiting on these: asked at once, in no queue.
 useEffect(()=>{
  if(!open) return;
  // Its models are this read's alone; the options it carries are drawn only while no newer read or change of them is.
  const order=reads.next();
  return modelReads.ask(signal=>fetchOptions(company,conversation,true,signal),found=>{ if(found.state==='found') { const newest=reads.draw(order); setRead(was=>newest||was.state!=='found'?found:{...was,models:found.models}); } });
 },[company,conversation,open,picked,setRead,reads,modelReads]);
 const change=async(key:Key,value:unknown)=>{
  if(!writer||busy) return;
  setBusy(true); setError('');
  try {
   const response=await fetch('/api/conversation-options',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,key,value})});
   const body=await response.json().catch(()=>({})) as {state?:string,options?:Options,error?:string};
   if(!response.ok||body.state!=='saved'||!body.options) { setError(body.error??'chatOptionFailed'); return; }
   // What the change answers is the newest: a read asked before it does not put the model back.
   reads.fence(); setRead(now=>({...now,state:'found',options:body.options!}));
   // A new model is given this chat's effort or the Agent's: which, the next read of the options says.
   if(key==='model') setPicked(count=>count+1);
  } catch { setError('chatOptionFailed'); }
  finally { setBusy(false); }
 };
 const {options,usage,models}=read;
 if(!options) return <div className="chat-options" ref={place}>
  <div className="chat-options__head">{children}</div>
  {read.state==='failed'&&<p className="chat-usage" role="status">{t(read.noEngine?'chatOptionNoEngine':'chatOptionFailed')}</p>}
 </div>;
 // A chat with no turn yet has no gauge: the Engine's read leaves its context out (lib/engine/turns/options.mjs), as it does
 // while it cannot count one.
 const context=usage.context?.used?usage.context:null;
 const current=keyOf(options.model,options.provider);
 const effort=knownEffort(options.reasoningEffort);
 // The levels its model takes (#5604); the one it is on is named though the model takes others.
 const taken=models.find(row=>keyOf(row.model,row.provider)===current)?.levels??effortLevels; const levels=effort&&!taken.includes(effort)?[effort,...taken]:taken;
 const choices=[...models];
 if(options.model&&!choices.some(row=>keyOf(row.model,row.provider)===current)) choices.push({provider:options.provider??'',providerName:options.provider??'',model:options.model});
 return <div className="chat-options" ref={place}>
  <div className="chat-options__head">{children}
   <button type="button" className="ibtn chat-options__toggle" aria-label={t('chatOptions')} title={t('chatOptions')} aria-expanded={open} aria-controls={`chat-options-${conversation}`} onClick={()=>setOpen(value=>!value)}><ShellIcon name="gear"/></button>
  </div>
  {context&&<div className="chat-gauge" role="group" aria-label={t('chatContextGauge')}>
   <p className="chat-gauge__t">{t(context.estimated?'chatContextEstimated':'chatContextUsed',context.percent,compact(context.used),compact(context.max))}</p>
   <div className="chat-gauge__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={context.percent} aria-label={t('chatContextGauge')}><span style={{width:`${Math.max(2,context.percent)}%`}}/></div>
   {context.percent>=85&&<p className="chat-gauge__warn">{t('chatContextNearlyFull')}</p>}
  </div>}
  {open&&<div ref={intoView} className="chat-options__panel" id={`chat-options-${conversation}`} role="region" aria-label={t('chatOptions')}>
   {options.model!==undefined&&<><label className="set-field"><span className="set-label">{t('chatOptionModel')}</span>
    <select className="set-input" value={current} disabled={!writer} {...whileSaving(busy)} onChange={event=>void change('model',event.target.value)}>
     {choices.map(row=>{ const value=keyOf(row.model,row.provider); return <option key={`${value}-${row.providerName}`} value={value}>{row.model} · {row.providerName}</option>; })}
    </select></label>
   {/* Its level is read with the open options: until then there is none to show, and none to change from. */}
   {taken.length>0&&<label className="set-field"><span className="set-label">{t('chatOptionEffort')}</span>
    <select className="set-input" value={effort??''} disabled={!writer||!effort} {...whileSaving(busy)} onChange={event=>void change('effort',event.target.value)}>
     {!effort&&<option value="">—</option>}
     {levels.map(level=><option key={level} value={level}>{t(effortLabelKey(level))}</option>)}
    </select></label>}
   <div className="chat-options__flag">
    <span className="chat-options__flag-t" id={`chat-fast-${conversation}`}>{t('chatOptionFast')}</span>
    <button type="button" className="switch" role="switch" aria-checked={!!options.fast} aria-labelledby={`chat-fast-${conversation}`} disabled={!writer||busy} onClick={()=>void change('fast',!options.fast)}/>
   </div></>}
   <div className="chat-options__flag">
    <span className="chat-options__flag-t" id={`chat-reason-${conversation}`}>{t('chatOptionReasoning')}</span>
    <button type="button" className="switch" role="switch" aria-checked={options.showReasoning} aria-labelledby={`chat-reason-${conversation}`} disabled={!writer||busy} onClick={()=>void change('reasoning',!options.showReasoning)}/>
   </div>
   {writer&&onPlan&&<div className="chat-options__plan"><button type="button" className="btn btn--secondary btn--sm" onClick={onPlan}>{t('chatOptionPlan')}</button></div>}
   {!writer&&<p className="ag-note">{t('chatOptionNotAllowed')}</p>}
   {error&&<p className="set-err" role="alert">{t(error)}</p>}
  </div>}
 </div>;
}
