'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { useWaitingCount } from './approvals-count-pill';
import { addon, noteFace, noteHref, noteWhen, noteWords, notesRead, onNotesRead, usePlanNotes, type Note, type NoteWords } from './plan-notes';
import type { DoneItem } from '@/lib/approval-queue';
import { endSaid } from '@/lib/agent-questions/words.mjs';
import { locale } from '@/lib/i18n.mjs';
import { toast } from './toast';
import { yearSaid } from '@/lib/work-date.mjs';
import { useDrawnNow } from '@/lib/hydrated';
import { useZone } from '@/app/agent-made';
import { useTabName } from '@/app/tab-name';
import { SettingsReadAgain } from './settings-read-again';

// Inbox (#3706; design-reference-layout #/inbox, app/r8-roles.js "per-person Inbox", app/r9-ui.js "Inbox's head counts
// what it lists"): its own context panel, Waiting on you, Mentions, Board updates and Done, each with the count of what
// is in it; a head that says what is there ("Waiting on you · 4 waiting · 1 mention", or "Inbox · 1 mention" when
// nothing waits); and Mark all as read. Everything in it is the person's own: what waits on them (approval_queue, the
// Tasks that wait on them), their own Plan board notifications (app/plan-notes), and the items they decided (#3997).
export type InboxView='waiting'|'mentions'|'updates'|'done';
// Mentions and Board updates are the Plan board's: without it, Inbox shows what waits or Done, as the page does.
const viewOf=(asked:string|null,plan:boolean):InboxView=>asked==='done'?'done':plan&&(asked==='mentions'||asked==='updates')?asked:'waiting';
const isUpdate=(note:Note)=>note.kind!=='mentioned';

/** The person's unread mentions and board updates, while the Company has the Plan board; null while reading or without it.
 * The mentions are read as their own kind, a page of them: a full page says there are at least that many (`more`), and
 * the board updates are then not counted, since the unread count is of every kind (CodeRabbit on #3726). */
function useUnreadNotes(slug:string,plan:boolean) {
 const {held,reread}=usePlanNotes(slug,'mentions',true,plan);
 useEffect(()=>onNotesRead(reread),[reread]);
 if(!held) return null;
 const mentions=held.notes.length;
 return {mentions,more:held.more,updates:held.more?undefined:held.unread-mentions,unread:held.unread};
}
/** How many items Done has, or, with `more`, at least has. */
type DoneCount={count:number,more:boolean};
/** A count as the panel and the head show it: "50+" past a full page. */
const shownCount=(count:number,more:boolean)=>more?`${count}+`:String(count);

/** Swaps the Chats panel for Inbox's own while Inbox is open. */
export function PlacePanel({inbox,children}:{inbox:ReactNode,children:ReactNode}) {
 const pathname=usePathname();
 return inbox&&/^\/c\/[^/]+\/approvals\/?$/.test(pathname)?inbox:children;
}

export function InboxPanel({slug,company,plan,drawnCount,drawnDone}:{slug:string,company:string,plan:boolean,drawnCount?:number,drawnDone?:DoneCount}) {
 const {t}=useI18n(); const view=viewOf(useSearchParams().get('view'),plan);
 const waiting=useWaitingCount(company,drawnCount); const notes=useUnreadNotes(slug,plan);
 const entry=(to:InboxView,name:string,count:number|string|undefined,wait=false)=><Link key={to} className="sb-item inbox-entry" href={to==='waiting'?`/c/${slug}/approvals`:`/c/${slug}/approvals?view=${to}`}
  aria-current={view===to?'page':undefined}><span className="od-fill">{t(name)}</span>{!!count&&count!=='0'&&<span className={`inbox-count num${wait?' is-wait':''}`}>{count}</span>}</Link>;
 return <>
  <div className="ctx-head"><h2 className="ctx-title">{t('inbox')}</h2></div>
  <nav className="sb-scroll nav inbox-nav" aria-label={t('inbox')}>
   <div className="sb-nav">
    {entry('waiting','waitingOnYou',waiting,true)}
    {plan&&entry('mentions','inboxMentions',notes?shownCount(notes.mentions,notes.more):undefined)}
    {plan&&entry('updates','inboxBoardUpdates',notes?.updates)}
    {entry('done','inboxDone',drawnDone&&shownCount(drawnDone.count,drawnDone.more))}
   </div>
  </nav>
 </>;
}

/** What Inbox's head says: what waits, then the unread mentions; "Inbox" with the mentions when nothing waits. */
function inboxTitle(t:(name:string,...values:string[])=>string,waiting:number,mentions:number,more:boolean):{title:string,said:string} {
 const mentioned=mentions?t(...counted('inboxMentionCount',mentions,shownCount(mentions,more)) as [string,...string[]]):'';
 if(waiting) return {title:t('waitingOnYou'),said:[t(...counted('inboxWaitingCount',waiting) as [string,...string[]]),mentioned].filter(Boolean).join(' · ')};
 return {title:mentioned?`${t('inbox')} · ${mentioned}`:t('inbox'),said:''};
}

/** `drawn`: the waiting items the page drew from the server, so the head says Waiting on you with the page's first content,
 * before the board's Tasks that wait on the person are read (ADR 0030); the count with them follows. `doneDrawn`: the
 * items of Done the page drew. */
export function InboxHead({slug,company,plan,drawn,doneDrawn}:{slug:string,company:string,plan:boolean,drawn:number,doneDrawn?:DoneCount}) {
 const {t}=useI18n(); const view=viewOf(useSearchParams().get('view'),plan);
 const waiting=useWaitingCount(company,drawn)??drawn; const notes=useUnreadNotes(slug,plan);
 const doneSaid=doneDrawn?.count?t(...counted('inboxDoneCount',doneDrawn.count,shownCount(doneDrawn.count,doneDrawn.more)) as [string,...string[]]):'';
 const {title,said}=view==='waiting'?inboxTitle(t,waiting,notes?.mentions??0,!!notes?.more)
  :view==='done'?{title:t('inboxDone'),said:doneSaid}:{title:t(view==='mentions'?'inboxMentions':'inboxBoardUpdates'),said:''};
 useTabName(said?`${title} · ${said}`:title);
 return <div className="heading m-0 min-w-0 inbox-head"><h1 className="page-title">{title}</h1>{said&&<span className="inbox-pill">{said}</span>}</div>;
}

/** Done (#3997): the items this person decided, newest decision first, read from waiting_items' resolved rows, and the questions Agents
 * left them that ended (#5559), each with how. */
export function InboxDone({items,failed=false}:{items:DoneItem[],failed?:boolean}) {
 const {t}=useI18n();
 // UTC and hidden until hydrated, then the reader's own zone, as ReaderTime (app/agent-made useZone).
 const zone=useZone(); const now=new Date(useDrawnNow());
 const when=(at:string)=>new Date(at).toLocaleString(locale,{day:'numeric',month:'short',...yearSaid(at,zone,now),hour:'numeric',minute:'2-digit',timeZone:zone});
 return <div className="inbox-list" role="region" aria-label={t('inboxDone')}>
  {failed&&<p role="alert" className="board-status"><span>{t('inboxDoneFailed')}</span> <SettingsReadAgain/></p>}
  {!failed&&!items.length&&<div className="board-bare" role="note"><p>{t('inboxNoDone')}</p></div>}
  {!failed&&items.map(item=><article key={`${item.kind}:${item.id}`} className="inbox-card inbox-card--done" data-kind={item.kind}>
   <div className="inbox-card__body">
    <p className="inbox-card__t"><bdi dir="auto">{item.title}</bdi>{item.body&&<> <span className="inbox-card__sub" dir="auto">{item.body}</span></>}</p>
    {item.question&&<p className="inbox-card__sub" dir="auto">{endSaid(item.question)}</p>}
    {item.asked_by&&<p className="inbox-card__sub"><bdi dir="auto">{item.asked_by}</bdi></p>}
   </div>
   <time className="inbox-card__at" dateTime={item.resolved_at} data-utc={zone}>{when(item.resolved_at)}</time>
  </article>)}
 </div>;
}

/** Mark all as read: every one of the person's Plan board notifications, theirs alone (the Add-on marks only the asker's). */
export function InboxMarkAll({slug,plan}:{slug:string,plan:boolean}) {
 const {t}=useI18n(); const notes=useUnreadNotes(slug,plan);
 if(!plan||!notes?.unread) return null;
 return <button type="button" className="btn btn--secondary btn--sm inbox-mark" title={t('inboxMarkAll')} onClick={()=>{
  void addon(slug,'POST','notifications/read',{}).then(()=>{ notesRead(); toast(t('inboxAllMarked')); },()=>{ toast(t('inboxNotesFailed'),{icon:'x'}); notesRead(); });
 }}><ShellIcon name="check"/><span>{t('inboxMarkAll')}</span></button>;
}

/** Mentions or Board updates: the person's notifications of those kinds, newest first, each opening its card, its board, or the piece in Review content it asks an answer to (#5809). */
export function InboxNotes({slug,plan,view}:{slug:string,plan:string,view:Exclude<InboxView,'waiting'|'done'>}) {
 const {t}=useI18n();
 const {held,reread,next}=usePlanNotes(slug,view==='mentions'?'mentions':'',false);
 const [words,setWords]=useState<NoteWords|null>(null); const [wordsFailed,setWordsFailed]=useState(false);
 const readWords=()=>{ setWordsFailed(false); void noteWords().then(setWords,()=>setWordsFailed(true)); };
 useEffect(()=>{ void noteWords().then(setWords,()=>setWordsFailed(true)); },[]);
 useEffect(()=>onNotesRead(reread),[reread]);
 const shown=held?held.notes.filter(note=>view==='mentions'?!isUpdate(note):isUpdate(note)):null;
 // Board updates are every kind but mentions: pages of mentions alone are read past, so an older update is found before
 // the list says there is none (CodeRabbit on #3726).
 useEffect(()=>{ if(view==='updates'&&held&&held.more&&shown&&!shown.length) queueMicrotask(next); },[view,held,shown,next]);
 const open=(note:Note)=>{ if(!note.read) void addon(slug,'PUT',`notifications/${note.id}`,{read:true}).then(notesRead,notesRead); };
 return <div className="inbox-list" role="region" aria-label={t(view==='mentions'?'inboxMentions':'inboxBoardUpdates')} aria-busy={held===null||(!words&&!wordsFailed)}>
  {(held===false||wordsFailed)&&<p role="alert" className="board-status">{t('inboxNotesFailed')} <button type="button" className="link-btn" onClick={()=>{ if(wordsFailed) readWords(); if(held===false) reread(); }}>{t('tryAgain')}</button></p>}
  {shown&&words&&!shown.length&&!(held&&held.more)&&<div className="board-bare" role="note"><p>{t(view==='mentions'?'inboxNoMentions':'inboxNoUpdates')}</p></div>}
  {shown&&words&&shown.map(note=><article key={note.id} className={`inbox-card${note.read?'':' is-unread'}`}>
   <span className="bell-note__face" aria-hidden="true">{noteFace(note)}</span>
   <div className="inbox-card__body">
    <p className="inbox-card__t">{words.said(note)}</p>
    <p className="inbox-card__sub"><bdi dir="auto">{note.board.name}</bdi></p>
    <div className="inbox-card__acts"><Link className="btn btn--secondary btn--sm" href={noteHref(slug,plan,note)} onClick={()=>open(note)}>{t(note.kind==='contentSubmitted'?'inboxOpenReview':note.card?'inboxOpenCard':'inboxOpenBoard')}</Link></div>
   </div>
   <time className="inbox-card__at" dateTime={note.at}>{noteWhen(note.at,t)}</time>
  </article>)}
  {held&&held.more&&words&&<p className="inbox-more"><button type="button" className="btn btn--secondary btn--sm" onClick={next}>{t('bellMore')}</button></p>}
 </div>;
}
