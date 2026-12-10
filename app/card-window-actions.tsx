'use client';
import { useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { changeCard } from './card-move';
import type { BoardAnswer } from './card-window';
import { boardQuery } from './board-read';
import './card-window.css';

// The Task window's acts (spec #2118, #2158): Hermes's own action row, → triage, → ready, Block, Unblock, Complete and
// Archive, each calling the Engine's own move (app/api/board/card/edit, the archive route). A button is disabled where
// Hermes disables it for the Task's status; Complete opens its summary, which the Engine keeps as the Task's result. On a
// Task in Triage the row starts with Specify and Decompose (#2159, app/api/board/card/triage), the Engine's own model
// fleshing the idea out or breaking it up, with the person's name as its author; a model that does not answer well says
// why under the row. A Viewer gets no row and the server refuses each write; an archived Task is read only.
type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:BoardAnswer)=>void;

type Triaged=BoardAnswer&{done?:boolean,declined?:boolean,title?:string|null,children?:number,reason?:string,error?:string};

export function StatusActions({company,card,c,columnName,onDone,onArchive}:{company:string;card:CompanyCard;c:Say;columnName:(column:string)=>string;onDone:Done;onArchive?:()=>void}) {
 const [triaging,setTriaging]=useState<'specify'|'decompose'|null>(null); const [triaged,setTriaged]=useState<{ok:boolean,text:string}|null>(null);
 const [busy,setBusy]=useState(false); const [completing,setCompleting]=useState(false); const [summary,setSummary]=useState(''); const [empty,setEmpty]=useState(false); const [said,setSaid]=useState('');
 const column=card.column??'';
 const act=async(change:{column:string,summary?:string})=>{
  if(busy) return;
  setBusy(true); setSaid('');
  const answer=await changeCard(company,card.id,{...change,fromWindow:true});
  setBusy(false);
  if(answer.ok) { setCompleting(false); setSummary(''); onDone(answer as BoardAnswer); return; }
  setSaid(c(answer.error==='cardMoveWaits'?'cwActionWaits':answer.error==='cardMoveRefused'?'cwActionRefused':'cwActionFailed'));
  if(answer.error==='cardNotFound') onDone({});
 };
 // Specify and Decompose run the Engine's model, which can take a while: the button says so and the others wait.
 const triage=async(action:'specify'|'decompose')=>{
  if(busy||triaging) return;
  setTriaging(action); setTriaged(null); setSaid('');
  let answer:Response|null=null;
  try { answer=await fetch(`/api/board/card/triage?${boardQuery(company)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card:card.id,action})}); } catch { answer=null; }
  const body=await answer?.json().catch(()=>null) as Triaged|null;
  setTriaging(null);
  if(answer?.ok&&body?.done) {
   const name=body.title??'';
   setTriaged({ok:true,text:action==='specify'?name?c('cwSpecifiedAs',name):c('cwSpecified'):(body.children??0)>0?c('cwDecomposedInto',body.children):name?c('cwDecomposedOneAs',name):c('cwDecomposedOne')});
   onDone(body); return;
  }
  if(answer?.ok&&body?.declined) { setTriaged({ok:false,text:c('cwTriageDeclined',body.reason||c('cwTriageNoReason'))}); onDone(body); return; }
  setTriaged({ok:false,text:body?.error==='cardNotTriage'?c('cwTriageNotTriage'):c('cwActionFailed')});
  if(body?.error==='cardNotFound') onDone({});
 };
 const complete=()=>{
  if(!summary.trim()) { setEmpty(true); return; }
  void act({column:'done',summary});
 };
 const button=(key:string,label:ReactNode,disabled:boolean,act:()=>void)=><button key={key} type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy||!!triaging||disabled} onClick={act}>{label}</button>;
 if(card.archived) return null;
 return <div className="cw-actions" role="group" aria-label={c('cwActions')}>
  <div className="cw-actions__row">
   {column==='triage'&&button('specify',<><ShellIcon name="spark"/><span>{triaging==='specify'?c('cwSpecifying'):c('cwSpecify')}</span></>,false,()=>void triage('specify'))}
   {column==='triage'&&button('decompose',<><ShellIcon name="branch"/><span>{triaging==='decompose'?c('cwDecomposing'):c('cwDecompose')}</span></>,false,()=>void triage('decompose'))}
   {button('triage',<><span aria-hidden="true">{c('cwArrow')}</span> {columnName('triage')}</>,column==='triage',()=>void act({column:'triage'}))}
   {button('ready',<><span aria-hidden="true">{c('cwArrow')}</span> {columnName('ready')}</>,column==='ready',()=>void act({column:'ready'}))}
   {button('block',<><ShellIcon name="stop"/><span>{c('cwBlock')}</span></>,!['running','ready'].includes(column),()=>void act({column:'blocked'}))}
   {button('unblock',<><ShellIcon name="play"/><span>{c('cwUnblock')}</span></>,column!=='blocked',()=>void act({column:'ready'}))}
   {button('complete',<><ShellIcon name="check"/><span>{c('cwComplete')}</span></>,!['running','ready','blocked'].includes(column),()=>{ setSaid(''); setCompleting(!completing); })}
   {onArchive&&button('archive',<><ShellIcon name="archive"/><span>{c('cwArchive')}</span></>,false,onArchive)}
  </div>
  {completing&&column!=='review'&&<div className="cw-complete">
   <label className="sr-only" htmlFor="cw-complete">{c('cwCompleteSummary')}</label>
   <textarea className="set-input set-textarea" id="cw-complete" rows={3} dir="auto" value={summary} maxLength={20000} placeholder={c('cwCompleteHint')}
    aria-describedby="cw-complete-err" aria-invalid={empty||undefined} onChange={event=>{ setSummary(event.target.value); if(event.target.value.trim()) setEmpty(false); }}/>
   <p className="cw-said" id="cw-complete-hint">{c('cwCompleteStored')}</p>
   <span className="set-err" id="cw-complete-err" hidden={!empty}>{c('cwCompleteRequired')}</span>
   <div className="cw-edit-row">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setCompleting(false); setEmpty(false); setSummary(''); }}>{c('cwCancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={complete}>{c('cwCompleteSend')}</button>
   </div>
  </div>}
  {triaged&&<p className={`cw-said${triaged.ok?'':' is-bad'}`} role={triaged.ok?'status':'alert'}>{triaged.text}</p>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </div>;
}
