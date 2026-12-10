'use client';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { isTaskId } from '@/lib/task-id.mjs';
import { columnText } from '@/lib/board-columns.mjs';
import { boardQuery, useBoard, useWaitingCards } from '@/app/board-read';
import { CardWindow } from '@/app/card-window';
import { useArchive } from '@/app/board-archive';
import type { WaitingItem } from '@/lib/approval-queue';
import { WaitingRows, type WaitingPeople } from './waiting-rows';
import '@/app/board.css';

// "Waiting on you" (/approvals; ADR 0013, ADR 0050, #2154): its own page, never the board's first column. It lists the
// reader's waiting rows: the Tasks of the Company's Engine board that wait on them (worked out from the board read in
// the browser, #841), each opening over this page, and their other rows, newest first, as waiting_list returns them. A
// row that is decided where it waits (a key) carries its own buttons; any other opens its chat. A decision made in a
// Task's window comes back here, and a failure in words above the list.
export default function Waiting({company,slug,writer,reviewer,me,items,people,message}:{company:string,slug:string,writer:boolean,reviewer:boolean,me:string,items:WaitingItem[],people:WaitingPeople,message?:string}) {
 const {t,language}=useI18n();
 const read=useBoard(company);
 const cards=useWaitingCards(company);
 const workflow={columns:read.board?.columns??[],manual:read.board?.manual??{},archived:'archived'};
 const columnName=(column:string)=>columnText(workflow,column,t,language==='ar');
 const accept=(answer:{cards?:unknown,main?:import('@/app/board-read').Board['main'],lines?:unknown,columns?:unknown,manual?:unknown})=>{
  if(Array.isArray(answer.cards)) read.accept({cards:answer.cards as import('@/app/board-read').BoardCard[],main:answer.main??null,
   ...Array.isArray(answer.lines)?{lines:answer.lines as import('@/app/board-read').BoardLine[]}:{},...Array.isArray(answer.columns)?{columns:answer.columns as import('@/app/board-read').BoardColumn[]}:{},
   ...answer.manual&&typeof answer.manual==='object'?{manual:answer.manual as Record<string,string[]>}:{}});
 };
 // A Task opens over this page at its own address, which reloads and is a link to share (#835); closing it puts the
 // address back, as the board's own window does.
 const opened=useSearchParams().get('card'); const open=isTaskId(opened)?opened:null;
 const base=`/c/${slug}/approvals`;
 const cardHref=(id:string)=>`${base}?card=${encodeURIComponent(id)}`;
 const steps=useRef(0);
 useEffect(()=>{ const moved=()=>{ steps.current=new URLSearchParams(location.search).has('card')?Math.max(0,steps.current-1):0; };
  window.addEventListener('popstate',moved); return ()=>window.removeEventListener('popstate',moved); },[]);
 const showCard=(id:string)=>{ history.pushState(null,'',cardHref(id)); steps.current+=1; };
 const closeCard=()=>{ const id=open;
  if(steps.current>0) { history.go(-steps.current); steps.current=0; } else history.replaceState(null,'',base);
  if(id) requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"] a`)?.focus()); };
 const archiving=useArchive({company,cards:read.board?.cards??[],onBoard:accept,onChange:()=>{}});
 const waiting=(cards?.length??0)>0||items.length>0;
 return <div className="work-root"><div className="board-view waiting-view" role="region" aria-label={t('waitingOnYou')}>
  <h1 className="board-h1">{t('waitingOnYou')}</h1>
  {message&&<p role="alert" className="work-error">{message}</p>}
  {!cards&&read.state==='reading'&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {read.state==='failed'&&<p role="status" className="board-status">{t('waitingRefreshFailed')}</p>}
  {waiting&&<div className="waiting-list"><WaitingRows items={items} cards={cards??[]} columnName={columnName} people={people} cardHref={cardHref}/></div>}
  {!waiting&&read.state!=='reading'&&<div className="board-bare" role="note"><p>{t('nothingWaitingOnYou')}</p></div>}
  {archiving.left}
  {open&&<CardWindow key={company} company={company} id={open} me={me} seen={read.board?.cards.find(card=>card.id===open)??null} writer={writer} reviewer={reviewer}
   board={read.board?.cards??[]} lines={read.board?.lines??[]} columns={workflow.columns} manual={workflow.manual} cardHref={cardHref}
   fileHref={(card,file)=>`/c/${slug}/files/board/${encodeURIComponent(card)}/${encodeURIComponent(file)}?${boardQuery(company)}`} showCard={showCard} onBoard={accept}
   archive={writer?(id,done)=>void archiving.archive([id],{done}):undefined} restore={writer?id=>archiving.restore([id]):undefined} onClose={closeCard}/>}
  {archiving.confirm}
 </div></div>;
}
