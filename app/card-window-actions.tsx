'use client';
import { useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { changeCard } from './card-move';
import type { BoardAnswer } from './card-window';
import './card-window.css';

// The Task window's acts (spec #2118, #2158): Hermes's own action row, → triage, → ready, Block, Unblock, Complete and
// Archive, each calling the Engine's own move (app/api/board/card/edit, the archive route). A button is disabled where
// Hermes disables it for the Task's status; Complete opens its summary, which the Engine keeps as the Task's result. A
// Viewer gets no row and the server refuses each write; an archived Task is read only.
type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:BoardAnswer)=>void;

export function StatusActions({company,card,c,columnName,onDone,onArchive}:{company:string;card:CompanyCard;c:Say;columnName:(column:string)=>string;onDone:Done;onArchive?:()=>void}) {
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
 const complete=()=>{
  if(!summary.trim()) { setEmpty(true); return; }
  void act({column:'done',summary});
 };
 const button=(key:string,label:ReactNode,disabled:boolean,act:()=>void)=><button key={key} type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy||disabled} onClick={act}>{label}</button>;
 if(card.archived) return null;
 return <div className="cw-actions" role="group" aria-label={c('cwActions')}>
  <div className="cw-actions__row">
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
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </div>;
}
