'use client';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { isTaskId } from '@/lib/task-id.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { opensHere } from '@/lib/opens-here';
import { holdFocus } from '@/lib/held-focus';
import { columnText } from '@/lib/board-columns.mjs';
import { boardQuery, useBoardChoice, useEveryBoardCards, useWaitingCards, type BoardCard } from '@/app/board-read';
import { CardWindow } from '@/app/card-window';
import { useTaskSteps } from '@/app/task-steps';
import { useArchive } from '@/app/board-archive';
import type { Question } from '@/lib/agent-questions/words.mjs';
import type { WaitingItem } from '@/lib/approval-queue';
import { ChatsLeft } from './chats-left';
import { QuestionCards, useQuestions } from './question-cards';
import { WaitingRows, type WaitingPeople } from './waiting-rows';
import '@/app/board.css';
import { SettingsReadAgain } from '@/app/settings-read-again';

const row='a,[data-question][tabindex]';
const rows=()=>[...document.querySelectorAll<HTMLElement>(`.waiting-list :is(${row})`)];
// What holds the keyboard on a question's card is that card's: its one link stands for it among the rows,
// and the card itself for one with no chat to open (an Outside assistant's, #5561), never an answer a second press would send.
const rowOf=(target:EventTarget&HTMLElement)=>{ const card=target.closest<HTMLElement>('[data-question]'); return rows().indexOf(card?.matches(row)?card:card?.querySelector('a')??target); };
const taskOf=(row:HTMLElement)=>row.closest<HTMLElement>('[data-card]')?.dataset.card;

const none:Question[]=[];

// "Waiting on you" (/approvals; ADR 0013, ADR 0050, #2154): its own page, never the board's first column. It lists the
// reader's waiting rows: the Tasks of every board of the Company's Engine that wait on them (worked out from the read of
// every board in the browser, #841, #3338), each naming its board and opening on it, and their other rows, newest first,
// as waiting_list returns them; above them all, the questions Agents left for the reader (#5559, question-cards.tsx); and under them, apart from what waits, the chats that ended on a question (#5560, chats-left.tsx). The board this browser chose plays no part: a question on a client's board waits here as
// one on the default board does. A row that is decided where it waits (a key) carries its own buttons; any other opens
// its chat. A decision made in a Task's window comes back here, and a failure in words above the list.
export default function Waiting({company,slug,writer,me,items,questions=none,people,message,unread=false}:{company:string,slug:string,writer:boolean,me:string,items:WaitingItem[],questions?:Question[],people:WaitingPeople,message?:string,unread?:boolean}) {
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
 // The board the read named stays the open Task's until it closes: a Task archived from its window leaves that read (#5945).
 // A board named in the address needs no keeping: the address holds it.
 const openKey=`${company}:${open}`;
 const [kept,setKept]=useState<{key:string,board?:string}>({key:openKey});
 const taskBoard=namedBoard??(kept.key===openKey?kept.board:undefined);
 const openCard=open?every.cards?.find(card=>card.id===open&&(!taskBoard||card.board?.slug===taskBoard))??null:null;
 const openBoard=taskBoard??openCard?.board?.slug;
 if(kept.key!==openKey||(!namedBoard&&kept.board!==openBoard)) setKept({key:openKey,board:namedBoard?undefined:openBoard});
 // Until either names it, the window reads the board this browser chose, so it is drawn again only when the Task's board
 // turns out to be another one: a field opened meanwhile stays open when the read says the same board (#5944).
 const chosenBoard=useBoardChoice(company); const windowBoard=openBoard??chosenBoard;
 const onBoard=openBoard?every.cards?.filter(card=>card.board?.slug===openBoard)??[]:[];
 // A Task opens over this page at its own address, which reloads and is a link to share (#835); closing it puts the
 // address back, as the board's own window does.
 const base=`/c/${slug}/approvals`;
 const cardHref=(id:string)=>`${base}?card=${encodeURIComponent(id)}${openBoard?`&board=${encodeURIComponent(openBoard)}`:''}`;
 const tileHref=(card:BoardCard)=>`${base}?card=${encodeURIComponent(card.id)}${card.board?`&board=${encodeURIComponent(card.board.slug)}`:''}`;
 const steps=useTaskSteps(open,base); const show=steps.show; const showCard=(id:string)=>show(cardHref(id));
 // Where the row under the keyboard, or of the open Task, stands. Decided, it leaves the list and the keyboard goes to the
 // row that takes its place, so what waits is gone through one after another; an Agent's key, which is no link, stands last.
 const stood=useRef(0);
 const nextRow=useCallback(()=>{ const all=rows(); return all[Math.min(stood.current,all.length-1)]??document.querySelector<HTMLElement>('.waiting-view .board-bare'); },[]);
 useLayoutEffect(()=>{ const at=open?rows().findIndex(row=>taskOf(row)===open):-1; if(at>=0) stood.current=at; });
 const held=useCallback((list:HTMLDivElement|null)=>list?holdFocus(list,nextRow):undefined,[nextRow]);
 const closeCard=()=>{ const id=open;
  steps.back();
  if(id) requestAnimationFrame(()=>(rows().find(row=>taskOf(row)===id)??nextRow())?.focus()); };
 // A write in the window reads every board again, so the list and the count follow it at once.
 const accept=()=>every.reread();
 const archiving=useArchive({company,cards:onBoard,onBoard:accept,onChange:accept});
 const left=useQuestions(company,questions);
 const waiting=left.questions.length>0||(cards?.length??0)>0||items.some(item=>item.kind!=='agent_question');
 return <div className="work-root"><div className="board-view waiting-view" role="region" aria-label={t('waitingOnYou')}>
  <h1 className="board-h1">{t('waitingOnYou')}</h1>
  {message&&<p role="alert" className="work-error">{message}</p>}
  {!cards&&every.state==='reading'&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {every.state==='failed'&&<p role="status" className="board-status">{t('waitingRefreshFailed')}</p>}
  {/* A list the server could not read is never told as an empty one (#4231). */}
  {unread&&<p role="alert" className="board-status"><span>{t('waitingUnread')}</span> <SettingsReadAgain/></p>}
  {waiting&&<div ref={held} className="waiting-list" onFocus={event=>{ const at=rowOf(event.target); stood.current=at<0?Infinity:at; }}><QuestionCards company={company} slug={slug} me={me} writer={writer} cards={left}/><WaitingRows items={items} cards={cards??[]} columnName={columnName} people={people} cardHref={tileHref}
   openCard={(event,card)=>{ if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); show(tileHref(card)); }}/></div>}
  {!waiting&&!unread&&cards!==undefined&&<div className="board-bare" role="note" tabIndex={-1}><p>{t('nothingWaitingOnYou')}</p></div>}
  <ChatsLeft company={company} slug={slug} me={me}/>
  {archiving.left}
  {open&&<CardWindow key={`${company}:${windowBoard}`} company={company} cardBoard={windowBoard} id={open} me={me} seen={openCard} writer={writer}
   board={onBoard} lines={every.lines??[]} columns={workflow.columns} manual={workflow.manual} cardHref={cardHref}
   fileHref={(card,file)=>`/c/${slug}/files/board/${encodeURIComponent(card)}/${encodeURIComponent(file)}?${boardQuery(company,windowBoard)}`} showCard={showCard} onBoard={accept}
   archive={writer?(id,done)=>void archiving.archive([id],{done,board:windowBoard}):undefined} restore={writer?id=>archiving.restore([id],{board:windowBoard}):undefined} onClose={closeCard}/>}
  {writer&&archiving.confirm}
 </div></div>;
}
