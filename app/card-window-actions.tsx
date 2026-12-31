'use client';
import { useState, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import en from '@/lib/messages/card-window.en.json';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { agentGoesOn, changeCard, type ChangeAnswer } from './card-move';
import { undoSeen, undoTarget } from '@/lib/board-columns.mjs';
import { saveKey } from '@/lib/save-key';
import { toast } from './toast';
import type { BoardAnswer } from './card-window';
import { boardChoice, boardQuery } from './board-read';
import './card-window.css';

// The Task window's acts (spec #2118, #2158): Hermes's own action row, → triage, → ready, Block, Unblock, Complete and
// Archive, each calling the Engine's own move (app/api/board/card/edit, the archive route). A button is disabled where
// Hermes disables it for the Task's status; Complete opens an optional note (where the work went, a post's link), which the
// Engine keeps as the Task's result and its completion summary, shown in the Activity (#2984). On a
// Task in Triage the row starts with Specify and Decompose (#2159, app/api/board/card/triage), the Engine's own model
// fleshing the idea out or breaking it up, with the person's name as its author; a model that does not answer well says
// why under the row. A Viewer gets no row and the server refuses each write; an archived Task is read only.
// Each act is told with Undo (#3705): a move asks for the column the Task left (undoTarget), Specify puts the title, the
// description and Triage back, Decompose archives the Tasks it made and puts the Task back in Triage. Undo first reads the
// Task again: one another person or its Agent has changed since is left as it is, and Undo says so, so it never walks
// over a later write.
type Say=(key:string,...values:unknown[])=>string;
type Done=(answer:BoardAnswer)=>void;

type Triaged=BoardAnswer&{done?:boolean,declined?:boolean,title?:string|null,children?:number,reason?:string,error?:string};

/** The words of the Task window (its own catalogue, which the board already loads for the window). */
export function useWindowText():Say {
  const text:Record<string,string>=en;
 return (key,...values)=>(text[key]??key).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
}

/**
 * Specify or Decompose, as the Task window asks them (app/api/board/card/triage): the Engine's model runs, which can take a
 * while. The answer says what to show (`say`) and the body the route returned; the board is the caller's to update from
 * `body` when it `changed` something (done or declined), and a Task the Engine no longer has is `gone`.
 */
export async function runTriage(company:string,card:string,action:'specify'|'decompose',c:Say,board=boardChoice(company)):Promise<{body:Triaged|null,say:{ok:boolean,text:string},changed:boolean,gone:boolean}> {
 let answer:Response|null=null;
 try { answer=await fetch(`/api/board/card/triage?${boardQuery(company,board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,card,action})}); } catch { answer=null; }
 const body=await answer?.json().catch(()=>null) as Triaged|null;
 const gone=body?.error==='cardNotFound';
 if(answer?.ok&&body?.done) {
  const name=body.title??'';
  return {body,changed:true,gone,say:{ok:true,text:action==='specify'?name?c('cwSpecifiedAs',name):c('cwSpecified'):(body.children??0)>0?c(body.children===1?'cwDecomposedIntoOne':'cwDecomposedInto',body.children):name?c('cwDecomposedOneAs',name):c('cwDecomposedOne')}};
 }
 if(answer?.ok&&body?.declined) return {body,changed:true,gone,say:{ok:false,text:c('cwTriageDeclined',body.reason||c('cwTriageNoReason'))}};
 return {body,changed:false,gone,say:{ok:false,text:body?.error==='cardNotTriage'?c('cwTriageNotTriage'):c('cwActionFailed')}};
}

/** The words for a move the Task window asked for and was not made, by the route's error. */
export const moveSaid=(error:string|undefined)=>error==='cardMoveWaits'?'cwActionWaits':error==='cardMoveRefused'?'cwActionRefused':error==='cardChanged'?'cwActionStale':'cwActionFailed';

/** Which of the Task window's status acts Hermes leaves enabled for a Task in `column`: Unblock by hand is Ready. */
const statusActs=(column:string)=>({
 triage:column!=='triage',ready:column!=='ready',block:['running','ready'].includes(column),unblock:column==='blocked',complete:['running','ready','blocked'].includes(column),
});

/** The Task as the Engine holds it now, or null when it does not answer. */
async function readNow(company:string,board:string,card:string):Promise<CompanyCard|null> {
 const response=await fetch(`/api/board/card?company=${encodeURIComponent(company)}&card=${encodeURIComponent(card)}&${boardQuery(company,board)}`,{cache:'no-store'}).catch(()=>null);
 const body=await response?.json().catch(()=>null) as {card?:CompanyCard}|null;
 return response?.ok&&body?.card?body.card:null;
}

export function StatusActions({company,board=boardChoice(company),card,c,columnName,onDone,onArchive}:{company:string;board?:string;card:CompanyCard;c:Say;columnName:(column:string)=>string;onDone:Done;onArchive?:()=>void}) {
 const {t}=useI18n();
 // Undo (#3705): runs `back` only while the Task is still as the act left it (`still`), and says how it went.
 const offerUndo=(said:string,still:(now:CompanyCard)=>boolean,back:(now:CompanyCard)=>Promise<boolean>)=>toast(said,{action:{label:t('boardUndo'),undoes:true,run:()=>void (async()=>{
  const now=await readNow(company,board,card.id);
  if(!now||!still(now)) { toast(c('cwUndoChanged'),{icon:'x'}); return; }
  const ok=await back(now);
  toast(ok?c('cwUndone'):t('boardUndoRefused'),ok?undefined:{icon:'x'});
 })()}});
 const moveBack=async(to:string,was:string|null)=>{ const answer=await changeCard(company,card.id,{column:to,...was?{was}:{},fromWindow:true},board); if(answer.ok) onDone(answer as BoardAnswer); return answer.ok; };
 const [triaging,setTriaging]=useState<'specify'|'decompose'|null>(null); const [triaged,setTriaged]=useState<{ok:boolean,text:string}|null>(null);
 const [busy,setBusy]=useState(false); const [completing,setCompleting]=useState(false); const [summary,setSummary]=useState(''); const [said,setSaid]=useState('');
 const column=card.column??''; const enabled=statusActs(column);
 const act=async(change:{column:string,summary?:string})=>{
  if(busy) return;
  setBusy(true); setSaid('');
  const answer=await changeCard(company,card.id,{...change,...column?{was:column}:{},fromWindow:true},board);
  setBusy(false);
  if(answer.ok) {
   setCompleting(false); setSummary(''); onDone(answer as BoardAnswer);
   const landed=landedOf(answer,card.id)??change.column;
   const back=undoTarget(answer.manual?{manual:answer.manual}:null,landed,column);
   // A completion was told the same beside its own field.
   const stillOn=agentGoesOn(column,landed)&&change.summary===undefined?t('boardAgentGoesOn'):'';
   if(back) offerUndo([c('cwMovedTo',columnName(landed)),stillOn].filter(Boolean).join(' '),now=>undoSeen(landed).includes(now.column??''),now=>moveBack(back,now.column));
   else if(stillOn) toast(stillOn);
   return;
  }
  setSaid(c(moveSaid(answer.error)));
  // Gone, or moved since the window drew it: read again, so it is shown as it is.
  if(answer.error==='cardNotFound'||answer.error==='cardChanged') onDone({});
 };
 // Specify and Decompose run the Engine's model, which can take a while: the button says so and the others wait.
 const triage=async(action:'specify'|'decompose')=>{
  if(busy||triaging) return;
  setTriaging(action); setTriaged(null); setSaid('');
  const before={title:card.title,description:card.description,ids:new Set((await boardIds(company,board))??[])};
  const {body,say,changed,gone}=await runTriage(company,card.id,action,c,board);
  setTriaging(null);
  setTriaged(say);
  if(changed&&body) onDone(body); else if(gone) onDone({});
  if(!changed||!body?.done) return;
  if(action==='specify') offerUndo(c('cwSpecifiedShort'),now=>now.column!=='triage'||now.title!==before.title||now.description!==before.description,async now=>{
   const steps:Promise<ChangeAnswer&{ok:boolean}>[]=[];
   if(now.title!==before.title) steps.push(changeCard(company,card.id,{title:before.title,was:now.title},board));
   if(now.description!==before.description) steps.push(changeCard(company,card.id,{description:before.description,was:now.description},board));
   const done=await Promise.all(steps);
   const moved=now.column!=='triage'?await moveBack('triage',now.column):true;
   if(done.length) onDone(done.at(-1) as BoardAnswer);
   return done.every(one=>one.ok)&&moved;
  });
  else {
   // The Tasks Decompose made are the board's Tasks that were not on it before.
   const made=(body.cards??[]).map(one=>one.id).filter(id=>id!==card.id&&!before.ids.has(id));
   const landed=landedOf(body,card.id)??card.column;
   offerUndo(c('cwDecomposedShort'),now=>now.column===landed,async now=>{
    const archived=made.length?await fetch(`/api/board/archive?${boardQuery(company,board)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,cards:made,stop:true})}).then(response=>response.ok,()=>false):true;
    const moved=now.column!=='triage'?await moveBack('triage',now.column):true;
    return archived&&moved;
   });
  }
 };
 const complete=()=>void act({column:'done',summary});
 const button=(key:string,label:ReactNode,disabled:boolean,act:()=>void)=><button key={key} type="button" className="btn btn--secondary btn--sm cw-act" disabled={busy||!!triaging||disabled} onClick={act}>{label}</button>;
 if(card.archived) return null;
 return <div className="cw-actions" role="group" aria-label={c('cwActions')}>
  <div className="cw-actions__row">
   {column==='triage'&&button('specify',<><ShellIcon name="spark"/><span>{triaging==='specify'?c('cwSpecifying'):c('cwSpecify')}</span></>,false,()=>void triage('specify'))}
   {column==='triage'&&button('decompose',<><ShellIcon name="branch"/><span>{triaging==='decompose'?c('cwDecomposing'):c('cwDecompose')}</span></>,false,()=>void triage('decompose'))}
   {button('triage',<><span aria-hidden="true">{c('cwArrow')}</span> {columnName('triage')}</>,!enabled.triage,()=>void act({column:'triage'}))}
   {button('ready',<><span aria-hidden="true">{c('cwArrow')}</span> {columnName('ready')}</>,!enabled.ready,()=>void act({column:'ready'}))}
   {button('block',<><ShellIcon name="stop"/><span>{c('cwBlock')}</span></>,!enabled.block,()=>void act({column:'blocked'}))}
   {button('unblock',<><ShellIcon name="play"/><span>{c('cwUnblock')}</span></>,!enabled.unblock,()=>void act({column:'ready'}))}
   {button('complete',<><ShellIcon name="check"/><span>{c('cwComplete')}</span></>,!enabled.complete,()=>{ setSaid(''); setCompleting(!completing); })}
   {onArchive&&button('archive',<><ShellIcon name="archive"/><span>{c('cwArchive')}</span></>,false,onArchive)}
  </div>
  {completing&&column!=='review'&&<div className="cw-complete">
   {column==='running'&&<p>{t('boardCompleteGoesOn')}</p>}
   <label className="sr-only" htmlFor="cw-complete">{c('cwCompleteSummary')}</label>
   <textarea className="set-input set-textarea" id="cw-complete" data-pasted="markdown" rows={3} dir="auto" value={summary} maxLength={20000} placeholder={c('cwCompleteHint')} onChange={event=>setSummary(event.target.value)} onKeyDown={event=>saveKey(event,()=>{ if(!busy) complete(); })}/>
   <div className="cw-edit-row">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setCompleting(false); setSummary(''); }}>{c('cwCancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={complete}>{c('cwCompleteSend')}</button>
   </div>
  </div>}
  {triaged&&<p className={`cw-said${triaged.ok?'':' is-bad'}`} role={triaged.ok?'status':'alert'}>{triaged.text}</p>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </div>;
}

// Where the board's answer drew the Task after a move.
const landedOf=(answer:ChangeAnswer,id:string)=>(answer.cards as {id:string,column:string}[]|undefined)?.find(one=>one.id===id)?.column;
// The ids of the board's Tasks as the Engine holds them now, so Decompose's Undo knows the Tasks it made.
async function boardIds(company:string,board:string):Promise<string[]|null> {
 const response=await fetch(`/api/board?company=${encodeURIComponent(company)}&${boardQuery(company,board)}`,{cache:'no-store'}).catch(()=>null);
 const body=await response?.json().catch(()=>null) as {cards?:{id:string}[]}|null;
 return Array.isArray(body?.cards)?body.cards.map(one=>one.id):null;
}
