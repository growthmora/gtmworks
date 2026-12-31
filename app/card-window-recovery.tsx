'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { BoardAnswer } from './card-window';
import { boardChoice, boardQuery } from './board-read';
import { useWarningWords } from './board-card';
import { changeCard } from './card-move';
import { moveSaid } from './card-window-actions';
import { causeKey } from './run-cause';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import './card-window-recovery.css';

// What a Member who may write does with a Task beyond moving it (spec #2118, #2159): the Task's warning flags with
// Reclaim and Reassign where Hermes offers them, an end to one running Run, and each notification toggle for the messaging
// platforms the Engine has connected. Specify and Decompose are in the window's action row (app/card-window-actions.tsx).
// Each is the Engine's own act, called through gtmworks's routes (app/api/board/card/recover, notify), which refuse a
// Viewer on the server; the window draws none of these for a Viewer or for an archived Task.
type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:BoardAnswer)=>void;
type Agents={agents:{id:string,name:string}[]};
type Recovered=BoardAnswer&{done?:string,logged?:boolean,error?:string};

const post=async(company:string,board:string,path:string,body:object):Promise<{ok:boolean,body:Recovered|null}>=>{
 try {
  const response=await fetch(`${path}?${boardQuery(company,board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {ok:response.ok,body:await response.json().catch(()=>null) as Recovered|null};
 } catch { return {ok:false,body:null}; }
};
const severityKey={warning:'cwSevWarning',error:'cwSevError',critical:'cwSevCritical'} as const;

type Flag=CompanyCard['diagnostics'][number];
const flagKey:Record<string,string>={hallucinated_cards:'diagHallucinated',triage_aux_unavailable:'diagTriage',prose_phantom_refs:'diagPhantom',review_dependency_deadlock:'diagReview',running_with_open_parents:'diagOpenParents',
 stuck_in_blocked:'diagStuck',block_unblock_cycling:'diagCycling',stranded_in_ready:'diagStranded',stale_running:'diagStale'};
/** What a warning says under its name, in gtmworks's words (#4908): how long, then what it is, or the cause of the last failure. */
function flagWords(flag:Flag,c:Say,t:Say):string {
 const key=flag.cause?null:flagKey[flag.kind];
 return [flag.hours?c(...counted('diagHours',flag.hours) as [string,number]):'',flag.cause?t(causeKey[flag.cause]):key?c(key,flag.tasks?c(...counted('diagTasks',flag.tasks) as [string,number]):c('diagTasksSome')):''].filter(Boolean).join(' ');
}

// One warning flag: its kind in the board's own words, how often it was seen, and each act the Engine offers as a button.
// `writer` false reads it without them, as a Viewer reads the board (ADR 0050 item 6).
function Warning({company,board=boardChoice(company),card,diagnostic,agents,writer,c,onDone,onComment}:{company:string;board?:string;card:CompanyCard;diagnostic:Flag;agents:Agents['agents']|null;writer:boolean;c:Say;onDone:Done;onComment:()=>void}) {
 const {t}=useI18n(); const words=useWarningWords(); const about=flagWords(diagnostic,c,t);
 const [agent,setAgent]=useState(''); const [busy,setBusy]=useState(false); const [said,setSaid]=useState<{ok:boolean,text:string}|null>(null);
 const send=async(action:'reclaim'|'reassign')=>{
  if(busy) return;
  if(action==='reassign'&&!agent) { setSaid({ok:false,text:c('cwReassignNone')}); return; }
  setBusy(true); setSaid(null);
  const answer=await post(company,board,'/api/board/card/recover',{company,card:card.id,action,...action==='reassign'?{agent,reclaimFirst:diagnostic.reclaimFirst}:{}});
  setBusy(false);
  if(answer.ok&&answer.body) {
   const name=agents?.find(one=>one.id===agent)?.name??'';
   setSaid({ok:true,text:action==='reclaim'?c('cwReclaimed'):c('cwReassigned',name)});
   onDone(answer.body);
   return;
  }
  const error=answer.body?.error;
  setSaid({ok:false,text:error==='cardRecoverRefused'?c('cwRecoverRefused'):error==='cardNotRunning'?c('cwRecoverIdle'):error==='cardAssigneeInvalid'?c('cwRecoverGone'):c('cwActionFailed')});
  if(error==='cardNotFound') onDone({});
 };
 const unblock=async()=>{
  if(busy) return;
  setBusy(true); setSaid(null);
  const answer=await changeCard(company,card.id,{column:'ready',...card.column?{was:card.column}:{},fromWindow:true},board);
  setBusy(false);
  if(answer.ok) { onDone(answer as BoardAnswer); return; }
  setSaid({ok:false,text:c(moveSaid(answer.error))});
  if(answer.error==='cardNotFound'||answer.error==='cardChanged') onDone({});
 };
 const plain=diagnostic.unblock||diagnostic.comment||!!diagnostic.docs;
 return <li className={`cw-diag cw-diag--${diagnostic.severity}`} data-kind={diagnostic.kind}>
  <p className="cw-diag__head"><span className="cw-diag__sev" role="img" aria-label={c(severityKey[diagnostic.severity])} title={c(severityKey[diagnostic.severity])}><ShellIcon name="alert"/></span>
   <b className="cw-diag__t">{diagnostic.kind==='other'?c('diagOther'):words.kind(diagnostic.kind)}</b>
   {diagnostic.count>1&&<span className="cw-diag__n num" role="img" aria-label={c('diagCountIs',diagnostic.count)} title={c('diagCountIs',diagnostic.count)}>{c('diagCount',diagnostic.count)}</span>}</p>
  {about&&<p className="cw-diag__d">{about}</p>}
  {writer&&(diagnostic.reclaim||diagnostic.reassign||plain)&&<div className="cw-diag__acts">
   {diagnostic.reassign&&<label className="cw-diag__pick"><span>{c('cwReassignTo')}</span>
    <select className="set-input cw-diag__sel" value={agent} disabled={busy} onChange={event=>{ setAgent(event.target.value); setSaid(null); }}>
     <option value="">{c('cwReassignPick')}</option>
     {agents?.map(one=><option key={one.id} value={one.id}>{one.name}</option>)}
    </select></label>}
   <div className="cw-actions__row">
    {diagnostic.reclaim&&<button type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy} onClick={()=>void send('reclaim')}>{c('cwReclaim')}</button>}
    {diagnostic.reassign&&<button type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy} onClick={()=>void send('reassign')}>{c('cwReassign')}</button>}
    {diagnostic.unblock&&<button type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy} onClick={()=>void unblock()}>{c('cwUnblock')}</button>}
    {diagnostic.comment&&<button type="button" className="btn btn--secondary btn--sm cw-act" onClick={onComment}>{c('diagComment')}</button>}
    {diagnostic.docs&&<a className="btn btn--secondary btn--sm cw-act" href={diagnostic.docs} target="_blank" rel="noopener noreferrer">{c('diagDocs')}</a>}
   </div>
  </div>}
  {said&&<p className={`cw-said${said.ok?'':' is-bad'}`} role={said.ok?'status':'alert'}>{said.text}</p>}
 </li>;
}

// The Task's warning flags, shown only when the Engine names some. Open by default, as Hermes opens it, with Hide and Show.
export function TaskWarnings({company,board=boardChoice(company),card,writer,c,onDone,onComment}:{company:string;board?:string;card:CompanyCard;writer:boolean;c:Say;onDone:Done;onComment:()=>void}) {
 const [open,setOpen]=useState(true); const [agents,setAgents]=useState<Agents['agents']|null>(null); const [reads]=useState(readOrder);
 const offersReassign=writer&&card.diagnostics.some(one=>one.reassign);
 useEffect(()=>{
  if(!offersReassign||agents) return;
  return reads.ask(signal=>fetch(`/api/board/cards?company=${encodeURIComponent(company)}&${boardQuery(company,board)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as Agents:null),found=>setAgents(found.agents));
 },[offersReassign,agents,company,board,reads]);
 if(!card.diagnostics.length) return null;
 return <section className="cw-sec cw-diags" aria-label={c('cwDiagnostics')}>
  <div className="cw-diags__head"><h3 className="cw-h">{c('cwDiagnosticsN',card.diagnostics.length)}</h3>
   <button type="button" className="btn btn--secondary btn--sm" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?c('cwDiagnosticsHide'):c('cwDiagnosticsShow')}</button></div>
  {open&&<ul className="cw-diags__list">{card.diagnostics.map((one,index)=><Warning key={`${card.id}:${one.kind}:${index}`} company={company} board={board} card={card} diagnostic={one} agents={agents} writer={writer} c={c} onDone={onDone} onComment={onComment}/>)}</ul>}
 </section>;
}

// End one running Run (POST /runs/{id}/terminate): two steps, as it stops the worker at once.
export function EndRun({company,board=boardChoice(company),card,run,c,onDone}:{company:string;board?:string;card:string;run:number;c:Say;onDone:Done}) {
 const [asking,setAsking]=useState(false); const [busy,setBusy]=useState(false); const [said,setSaid]=useState('');
 const end=async()=>{
  if(busy) return;
  setBusy(true); setSaid('');
  const answer=await post(company,board,'/api/board/card/recover',{company,card,action:'terminate',run});
  setBusy(false);
  if(answer.ok&&answer.body) { setAsking(false); onDone(answer.body); return; }
  const error=answer.body?.error;
  setSaid(error==='cardRunEnded'?c('cwTerminateEnded'):c('cwActionFailed'));
  setAsking(false);
  if(error==='cardRunEnded') onDone({});
 };
 return <div className="cw-endrun">
  {asking?<div role="group" aria-label={c('cwTerminateAsk')} className="cw-endrun__ask"><span className="cw-said">{c('cwTerminateAsk')}</span>
   <div className="cw-edit-row">
    <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={()=>setAsking(false)}>{c('cwCancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={()=>void end()}>{c('cwTerminateYes')}</button>
   </div></div>
   :<button type="button" className="btn btn--secondary btn--sm cw-act" onClick={()=>{ setSaid(''); setAsking(true); }}><ShellIcon name="stop"/><span>{c('cwTerminate')}</span></button>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </div>;
}

type Channel={platform:string,name:string,subscribed:boolean};
// The notification toggles, "Notify the paired phone" (ADR 0036; design-reference-layout: the task window's foot): one for
// each messaging platform the Engine has connected, each subscribing the Task to that platform's home channel (the phone
// paired with the Engine) or taking it off; the heading says when it is told. Nothing is drawn while the Engine names
// none, or does not answer.
export function TaskNotifications({company,board=boardChoice(company),card,c}:{company:string;board?:string;card:string;c:Say}) {
 const [channels,setChannels]=useState<Channel[]>([]); const [busy,setBusy]=useState<Record<string,boolean>>({}); const [said,setSaid]=useState(''); const [reads]=useState(readOrder);
 useEffect(()=>reads.ask(signal=>fetch(`/api/board/card/notify?company=${encodeURIComponent(company)}&card=${encodeURIComponent(card)}&${boardQuery(company,board)}`,{cache:'no-store',signal})
  .then(async response=>response.ok?await response.json() as {channels:Channel[]}:null),found=>{ if(Array.isArray(found.channels)) setChannels(found.channels); }),[company,board,card,reads]);
 const flip=(platform:string,subscribed:boolean)=>setChannels(list=>list.map(one=>one.platform===platform?{...one,subscribed}:one));
 const toggle=async(channel:Channel)=>{
  if(busy[channel.platform]) return;
  setBusy(now=>({...now,[channel.platform]:true})); setSaid(''); flip(channel.platform,!channel.subscribed);
  const answer=await post(company,board,'/api/board/card/notify',{company,card,platform:channel.platform,on:!channel.subscribed});
  if(!answer.ok) { flip(channel.platform,channel.subscribed); setSaid(c('cwNotifyFailed')); }
  setBusy(now=>({...now,[channel.platform]:false}));
 };
 if(!channels.length) return null;
 return <section className="cw-sec cw-notify" aria-label={c('cwNotify')}>
  <h3 className="cw-h">{c('cwNotify')}</h3>
  <div className="cw-actions__row">{channels.map(channel=><button key={channel.platform} type="button" className={`btn btn--secondary btn--sm cw-act cw-notify__b${channel.subscribed?' is-on':''}`}
   aria-pressed={channel.subscribed} disabled={!!busy[channel.platform]} title={channel.subscribed?c('cwNotifyOn',channel.name):c('cwNotifyOff',channel.name)} onClick={()=>void toggle(channel)}>
   {channel.subscribed&&<ShellIcon name="check"/>}<span dir="ltr">{channel.platform}</span></button>)}</div>
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </section>;
}
