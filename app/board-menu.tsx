'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { MoreMenuItems, useMoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { moveCard } from '@/app/card-move';
import { runTriage, statusActs, useWindowText } from '@/app/card-window-actions';
import { useBulkText } from '@/app/board-bulk';
import { useDeleteText } from '@/app/board-delete';
import { bulkLimit } from '@/lib/task-id.mjs';
import { toast } from '@/app/toast';
import type { BoardCard, BoardColumn } from '@/app/board-read';
import './archive-confirm.css';
import './board-bulk.css';

// The Kanban board's right-click menu (#2535, spec #2531; ADR 0053): a second door to acts the board already has, never
// one of its own. A right-click, and Shift+F10 or the menu key on a focused Task, open at the pointer, through the one
// opener (app/more-menu.tsx), the acts of the Task window that the person may do (→ Triage, → Ready, Block, Unblock,
// Complete, Archive, Specify and Decompose in Triage, and Delete for an Administrator or a Manager, whose board passes
// `remove`). On a Task that is part of the selection it opens the bulk bar's acts instead. Each act is the window's or the bar's own: a single Task's move is
// written as the window writes it (the same line on the Task's Activity log), a selection's is the bar's one call, Archive
// and Delete ask where they ask there, and Complete asks for its summary as they do. A Viewer has no menu, so the browser's
// stays. A finger's long press on a Task is the drag's, so the menu has no long press (app/more-menu.tsx: longPress).
type Accept=(answer:{cards?:unknown,main?:{id:string,name:string}|null,lines?:unknown,columns?:unknown,manual?:unknown})=>void;
type Menu={company:string,writer:boolean,cards:BoardCard[],selected:ReadonlySet<string>,columnName:(column:string)=>string,
 workflow:{columns?:BoardColumn[],manual?:Record<string,string[]>}|null,onBoard:Accept,reread:()=>void,
 /** The acts on one Task, as the Task window has them. */
 one:{archive:(id:string)=>void,remove?:(id:string)=>void},
 /** The acts on the selection, as the bulk bar has them. */
 bar:{busy:boolean,move:(to:string)=>void,/** Completes the Tasks the person was asked about, whatever the selection is by now; answers whether it was taken. */complete:(ids:string[],summary:string)=>Promise<boolean>,archive:()=>void,remove?:()=>void}};

export default function TaskMenu({company,writer,cards,selected,columnName,workflow,onBoard,reread,one,bar}:Menu) {
 const {t}=useI18n(); const b=useBulkText(); const c=useWindowText(); const d=useDeleteText();
 const {open,box,pop,close,keys,of}=useMoreMenu({area:writer?'.board-view':undefined,row:'#board-cols .kcard[data-card]',longPress:false});
 const [completing,setCompleting]=useState<{ids:string[],many:boolean}|null>(null);
 // The Tasks whose Specify or Decompose is still with the Engine's model: like the window's, their acts wait and none is asked twice.
 const [triaging,setTriaging]=useState<ReadonlySet<string>>(new Set()); const running=useRef(new Set<string>());
 const card=cards.find(found=>found.id===of?.dataset.card);
 const many=!!card&&selected.has(card.id);
 const move=(task:BoardCard,to:string,summary?:string)=>moveCard({company,card:task.id,from:task.column,to,t,columnName,workflow,onBoard,fromWindow:true,summary});
 const triage=async(task:BoardCard,action:'specify'|'decompose')=>{
  if(running.current.has(task.id)) return;
  running.current.add(task.id); setTriaging(new Set(running.current));
  toast(c(action==='specify'?'cwSpecifying':'cwDecomposing'),{icon:'spark'});
  const {body,say,changed,gone}=await runTriage(company,task.id,action,c);
  running.current.delete(task.id); setTriaging(new Set(running.current));
  if(changed&&body) onBoard(body); else if(gone) reread();
  toast(say.text,{icon:say.ok?'check':'x'});
 };
 // The bar's own fields are where a priority and an Agent are given: the menu takes the keyboard there.
 const toBar=(selector:string)=>()=>document.querySelector<HTMLElement>(selector)?.focus();
 let items:MoreMenuItem[]=[]; let label='';
 if(card&&many) {
  const stuck=bar.busy||selected.size>bulkLimit;
  label=t('taskMenuMany',selected.size);
  items=[
   {key:'todo',icon:'todo',label:b('bulkTo',columnName('todo')),off:stuck,run:()=>bar.move('todo')},
   {key:'ready',icon:'todoNow',label:b('bulkTo',columnName('ready')),off:stuck,run:()=>bar.move('ready')},
   {key:'block',icon:'stop',label:b('bulkBlock'),off:stuck,run:()=>bar.move('blocked')},
   {key:'unblock',icon:'play',label:b('bulkUnblock'),off:stuck,run:()=>bar.move('ready')},
   {key:'complete',icon:'check',label:b('bulkComplete'),off:stuck,run:()=>setCompleting({ids:[...selected],many:true})},
   {key:'archive',icon:'archive',label:b('bulkArchive'),off:stuck,run:bar.archive},
   {key:'priority',icon:'sort',label:t('taskMenuPriority'),apart:true,off:stuck,run:toBar('.bbar__num')},
   {key:'agent',icon:'user',label:t('taskMenuAgent'),off:stuck,run:toBar('.bbar__select')},
   ...bar.remove?[{key:'delete',icon:'trash' as const,label:d('deleteAction'),apart:true,danger:true,off:stuck,run:bar.remove}]:[],
  ];
 } else if(card) {
  const on=statusActs(card.column);
  label=t('taskMenu',card.title);
  const wait=triaging.has(card.id);
  items=[
   ...card.column==='triage'?[
    {key:'specify',icon:'spark' as const,label:c('cwSpecify'),off:wait,run:()=>void triage(card,'specify')},
    {key:'decompose',icon:'branch' as const,label:c('cwDecompose'),off:wait,run:()=>void triage(card,'decompose')},
   ]:[],
   {key:'triage',icon:'todo',label:`${c('cwArrow')} ${columnName('triage')}`,off:wait||!on.triage,run:()=>void move(card,'triage')},
   {key:'ready',icon:'todoNow',label:`${c('cwArrow')} ${columnName('ready')}`,off:wait||!on.ready,run:()=>void move(card,'ready')},
   {key:'block',icon:'stop',label:c('cwBlock'),off:wait||!on.block,run:()=>void move(card,'blocked')},
   {key:'unblock',icon:'play',label:c('cwUnblock'),off:wait||!on.unblock,run:()=>void move(card,'ready')},
   {key:'complete',icon:'check',label:c('cwComplete'),off:wait||!on.complete,run:()=>setCompleting({ids:[card.id],many:false})},
   {key:'archive',icon:'archive',label:c('cwArchive'),off:wait,run:()=>one.archive(card.id)},
   ...one.remove?[{key:'delete',icon:'trash' as const,label:d('deleteTask'),apart:true,danger:true,off:wait,run:()=>one.remove?.(card.id)}]:[],
  ];
 }
 return <>
  <div ref={box} className="board-menu">
   {open&&card&&<div ref={pop} className="menu more-menu__pop" role="menu" aria-label={label} onKeyDown={keys}><MoreMenuItems items={items} close={close}/></div>}
  </div>
  {completing&&<CompleteDialog many={completing.many} count={completing.ids.length} cancel={()=>setCompleting(null)}
   send={async summary=>{
    if(completing.many) return bar.complete(completing.ids,summary);
    const task=cards.find(found=>found.id===completing.ids[0]);
    return task?move(task,'done',summary):false; }}/>}
 </>;
}

// Complete asks for what the Task finished with, which the Engine keeps as its result (the window's and the bar's own
// words); an empty summary is refused where it is written.
function CompleteDialog({many,count,send,cancel}:{many:boolean,count:number,send:(summary:string)=>Promise<boolean>,cancel:()=>void}) {
 const b=useBulkText(); const c=useWindowText(); const {t}=useI18n();
 const say=many?b:c; const key=(bulk:string,one:string)=>many?bulk:one;
 const box=useRef<HTMLDialogElement>(null);
 const [summary,setSummary]=useState(''); const [empty,setEmpty]=useState(false); const [busy,setBusy]=useState(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const heading=many?t('taskMenuMany',count):c('cwComplete');
 // The summary stays in its field until the write is taken, so a refusal can be tried again without typing it twice, as in the window.
 const go=async()=>{ if(busy) return; if(!summary.trim()) { setEmpty(true); return; } setBusy(true); const taken=await send(summary.trim()); setBusy(false); if(taken) box.current?.close(); };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="tm-title" onClose={cancel}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="tm-title">{heading}</h2></div></header>
   <div className="modal__body">
    <label className="sr-only" htmlFor="tm-summary">{say(key('bulkCompleteSummary','cwCompleteSummary'))}</label>
    <textarea id="tm-summary" className="set-input set-textarea" rows={3} dir="auto" autoFocus value={summary} maxLength={20000} placeholder={say(key('bulkCompleteHint','cwCompleteHint'))}
     aria-describedby="tm-err" aria-invalid={empty||undefined} onChange={event=>{ setSummary(event.target.value); if(event.target.value.trim()) setEmpty(false); }}/>
    <p className="bbar__hint">{say(key('bulkCompleteStored','cwCompleteStored'))}</p>
    <span className="set-err" id="tm-err" hidden={!empty}>{say(key('bulkCompleteRequired','cwCompleteRequired'))}</span>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{say(key('bulkCancel','cwCancel'))}</button>
    <button type="button" className="btn btn--primary" disabled={busy} onClick={()=>void go()}>{say(key('bulkCompleteSend','cwCompleteSend'))}</button></footer>
  </div>
 </dialog>;
}
