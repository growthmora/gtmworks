'use client';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import { useConversationText } from '@/app/conversation/text';
import { queueActs, type Place, type Queue, type Queued } from '@/app/conversation/queue-store';

// The queue panel above the box (#1500; design-reference-conversation: 3-steer-queue-shelf.html, the queue panel and
// NOTES.md "Queue"). Collapsed it is one line, "N queued" and the next message; expanded, a numbered row for each message
// in sending order. A row's words open in place (its preview); Edit and Delete show on the row, and its ⋯ menu holds Send
// next, Edit and Delete. Delete asks nothing: the row's place says so, with Undo, for six seconds (PROPOSALS 13). After
// Stop the head says Paused, with Resume (PROPOSALS 14). While a reply waits to be continued (a rate limit's retry, #1493)
// a message is held, not started in the gap: "N held", "Sends when <Agent> finishes this reply".
// A message whose hand-off may have reached the Engine, its answer lost, is marked "Maybe sent" and waits for its person.
// "Steer with this" (design q8) sends a row into the running Turn as a steer (#1499); offered only while the Agent works.
// Where each part of the Conversation lives: docs/conversation-code.md.
const undoFor=6000;
// `steer` (#1499): while a Turn runs that takes a steer, a queued message can leave the line and go into it.
export type QueuePanelActs={edit:(entry:Queued)=>void,sendNow:(entry:Queued)=>void,resume:()=>void,steer?:(entry:Queued)=>void};
export function QueuePanel({queue,change,busy,held,agent,editing,acts}:{queue:Queue,change:(act:(queue:Queue)=>Queue)=>Queue,busy:boolean,held:boolean,agent:string,editing:string|null,acts:QueuePanelActs}) {
 const {c}=useConversationText();
 const [open,setOpen]=useState(false);
 const [preview,setPreview]=useState<string|null>(null);
 const [menu,setMenu]=useState<string|null>(null);
 const [undo,setUndo]=useState<{entry:Queued,at:number,place:Place,next:boolean,paused:boolean}|null>(null);
 const menuRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{ if(!undo) return; const timer=setTimeout(()=>setUndo(null),undoFor); return ()=>clearTimeout(timer); },[undo]);
 // The menu closes on a press outside it, and its first choice takes the keyboard as it opens.
 useEffect(()=>{
  if(!menu) return;
  menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
  const outside=(event:PointerEvent)=>{ if(!menuRef.current?.parentElement?.contains(event.target as Node)) setMenu(null); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[menu]);
 // A message on its way to the Engine is no longer drawn here: the thread draws it as sent.
 const entries=queue.entries.filter(each=>!each.handing); const count=entries.length;
 if(!count&&!undo) return null;
 const remove=(entry:Queued)=>{
  const at=entries.indexOf(entry);
  setMenu(null); setUndo({entry,at,place:queueActs.placeOf(queue,entry.id),next:queue.next===entry.id,paused:queue.paused});
  change(now=>queueActs.remove(now,entry.id));
 };
 const undoLine=undo&&<li key="undo" className="qundo" role="status"><span className="qundo__t">{c('queueDeleted')}</span>
  <button type="button" className="link-btn link-btn--strong" onClick={()=>{ change(now=>queueActs.restore(now,undo.entry,undo.place,{next:undo.next,paused:undo.paused})); setUndo(null); }}><ShellIcon name="sendBackLtr"/>{c('queueUndo')}</button></li>;
 if(!count) return <div className="strip"><section className="queue queue--solo" aria-label={c('queuePanel')}><ul className="queue__list">{undoLine}</ul></section></div>;
 const listId='queue-list';
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
  const at=items.indexOf(document.activeElement as HTMLElement);
  if(event.key==='Escape') { event.preventDefault(); const id=menu; setMenu(null); document.querySelector<HTMLElement>(`[data-queue-more="${id}"]`)?.focus(); }
  else if(event.key==='ArrowDown'||event.key==='ArrowUp') { event.preventDefault(); items[(at+(event.key==='ArrowDown'?1:items.length-1))%items.length]?.focus(); }
 };
 const canSteer=busy&&!!acts.steer;
 const sendNext=(entry:Queued)=>{
  // The message being edited in the box goes once it is saved, with its new words.
  if(editing===entry.id) return;
  setMenu(null);
  // While a Turn runs it goes right after it; with none running (the queue paused after Stop) it goes now, alone.
  if(busy) change(now=>queueActs.first(now,entry.id)); else acts.sendNow(entry);
 };
 const rows=entries.map((entry,index)=>{
  const number=index+1; const editingThis=editing===entry.id; const opened=preview===entry.id;
  // A message the Engine may have already (queue-store.ts, `doubt`) waits for its person: Send next or Delete.
  const tag=editingThis?<span className="tag">{c('queueEditing')}</span>:entry.doubt?<span className="tag" title={c('queueMaybeSentLine',agent)}>{c('queueMaybeSent')}</span>:held?<span className="tag"><ShellIcon name="pause"/>{c('queueHeld')}</span>:queue.next===entry.id?<span className="tag tag--ink">{c('queueNext')}</span>:null;
  return <li key={entry.id} className={`qrow${editingThis?' is-editing':''}`} style={{'--i':index} as CSSProperties} data-queued={entry.id}>
   <span className="qrow__n" aria-hidden="true">{number}</span>
   <button type="button" className="qrow__body" aria-expanded={opened} aria-label={c('queueRow',number,entry.text)} onClick={()=>setPreview(opened?null:entry.id)}><span className={`qrow__text${opened?' is-open':''}`} dir="auto">{entry.text}</span></button>
   {tag}
   <span className="qrow__acts">
    <button type="button" className="ibtn qrow__quick" aria-label={c('queueEditRow',number)} title={c('queueEdit')} disabled={editingThis} onClick={()=>acts.edit(entry)}><ShellIcon name="pencil"/></button>
    <button type="button" className="ibtn qrow__quick" aria-label={c('queueDeleteRow',number)} title={c('queueDelete')} onClick={()=>remove(entry)}><ShellIcon name="trash"/></button>
    <span className="qrow__more"><button type="button" className="ibtn" data-queue-more={entry.id} aria-label={c('queueMore',number)} aria-haspopup="menu" aria-expanded={menu===entry.id} onClick={()=>setMenu(menu===entry.id?null:entry.id)}><ShellIcon name="dots"/></button>
     {menu===entry.id&&<div ref={menuRef} className="menu qmenu" role="menu" aria-label={c('queueMenu',number)} onKeyDown={keys}>
      <button type="button" role="menuitem" className="menu__item" aria-disabled={editingThis||!canSteer||undefined} onClick={()=>{ if(editingThis||!acts.steer||!busy) return; setMenu(null); acts.steer(entry); }}><ShellIcon name="steer"/><span className="menu__t"><span>{c('queueSteer')}</span><span className="menu__d">{canSteer?c('queueSteerNow'):c('queueSteerOnly',agent)}</span></span></button>
      <button type="button" role="menuitem" className="menu__item" aria-disabled={editingThis||undefined} onClick={()=>sendNext(entry)}><ShellIcon name="sendNext"/><span className="menu__t"><span>{c('queueSendNext')}</span><span className="menu__d">{c(busy?'queueSendNextAfter':'queueSendNextNow')}</span></span></button>
      <div className="menu__sep" role="separator"/>
      <button type="button" role="menuitem" className="menu__item" aria-disabled={editingThis||undefined} onClick={()=>{ if(editingThis) return; setMenu(null); acts.edit(entry); }}><ShellIcon name="pencil"/><span className="menu__t"><span>{c('queueEdit')}</span></span></button>
      <button type="button" role="menuitem" className="menu__item is-danger" onClick={()=>remove(entry)}><ShellIcon name="trash"/><span className="menu__t"><span>{c('queueDelete')}</span></span></button>
     </div>}</span>
   </span>
  </li>;
 });
 if(undo&&undoLine) rows.splice(Math.min(undo.at,rows.length),0,undoLine);
 const paused=queue.paused&&!held;
 const label=held?c(...counted('queueHeld',count)):c(...counted('queueCount',count));
 return <div className="strip"><section className={`queue${paused?' is-paused':''}`} aria-label={c('queuePanel')} data-paused={paused||undefined} data-held={held||undefined}>
  <div className="queue__head">
   <button type="button" className="queue__toggle" title={c('queueWhere')} aria-expanded={open} aria-controls={listId} onClick={()=>setOpen(!open)}>
    <ShellIcon name="queue"/><span className="queue__count">{label}</span>
    {paused&&<span className="tag"><ShellIcon name="pause"/>{c('queuePaused')}</span>}
    {open&&!held?<span className="queue__gap"/>:<span className="queue__next" dir="auto">{held?c('queueHeldLine',agent):(entries.find(each=>!each.doubt)??entries[0]).text}</span>}
    <ShellIcon name="chevronDown" className="chev"/>
   </button>
   {paused&&<button type="button" className="sbtn sbtn--primary" onClick={acts.resume}><ShellIcon name="play"/>{c('queueResume')}</button>}
  </div>
  {open&&<ol className="queue__list" id={listId}>{rows}</ol>}
 </section></div>;
}
