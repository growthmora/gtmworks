'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { AgentFace } from '@/components/agent-face';
import type { Chat } from './recent-chats';
import { RowStands } from './conversation-row';

// The whole of a Conversation's row (#4435; the approved drawing, prototype/chats-list): its whole title, its Agent's face and
// name, how it stands and the Agent's last words, all from the list's own read. Beside a computer's panel it is a card that
// opens on a row the pointer rests on or the keyboard is on; on a phone it is the head of the row's sheet
// (app/conversation-sheet.tsx).
export function ChatFacts({chat,agent,person,now,id}:{chat:Chat,agent?:string,person?:string,now:Date,id:string}) {
 const theirs=!!chat.owner&&!!person&&chat.owner!==person;
 return <div className="thread-facts">
  <p className="thread-facts__t" id={`${id}-title`} dir="auto">{chat.title}</p>
  <p className="thread-facts__by"><span className="thread-facts__who">{chat.agent&&<AgentFace agent={chat.agent} size={20}/>}<span><bdi id={`${id}-agent`}>{agent}</bdi>{theirs&&chat.ownerName&&<> · <bdi>{chat.ownerName}</bdi></>}</span></span>
   <RowStands chat={chat} person={person} now={now}/></p>
  {chat.last&&<p className="thread-facts__last" id={`${id}-last`} dir="auto">{chat.last}</p>}
 </div>;
}

/** What a row's link and its buttons are given, so the card knows where the pointer and the keyboard are. */
export type RowDoors={onPointerEnter:(event:PointerEvent<HTMLElement>)=>void,onPointerLeave:(event:PointerEvent<HTMLElement>)=>void,onPointerDown:()=>void,
 onFocus:(event:FocusEvent<HTMLElement>)=>void,onBlur:(event:FocusEvent<HTMLElement>)=>void};
type Shown={of:string,row:HTMLElement,keyed:boolean};
// The pointer rests this long before the first card; the next row's comes at once while one shows or has only just left.
const restFor=400, warmFor=300;
// One card for the whole panel, whichever of its lists the row is in: the close of the one that shows.
// `cold`: it was closed by a press, a scroll or Escape, so the next one waits its whole time.
let showing:(()=>void)|null=null; let leftAt=-Infinity; let cold=false; let resting:ReturnType<typeof setTimeout>|undefined;
const wide=()=>window.matchMedia('(min-width: 768px)').matches;
const rowOf=(element:HTMLElement)=>element.closest<HTMLElement>('.thread-row');
// The pointer or the focus went to another part of the same row.
const within=({currentTarget,relatedTarget}:{currentTarget:HTMLElement,relatedTarget:EventTarget|null})=>relatedTarget instanceof Node&&!!rowOf(currentTarget)?.contains(relatedTarget);

/** The card of the row that is rested on. `held`: a row's menu is open, which the card gives way to. */
export function useRowCard(held:boolean) {
 const id=useId(); const [shown,setShown]=useState<Shown|null>(null);
 const close=useCallback(()=>{ clearTimeout(resting); setShown(null); },[]);
 useEffect(()=>close,[close]);
 const open=(next:Shown)=>{ clearTimeout(resting); if(showing!==close) showing?.(); setShown(next); };
 const doors=(of:string):RowDoors=>({
  onPointerEnter:event=>{
   const row=rowOf(event.currentTarget);
   if(event.pointerType==='touch'||event.buttons||!row||!wide()||within(event)) return;
   clearTimeout(resting);
   if(showing||performance.now()-leftAt<warmFor) open({of,row,keyed:false});
   else resting=setTimeout(()=>{ if(row.isConnected) open({of,row,keyed:false}); },restFor);
  },
  onPointerLeave:event=>{ if(!within(event)) close(); },
  // A press goes on to what it opens: the card is out of its way until the pointer comes back.
  onPointerDown:()=>{ cold=true; close(); },
  onFocus:event=>{ const row=rowOf(event.currentTarget); if(row&&wide()&&!within(event)&&event.target.matches(':focus-visible')) open({of,row,keyed:true}); },
  onBlur:event=>{ if(!within(event)) close(); },
 });
 return {id,shown:held?null:shown,doors,close};
}

/** The card itself, beside the panel and level with its row; it takes neither the pointer nor the focus. It closes as the list
 * under its row scrolls (the scroll that brings the keyboard's row into view only moves it), on Escape and as its row goes. */
export function RowCard({chat,agent,person,now,id,row,keyed,close}:{chat:Chat,agent?:string,person?:string,now:Date,close:()=>void,id:string}&Omit<Shown,'of'>) {
 const card=useRef<HTMLDivElement>(null);
 const place=useCallback(()=>{
  const element=card.current; if(!element) return;
  const at=row.getBoundingClientRect(), panel=(row.closest('.sidebar')??row).getBoundingClientRect();
  element.style.left=`${Math.round(panel.right+8)}px`;
  element.style.top=`${Math.round(Math.max(8,Math.min(at.top,window.innerHeight-element.offsetHeight-8)))}px`;
 },[row]);
 useLayoutEffect(place);
 useEffect(()=>{ if(!row.isConnected) close(); });
 useEffect(()=>{ showing=close; cold=false; return ()=>{ if(showing===close) showing=null; leftAt=cold?-Infinity:performance.now(); cold=false; }; },[close]);
 useEffect(()=>{
  const since=performance.now();
  const key=(event:KeyboardEvent)=>{ if(event.key==='Escape') { cold=true; close(); } };
  const scroll=(event:Event)=>{
   if(!(event.target instanceof Node)||!event.target.contains(row)) return;
   if(keyed&&performance.now()-since<warmFor) place(); else { cold=true; close(); }
  };
  document.addEventListener('keydown',key,true); window.addEventListener('scroll',scroll,true); window.addEventListener('resize',close);
  return ()=>{ document.removeEventListener('keydown',key,true); window.removeEventListener('scroll',scroll,true); window.removeEventListener('resize',close); };
 },[row,keyed,place,close]);
 return createPortal(<div className="gw" style={{display:'contents'}}><div ref={card} className="thread-card" role="tooltip"><ChatFacts chat={chat} agent={agent} person={person} now={now} id={id}/></div></div>,document.body);
}
