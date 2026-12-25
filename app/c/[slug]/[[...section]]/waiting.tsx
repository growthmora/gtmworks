'use client';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { isTaskId } from '@/lib/task-id.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { opensHere } from '@/lib/opens-here';
import { holdFocus } from '@/lib/held-focus';
import { columnText } from '@/lib/board-columns.mjs';
import { boardQuery, useEveryBoardCards, useWaitingCards, type BoardCard } from '@/app/board-read';
import { CardWindow } from '@/app/card-window';
import { useArchive } from '@/app/board-archive';
import type { WaitingItem } from '@/lib/approval-queue';
import { WaitingRows, type WaitingPeople } from './waiting-rows';
import '@/app/board.css';

const rows=()=>[...document.querySelectorAll<HTMLElement>('.waiting-list a')];
const taskOf=(row:HTMLElement)=>row.closest<HTMLElement>('[data-card]')?.dataset.card;

// "Waiting on you" (/approvals; ADR 0013, ADR 0050, #2154): its own page, never the board's first column. It lists the
// reader's waiting rows: the Tasks of every board of the Company's Engine that wait on them (worked out from the read of
// every board in the browser, #841, #3338), each naming its board and opening on it, and their other rows, newest first,
// as waiting_list returns them. The board this browser chose plays no part: a question on a client's board waits here as
// one on the default board does. A row that is decided where it waits (a key) carries its own buttons; any other opens
// its chat. A decision made in a Task's window comes back here, and a failure in words above the list.
export default function Waiting({company,slug,writer,me,items,people,message,unread=false}:{company:string,slug:string,writer:boolean,me:string,items:WaitingItem[],people:WaitingPeople,message?:string,unread?:boolean}) {
 const {t}=useI18n();
 const every=useEveryBoardCards(company);
 const cards=useWaitingCards(company);
 const workflow={columns:every.columns??[],manual:every.manual??{},archived:'archived'};
 const columnName=(column:string)=>columnText(workflow,column);
 // The Card this page opened, and the board it lives on: the address names it, or the read of every board does. Its
 // window reads and writes that board alone, never the one this browser chose. A board named in the address also picks
 // the Card: two boards may hold Cards with one id (an import keeps them), and the preview must be that board's Card.
 const params=useSearchParams();
 const opened=params.get('card'); const open=isTaskId(opened)?opened:null;
 const namedBoard=boardSlugOf(params.get('board')??'');
 const openCard=open?every.cards?.find(card=>card.id===open&&(!namedBoard||card.board?.slug===namedBoard))??null:null;
 const openBoard=namedBoard??openCard?.board?.slug;
 const onBoard=openBoard?every.cards?.filter(card=>card.board?.slug===openBoard)??[]:[];
 // A Task opens over this page at its own address, which reloads and is a link to share (#835); closing it puts the
 // address back, as the board's own window does.
 const base=`/c/${slug}/approvals`;
 const cardHref=(id:string)=>`${base}?card=${encodeURIComponent(id)}${openBoard?`&board=${encodeURIComponent(openBoard)}`:''}`;
 const tileHref=(card:BoardCard)=>`${base}?card=${encodeURIComponent(card.id)}${card.board?`&board=${encodeURIComponent(card.board.slug)}`:''}`;
 const steps=useRef(0);
 useEffect(()=>{ const moved=()=>{ steps.current=new URLSearchParams(location.search).has('card')?Math.max(0,steps.current-1):0; };
  window.addEventListener('popstate',moved); return ()=>window.removeEventListener('popstate',moved); },[]);
 const show=(href:string)=>{ history.pushState(null,'',href); steps.current+=1; }; const showCard=(id:string)=>show(cardHref(id));
 // Where the row under the keyboard, or of the open Task, stands. Decided, it leaves the list and the keyboard goes to the
 // row that takes its place, so what waits is gone through one after another; an Agent's key, which is no link, stands last.
 const stood=useRef(0);
 const nextRow=useCallback(()=>{ const all=rows(); return all[Math.min(stood.current,all.length-1)]??document.querySelector<HTMLElement>('.waiting-view .board-bare'); },[]);
 useLayoutEffect(()=>{ const at=open?rows().findIndex(row=>taskOf(row)===open):-1; if(at>=0) stood.current=at; });
 const held=useCallback((list:HTMLDivElement|null)=>list?holdFocus(list,nextRow):undefined,[nextRow]);
 const closeCard=()=>{ const id=open;
  if(steps.current>0) { history.go(-steps.current); steps.current=0; } else history.replaceState(null,'',base);
  if(id) requestAnimationFrame(()=>(rows().find(row=>taskOf(row)===id)??nextRow())?.focus()); };
 // A write in the window reads every board again, so the list and the count follow it at once.
 const accept=()=>every.reread();
 const archiving=useArchive({company,cards:onBoard,onBoard:accept,onChange:accept});
 const waiting=(cards?.length??0)>0||items.length>0;
 return <div className="work-root"><div className="board-view waiting-view" role="region" aria-label={t('waitingOnYou')}>
  <h1 className="board-h1">{t('waitingOnYou')}</h1>
  {message&&<p role="alert" className="work-error">{message}</p>}
  {!cards&&every.state==='reading'&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {every.state==='failed'&&<p role="status" className="board-status">{t('waitingRefreshFailed')}</p>}
  {/* A list the server could not read is never told as an empty one (#4231). */}
  {unread&&<p role="alert" className="board-status">{t('waitingUnread')}</p>}
  {waiting&&<div ref={held} className="waiting-list" onFocus={event=>{ const at=rows().indexOf(event.target); stood.current=at<0?Infinity:at; }}><WaitingRows items={items} cards={cards??[]} columnName={columnName} people={people} cardHref={tileHref}
   openCard={(event,card)=>{ if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); show(tileHref(card)); }}/></div>}
  {!waiting&&!unread&&cards!==undefined&&<div className="board-bare" role="note" tabIndex={-1}><p>{t('nothingWaitingOnYou')}</p></div>}
  {archiving.left}
  {open&&<CardWindow key={`${company}:${openBoard??''}`} company={company} cardBoard={openBoard} id={open} me={me} seen={openCard} writer={writer}
   board={onBoard} lines={every.lines??[]} columns={workflow.columns} manual={workflow.manual} cardHref={cardHref}
   fileHref={(card,file)=>`/c/${slug}/files/board/${encodeURIComponent(card)}/${encodeURIComponent(file)}?${boardQuery(company,openBoard)}`} showCard={showCard} onBoard={accept}
   archive={writer?(id,done)=>void archiving.archive([id],{done,board:openBoard}):undefined} restore={writer?id=>archiving.restore([id],{board:openBoard}):undefined} onClose={closeCard}/>}
  {writer&&archiving.confirm}
 </div></div>;
}
