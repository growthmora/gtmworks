'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { MoreMenuItems, useMoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { moveCard } from '@/app/card-move';
import { runTriage, useWindowText } from '@/app/card-window-actions';
import { handMoves } from '@/lib/board-columns.mjs';
import { writeClipboard } from '@/lib/clipboard';
import { useBulkText } from '@/app/board-bulk';
import { useDeleteText } from '@/app/board-delete';
import { toast } from '@/app/toast';
import { cardAddress } from '@/lib/card-address.mjs';
import { useHandOver } from '@/lib/hand-over-ask';
import { boxBeside } from '@/app/beside-board';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import { saveKey } from '@/lib/save-key';
import { boardChoice, type BoardCard, type BoardColumn } from '@/app/board-read';
import './archive-confirm.css';
import './board-bulk.css';

// The Kanban board's right-click menu (#2535, spec #2531; ADR 0053): a second door to acts the board already has, never
// one of its own. A right-click, and Shift+F10 or the menu key on a focused Task, open at the pointer, through the one
// opener (app/more-menu.tsx), Open, Select and the acts of the Task window that the person may do: Specify and Decompose in
// Triage, every move the Engine's workflow takes by hand from the Task's column and no other (#4908, handMoves), Archive, a
// copy of the Task's id, Hand to an Agent (#5150), and Delete for an Administrator or a Manager, whose board passes `remove`. On a Task that is part of the selection it opens the bulk bar's acts instead. Each act is the window's or the bar's own: a single Task's move is
// written as the window writes it (the same line on the Task's Activity log), a selection's is the bar's one call, Archive
// and Delete ask where they ask there, and Complete asks for its summary as they do. A Viewer has no menu, so the browser's
// stays. A finger's long press on a Task is the drag's, so the menu has no long press (app/more-menu.tsx: longPress).
type Accept=(answer:{cards?:unknown,main?:{id:string,name:string}|null,lines?:unknown,columns?:unknown,manual?:unknown})=>void;
type Menu={company:string,writer:boolean,cards:BoardCard[],selected:ReadonlySet<string>,columnName:(column:string)=>string,
 workflow:{columns:BoardColumn[],manual:Record<string,string[]>,archived:string}|null,onBoard:Accept,reread:()=>void,
 /** The acts on one Task, as the Task window has them, with what a press on it and on its box do. */
 one:{open:(id:string)=>void,select:(id:string)=>void,archive:(id:string)=>void,remove?:(id:string)=>void},
 /** The acts on the selection, as the bulk bar has them. */
 bar:{busy:boolean,move:(to:string)=>void,/** Completes the Tasks the person was asked about, whatever the selection is by now; answers whether it was taken. */complete:(ids:string[],summary:string)=>Promise<boolean>,archive:()=>void,remove?:()=>void}};

/** A Task as it is handed to an Agent (#5150): its title and description, and its address on the board it is on. */
export function taskHanded(company:string,card:{id:string,title:string,description?:string|null},board=boardChoice(company)) {
 return {kind:'task' as const,name:card.title,words:[card.title,card.description?.trim()].filter(Boolean).join('\n\n'),href:(slug:string)=>cardAddress(slug,card.id,board==='default'?undefined:board)};
}
/** A Task as a message carries it (#5173); the message box knows the board's own name. */
export const taskCarried=(company:string,{id,title}:{id:string,title:string},board=boardChoice(company)):BoardCarried=>({board:{kind:'kanban',id:board,name:''},thing:{id,words:title}});
/** "Add to the message", while a chat's box beside the board takes Tasks. */
export function toMessage(t:(key:string)=>string,things:()=>BoardCarried[]) {
 return boxBeside()?[{key:'message',icon:'chat' as const,label:t('carriedAdd'),run:()=>boxBeside()?.box.add(things())}]:[];
}
/** The mark of a move by hand. */
const moveIcon=(to:string,act:'block'|'complete'|'unblock'|'move')=>act==='block'?'stop' as const:act==='complete'?'check' as const:act==='unblock'?'play' as const:to==='ready'?'todoNow' as const:to==='scheduled'?'clock' as const:to==='review'?'needsReview' as const:'todo' as const;

export default function TaskMenu({company,writer,cards,selected,columnName,workflow,onBoard,reread,one,bar}:Menu) {
 const {t}=useI18n(); const b=useBulkText(); const c=useWindowText(); const d=useDeleteText(); const handOver=useHandOver();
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
 // The moves the Engine takes by hand, each with its name, its mark and what it does; Complete asks for its summary first.
 const movesOf=(columns:string[],words:{to:(column:string)=>string,block:string,unblock:string,complete:string},off:boolean,go:(to:string)=>void,complete:()=>void):MoreMenuItem[]=>handMoves(workflow,columns)
  .map(({to,act},at)=>({key:`to-${to}`,icon:moveIcon(to,act),label:act==='move'?words.to(to):words[act],off,apart:at===0,run:act==='complete'?complete:()=>go(to)}));
 if(card&&many) {
  const stuck=bar.busy;
  label=t('taskMenuMany',selected.size);
  items=[
   ...movesOf(cards.filter(one=>selected.has(one.id)).map(one=>one.column),{to:column=>b('bulkTo',columnName(column)),block:b('bulkBlock'),unblock:b('bulkUnblock'),complete:b('bulkComplete')},stuck,bar.move,()=>setCompleting({ids:[...selected],many:true})),
   {key:'archive',icon:'archive',label:b('bulkArchive'),off:stuck,run:bar.archive},
   {key:'priority',icon:'sort',label:t('taskMenuPriority'),apart:true,off:stuck,run:toBar('.bbar__num')},
   {key:'agent',icon:'user',label:t('taskMenuAgent'),off:stuck,run:toBar('.bbar__select')},
   ...toMessage(t,()=>cards.filter(one=>selected.has(one.id)).map(one=>taskCarried(company,one))),
   ...bar.remove?[{key:'delete',icon:'trash' as const,label:d('deleteAction'),apart:true,danger:true,off:stuck,run:bar.remove}]:[],
  ];
 } else if(card) {
  label=t('taskMenu',card.title);
  const wait=triaging.has(card.id);
  items=[
   {key:'open',icon:'open',label:t('taskMenuOpen'),run:()=>one.open(card.id)},
   {key:'select',icon:'multiSel',label:t('taskMenuSelect'),run:()=>one.select(card.id)},
   ...card.column==='triage'?[
    {key:'specify',icon:'spark' as const,apart:true,label:c('cwSpecify'),off:wait,run:()=>void triage(card,'specify')},
    {key:'decompose',icon:'branch' as const,label:c('cwDecompose'),off:wait,run:()=>void triage(card,'decompose')},
   ]:[],
   ...movesOf([card.column],{to:column=>`${c('cwArrow')} ${columnName(column)}`,block:c('cwBlock'),unblock:c('cwUnblock'),complete:c('cwComplete')},wait,to=>void move(card,to),()=>setCompleting({ids:[card.id],many:false})),
   {key:'archive',icon:'archive',label:c('cwArchive'),off:wait,apart:true,run:()=>one.archive(card.id)},
   {key:'copy',icon:'copy',label:c('cwCopyId'),run:()=>void writeClipboard(card.id).then(done=>toast(c(done?'cwCopied':'cwNotCopied'),done?undefined:{icon:'x'}))},
   ...handOver?[{key:'hand',icon:'hand' as const,label:t('handOver'),run:()=>handOver(taskHanded(company,card))}]:[],
   ...toMessage(t,()=>[taskCarried(company,card)]),
   ...one.remove?[{key:'delete',icon:'trash' as const,label:d('deleteTask'),apart:true,danger:true,off:wait,run:()=>one.remove?.(card.id)}]:[],
  ];
 }
 return <>
  <div ref={box} className="board-menu">
   {open&&card&&<div ref={pop} className="menu more-menu__pop" role="menu" aria-label={label} onKeyDown={keys}><MoreMenuItems items={items} close={close}/></div>}
  </div>
  {completing&&<CompleteDialog many={completing.many} count={completing.ids.length} cancel={()=>setCompleting(null)}
   working={cards.filter(card=>completing.ids.includes(card.id)&&card.column==='running').length}
   send={async summary=>{
    if(completing.many) return bar.complete(completing.ids,summary);
    const task=cards.find(found=>found.id===completing.ids[0]);
    return task?move(task,'done',summary):false; }}/>}
 </>;
}

// Complete asks for an optional note of what the Task finished with, which the Engine keeps as its result (the window's
// and the bar's own words); with none, the person's own line is the Engine's evidence (#2984).
function CompleteDialog({many,count,working,send,cancel}:{many:boolean,count:number,working:number,send:(summary:string)=>Promise<boolean>,cancel:()=>void}) {
 const b=useBulkText(); const c=useWindowText(); const {t}=useI18n();
 const say=many?b:c; const key=(bulk:string,one:string)=>many?bulk:one;
 const box=useRef<HTMLDialogElement>(null);
 const [summary,setSummary]=useState(''); const [busy,setBusy]=useState(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const heading=many?t('taskMenuMany',count):c('cwComplete');
 // The summary stays in its field until the write is taken, so a refusal can be tried again without typing it twice, as in the window.
 const go=async()=>{ if(busy) return; setBusy(true); const taken=await send(summary.trim()); setBusy(false); if(taken) box.current?.close(); };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="tm-title" onClose={cancel}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="tm-title">{heading}</h2></div></header>
   <div className="modal__body">
    {working>0&&<p>{count===1?t('boardCompleteGoesOn'):working===1?t('boardCompleteOneGoesOn'):t('boardCompleteSomeGoOn',working)}</p>}
    <label className="sr-only" htmlFor="tm-summary">{say(key('bulkCompleteSummary','cwCompleteSummary'))}</label>
    <textarea id="tm-summary" data-pasted="markdown" className="set-input set-textarea" rows={3} dir="auto" autoFocus value={summary} maxLength={20000} placeholder={say(key('bulkCompleteHint','cwCompleteHint'))} onChange={event=>setSummary(event.target.value)} onKeyDown={event=>saveKey(event,()=>void go())}/>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{say(key('bulkCancel','cwCancel'))}</button>
    <button type="button" className="btn btn--primary" disabled={busy} onClick={()=>void go()}>{say(key('bulkCompleteSend','cwCompleteSend'))}</button></footer>
  </div>
 </dialog>;
}
