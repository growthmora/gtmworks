'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { AgentPlugin } from '@/lib/engine/agent-plugins.mjs';
import { AgentsOlder, agentsOlder } from './agents-older';
import { SubLabel } from './settings-page-parts';

// An Agent's plugins from Hermes's own catalogue (#4564, ADR 0087), beside its other tools: what each is, whether it runs and, when
// it does not, why, in the Engine's words. Read from the Agent's Engine each time (/api/agent-plugins); gtmworks keeps no list. Any
// Member who sees the Agent reads them; an Administrator switches one off or on and removes it, each made at once. One switched on
// that does not run is switched off again by itself, and its row says so. A new one is offered by the Agent in a chat.
type Read={state:'reading'|'found'|'failed'|'older',own:boolean,plugins:AgentPlugin[]};
const nothing:Read={state:'reading',own:true,plugins:[]};
// The server waits up to a minute for the Engine's gateway (`settleTime`, lib/engine/agent-plugins.mjs), so this waits a little longer.
const answerWithin=75_000;
// A change is proved in both Engine processes. When one stops answering, the server waits for it (`settleTime`), then for it to be
// back and switch the plugin off, then for both to be rid of it (`back` and a last ask each): five minutes in all.
const changeWithin=300_000;
async function fetchPlugins(company:string,agent:string,asked:AbortSignal):Promise<Read> {
 try {
  return await withinLimit(asked,async signal=>{
   const response=await fetch(`/api/agent-plugins?${new URLSearchParams({company,agent})}`,{cache:'no-store',signal});
   const body=await response.json().catch(()=>({})) as {own?:boolean,plugins?:AgentPlugin[],error?:string};
   return response.ok&&Array.isArray(body.plugins)?{state:'found',own:body.own!==false,plugins:body.plugins}:{...nothing,state:body.error===agentsOlder?'older':'failed'};
  },answerWithin);
 } catch { return {...nothing,state:'failed'}; }
}
const tiers={official:'agentPluginsOfficial',verified:'agentPluginsVerified',community:'agentPluginsCommunity'};

export function AgentPlugins({company,agent,name,owner}:{company:string,agent:string,name:string,owner:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>(nothing); const [asked,setAsked]=useState(0); const [reads]=useState(readOrder);
 // The one plugin being changed, the one whose Remove was pressed once, and what the last change of each came to.
 const [busy,setBusy]=useState(''); const [asking,setAsking]=useState(''); const [said,setSaid]=useState<{of:string,words:string}|null>(null);
 const title=useRef<HTMLElement>(null);
 useEffect(()=>reads.ask(signal=>fetchPlugins(company,agent,signal),setRead),[company,agent,asked,reads]);
 // Leaving the part cancels the read after a change too (#5054).
 const left=useRef<AbortSignal>(undefined);
 useEffect(()=>{ const leaving=new AbortController(); left.current=leaving.signal; return ()=>leaving.abort(); },[company,agent]);
 const change=async(plugin:AgentPlugin,action:'switch'|'remove')=>{
  if(busy) return;
  setBusy(plugin.name); setAsking(''); setSaid(null);
  let words=t('agentPluginsFailed');
  try {
   const {ok,body}=await withinLimit(null,async signal=>{
    const response=await fetch('/api/agent-plugins',{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({company,agent,plugin:plugin.name,action,...(action==='switch'?{on:!plugin.on}:{})})});
    const body=await response.json().catch(cut=>{ if(response.ok) throw cut; return {}; }) as {state?:string,why?:string,said?:string,error?:string};
    return {ok:response.ok,body};
   },changeWithin);
   words=ok?body.state==='off'&&body.why?t('agentPluginsStopped',body.why):'':body.error===agentsOlder?t('agentsOlder'):body.said||words;
  // No answer came: it may be done, which is said now, and the list read again says.
  } catch { words=t('agentPluginsLost'); setSaid({of:plugin.name,words}); }
  // The list as it is after the change: one read before it, landing late, does not switch the plugin back.
  const after=await reads.take(signal=>fetchPlugins(company,agent,signal),left.current); if(after?.answer) setRead(after.answer);
  setBusy('');
  setSaid(words?{of:plugin.name,words}:null);
  // The row that was removed took the focus with it.
  const gone=after?.answer?.state==='found'&&!after.answer.plugins.some(one=>one.name===plugin.name);
  if(action==='remove'&&(!words||gone)) title.current?.querySelector<HTMLElement>('h5')?.focus();
 };
 const again=()=>{ setRead(nothing); setAsked(count=>count+1); };
 const line=(plugin:AgentPlugin)=>said?.of===plugin.name?said.words:plugin.why?t(plugin.on?'agentPluginsNotRunning':'agentPluginsOffSince',plugin.why):plugin.on&&plugin.missing.length?t('agentPluginsMissing',plugin.missing.join(', ')):'';
 return <section className="dp-sec" aria-labelledby="set-h-agentPlugins" ref={title}><SubLabel id="set-h-agentPlugins">{t('agentPluginsTitle')}</SubLabel>
  {read.state==='reading'?<div className="panel-card"><p className="panel-empty" role="status">{t('agentPluginsReading')}</p></div>
  :read.state==='older'?<div className="panel-card"><p className="panel-empty"><AgentsOlder company={company} onUpdated={again}/></p></div>
  :read.state==='failed'?<div className="panel-card"><p className="panel-empty" role="alert">{t('agentPluginsUnread')} <button type="button" className="link-btn" onClick={again}>{t('tryAgain')}</button></p></div>
  :!read.plugins.length?<div className="panel-card"><p className="panel-empty">{t(read.own?'agentPluginsNone':'agentPluginsShared',name)}</p></div>
  :<ul className="panel-card">{read.plugins.map(plugin=>{
   const label=`agent-plugin-${plugin.name}`; const words=line(plugin);
   return <li key={plugin.name} className="panel-row" data-plugin={plugin.name} data-on={plugin.on}>
    <span className="panel-row__text"><span className="panel-row__t" id={label}><bdi dir="auto">{plugin.title}</bdi></span>
     {plugin.description&&<span className="panel-row__d"><bdi dir="auto">{plugin.description}</bdi></span>}
     <span className="panel-row__d">{t(tiers[plugin.tier])}{plugin.maintainer&&<>{' · '}{t('agentPluginsKeeper',plugin.maintainer)}</>}</span>
     {words&&<span className="panel-row__d agent-plugin__why" role={said?.of===plugin.name?'alert':undefined}><bdi dir="auto">{words}</bdi></span>}</span>
    {!owner?<span className="panel-row__meta">{t(plugin.on?'agentPluginsOn':'agentPluginsOff')}</span>
     :asking===plugin.name?<span className="agent-plugin__acts"><button type="button" className="btn btn--danger btn--sm" autoFocus onClick={()=>void change(plugin,'remove')}>{t('agentPluginsRemoveSure')}</button>
       <button type="button" className="btn btn--secondary btn--sm" onClick={()=>setAsking('')}>{t('agentPluginsKeep')}</button></span>
     :<span className="agent-plugin__acts">{busy===plugin.name&&<span className="panel-row__meta" role="status">{t('agentPluginsBusy')}</span>}
       <button type="button" className="btn btn--secondary btn--sm" aria-label={t('agentPluginsRemoveLabel',plugin.title)} aria-disabled={!!busy} onClick={()=>{ if(!busy) setAsking(plugin.name); }}>{t('agentPluginsRemove')}</button>
       <button type="button" className="switch" role="switch" aria-checked={plugin.on} aria-labelledby={label} aria-disabled={!!busy} onClick={()=>void change(plugin,'switch')}/></span>}
   </li>; })}</ul>}
 </section>;
}
