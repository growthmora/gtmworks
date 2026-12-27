'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { counted } from '@/lib/i18n.mjs';
import { useConversationText } from '@/app/conversation/text';
import { nextUp, queueActs, type Place, type Queue, type Queued } from '@/app/conversation/queue-store';

// The queue panel above the box (#1500; design-reference-conversation: 3-steer-queue-shelf.html, the queue panel and
// NOTES.md "Queue"). Collapsed it is one line, "N queued" and the next message; expanded, a numbered row for each message
// in sending order. A row's words open in place (its preview); Edit and Delete show on the row, and its ⋯ menu holds Send
// next, Edit and Delete, which a right-click, a long press or Shift+F10 on the row opens too, through the one opener (#2534;
// app/more-menu.tsx, ADR 0053). Delete asks nothing: the row's place says so, with Undo, for six seconds (PROPOSALS 13). After
// Stop the head says Paused, with Resume (PROPOSALS 14); one written since, or sent next, goes in its turn, marked Next. While a reply waits to be continued (a rate limit's retry, #1493)
// a message is held, not started in the gap: "N held", "Sends when <Agent> finishes this reply".
// A message whose hand-off may have reached the Engine, its answer lost, is marked "Maybe sent" and waits for its person.
// "Steer with this" (design q8) sends a row into the running Turn as a steer (#1499); offered only while the Agent works.
// Where each part of the Conversation lives: docs/conversation-code.md.
const undoFor=6000;
// `steer` (#1499): while a Turn runs that takes a steer, a queued message can leave the line and go into it.
export type QueuePanelActs={edit?:(entry:Queued)=>void,sendNow:(entry:Queued)=>void,resume:()=>void,steer?:(entry:Queued)=>void};
export function QueuePanel({queue,change,busy,held,agent,editing,acts}:{queue:Queue,change:(act:(queue:Queue)=>Queue)=>Queue,busy:boolean,held:boolean,agent:string,editing:string|null,acts:QueuePanelActs}) {
 const {c}=useConversationText();
 const [open,setOpen]=useState(false);
 const [preview,setPreview]=useState<string|null>(null);
 const [undo,setUndo]=useState<{entry:Queued,at:number,place:Place,next:boolean,paused:boolean}|null>(null);
 useEffect(()=>{ if(!undo) return; const timer=setTimeout(()=>setUndo(null),undoFor); return ()=>clearTimeout(timer); },[undo]);
 // A message on its way to the Engine is no longer drawn here: the thread draws it as sent.
 const entries=queue.entries.filter(each=>!each.handing); const count=entries.length;
 if(!count&&!undo) return null;
 const remove=(entry:Queued)=>{
  const at=entries.indexOf(entry);
  setUndo({entry,at,place:queueActs.placeOf(queue,entry.id),next:queue.next===entry.id,paused:queue.paused});
  change(now=>queueActs.remove(now,entry.id));
 };
 const undoLine=undo&&<li key="undo" className="qundo" role="status"><span className="qundo__t">{c('queueDeleted')}</span>
  <button type="button" className="link-btn link-btn--strong" onClick={()=>{ change(now=>queueActs.restore(now,undo.entry,undo.place,{next:undo.next,paused:undo.paused})); setUndo(null); }}><ShellIcon name="sendBackLtr"/>{c('queueUndo')}</button></li>;
 if(!count) return <div className="strip"><section className="queue queue--solo" aria-label={c('queuePanel')}><ul className="queue__list">{undoLine}</ul></section></div>;
 const listId='queue-list';
 // A button's words never go into the Turn that runs as the person's own (#4565): they wait for a Turn of their own.
 const canSteer=(entry:Queued)=>busy&&!!acts.steer&&!entry.pressed;
 const sendNext=(entry:Queued)=>{
  // The message being edited in the box goes once it is saved, with its new words.
  if(editing===entry.id) return;
  // While a Turn runs it goes right after it; with none running (the queue paused after Stop) it goes now, alone.
  if(busy) change(now=>queueActs.first(now,entry.id)); else acts.sendNow(entry);
 };
 // The row's ⋯ menu, which its right-click opens as well (one menu, two doors). Steer with this is shown while the Agent
 // works and chosen only then; the message being edited in the box takes none of Steer, Send next and Edit.
 const rowMenu=(entry:Queued):MoreMenuItem[]=>{
  const editingThis=editing===entry.id;
  return [
   {key:'steer',icon:'steer',label:c('queueSteer'),note:canSteer(entry)||entry.pressed?undefined:c('queueSteerOnly',agent),off:editingThis||!canSteer(entry),run:()=>acts.steer?.(entry)},
   {key:'send-next',icon:'sendNext',label:c('queueSendNext'),note:busy?undefined:c('queueSendNextNow'),off:editingThis,run:()=>sendNext(entry)},
   {key:'edit',icon:'pencil',label:c('queueEdit'),off:editingThis||!acts.edit,apart:true,run:()=>acts.edit?.(entry)},
   {key:'delete',icon:'trash',label:c('queueDelete'),danger:true,run:()=>remove(entry)},
  ];
 };
 const paused=queue.paused&&!held;
 const next=nextUp({...queue,entries}); const past=paused&&!!next;
 const rows=entries.map((entry,index)=>{
  const number=index+1; const editingThis=editing===entry.id; const opened=preview===entry.id;
  // A message the Engine may have already (queue-store.ts, `doubt`) waits for its person: Send next or Delete.
  const tag=editingThis?<span className="tag">{c('queueEditing')}</span>:entry.doubt?<span className="tag" title={c('queueMaybeSentLine',agent)}>{c('queueMaybeSent')}</span>:held?<span className="tag"><ShellIcon name="pause"/>{c('queueHeld')}</span>:queue.next===entry.id||past&&next.id===entry.id?<span className="tag tag--ink">{c('queueNext')}</span>:null;
  return <li key={entry.id} className={`qrow${editingThis?' is-editing':''}`} style={{'--i':index} as CSSProperties} data-queued={entry.id}>
   <span className="qrow__n" aria-hidden="true">{number}</span>
   <button type="button" className="qrow__body" aria-expanded={opened} aria-label={c('queueRow',number,entry.text)} onClick={()=>setPreview(opened?null:entry.id)}><span className={`qrow__text${opened?' is-open':''}`} dir="auto">{entry.text}</span></button>
   {tag}
   <span className="qrow__acts">
    <button type="button" className="ibtn qrow__quick" aria-label={c('queueEditRow',number)} title={c('queueEdit')} disabled={editingThis||!acts.edit} onClick={()=>acts.edit?.(entry)}><ShellIcon name="pencil"/></button>
    <button type="button" className="ibtn qrow__quick" aria-label={c('queueDeleteRow',number)} title={c('queueDelete')} onClick={()=>remove(entry)}><ShellIcon name="trash"/></button>
    <MoreMenu className="qrow__more" popClass="qmenu" look="ibtn" area=".qrow" label={c('queueMore',number)} menuLabel={c('queueMenu',number)} items={rowMenu(entry)}/>
   </span>
  </li>;
 });
 if(undo&&undoLine) rows.splice(Math.min(undo.at,rows.length),0,undoLine);
 // Only messages that may have been sent are left: none goes on its own, so the closed panel says so too (#4175).
 const maybe=!held&&entries.every(each=>each.doubt);
 const label=held?c(...counted('queueHeld',count)):c(...counted('queueCount',count));
 return <div className="strip"><section className={`queue${paused?' is-paused':''}`} aria-label={c('queuePanel')} data-paused={paused||undefined} data-held={held||undefined}>
  <div className="queue__head">
   <button type="button" className="queue__toggle" title={c('queueWhere')} aria-expanded={open} aria-controls={listId} onClick={()=>setOpen(!open)}>
    <ShellIcon name="queue"/><span className="queue__count">{label}</span>
    {paused&&<span className="tag"><ShellIcon name="pause"/>{c('queuePaused')}</span>}
    {maybe&&<span className="tag" title={c('queueMaybeSentLine',agent)}>{c('queueMaybeSent')}</span>}
    {past&&!open&&<span className="tag tag--ink">{c('queueNext')}</span>}
    {open&&!held?<span className="queue__gap"/>:<span className="queue__next" dir="auto">{held?c('queueHeldLine',agent):(next??entries.find(each=>!each.doubt)??entries[0]).text}</span>}
    <ShellIcon name="chevronDown" className="chev"/>
   </button>
   {paused&&<button type="button" className="sbtn sbtn--primary" onClick={acts.resume}><ShellIcon name="play"/>{c('queueResume')}</button>}
  </div>
  {open&&<ol className="queue__list" id={listId}>{rows}</ol>}
 </section></div>;
}
