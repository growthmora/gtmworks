'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import type { OpenedBoard } from '@/app/artifact-area';
import { drawnBeside } from '@/app/beside-board';
import { useRoom } from '@/app/artifact-pane';
import { useDetailsPlace } from '@/app/details-panel';
import { markHolder } from '@/app/holder-mark';
import { PanelEdge } from '@/app/panel-edge';
import { useReads } from '@/app/settled';
import { OpenBoard } from '@/app/c/[slug]/work/whiteboards/open-board';
import { sizesToldLate } from '@/lib/client-errors';
import { boardTab } from '@/lib/chat-tabs.mjs';
import type { Answer } from '@/lib/whiteboards/doc.mjs';

// A whiteboard beside the chat (#5051), where a page the Agent made opens (app/artifact-pane.tsx): the board itself, live, as on its own
// page, so what the Agent draws arrives while the person writes to it, and they may move its nodes meanwhile. It is
// never over the chat: made too narrow for both, it closes, and its card opens the board's own page.
type Read=Answer&{person:string};
export default function BoardPane({what,from,close,c}:{what:OpenedBoard,from:RefObject<HTMLElement|null>,close:()=>void,c:(key:string,...values:unknown[])=>string}) {
 const {board,company,slug,node}=what; const room=useRoom(from); const over=room?.over; const takePlace=useDetailsPlace(); const closeButton=useRef<HTMLButtonElement>(null);
 const [reads]=useReads(); const [read,setRead]=useState<Read|'closed'|'failed'|null>(null);
 const ask=useCallback(()=>reads.ask(signal=>fetch(`/api/whiteboards/${board}?company=${encodeURIComponent(company)}`,{cache:'no-store',signal})
  .then(async response=>response.ok?await response.json() as Read:response.status===404||response.status===403?'closed' as const:null),setRead,{failed:()=>setRead('failed')}),[board,company,reads]);
 useEffect(()=>ask(),[ask]);
 // The chat's messages carry it while it is open and read (#5173).
 const shown=!!read&&typeof read==='object'&&!!room&&!over;
 useEffect(()=>shown?drawnBeside(boardTab({kind:'whiteboard',id:board})):undefined,[shown,board]);
 // The canvas library draws from inside the browser's own telling of a size, and React draws the chat's waiting line with it, so
 // the browser tells the chat's new size a frame later and says so.
 useEffect(()=>sizesToldLate(),[]);
 // The chat makes room beside itself (app/conversation/turn-cards.css), said before the effect below scrolls to the card.
 const beside=room&&!over?room.at:null;
 useLayoutEffect(()=>markHolder(beside,'.convo','data-made'),[beside]);
 useLayoutEffect(()=>{
  if(over===undefined) return; if(over) { close(); return; }
  closeButton.current?.focus({preventScroll:true}); from.current?.scrollIntoView({block:'nearest'}); return takePlace(close);
 },[over,close,from,takePlace]);
 if(!room||over) return null;
 return createPortal(<aside id="made" className="made made--board" aria-label={c('boardKind')} tabIndex={-1}>
  <header className="made__head"><div className="made__titles"><h2 className="made__t">{c('boardKind')}</h2></div>
   <div className="made__acts">
    <Link className="circle-btn" href={`/c/${slug}/work/whiteboards/${board}`} aria-label={c('boardOpenPage')} title={c('boardOpenPage')}><ShellIcon name="external"/></Link>
    <button ref={closeButton} type="button" className="circle-btn" aria-label={c('artifactClose')} title={c('artifactClose')} onClick={close}><ShellIcon name="x"/></button></div></header>
  <div className="made__body" data-kind="whiteboard">{read===null?<p className="made__note" role="status">{c('boardReading')}</p>
   :read==='closed'?<p className="made__note" role="status">{c('boardClosed')}</p>
   :read==='failed'?<p className="made__note" role="alert">{c('boardFailed')} <button type="button" className="link-btn" onClick={()=>{ setRead(null); ask(); }}>{c('boardAgain')}</button></p>
   :<OpenBoard company={company} slug={slug} person={read.person} first={read} back={null} node={node} gone={()=>setRead('closed')}/>}</div>
  <PanelEdge part="beside" controls="made"/>
 </aside>,room.at);
}
