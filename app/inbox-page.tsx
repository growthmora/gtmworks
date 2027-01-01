'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted, locale } from '@/lib/i18n.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { useWaitingCount } from './approvals-count-pill';
import { shownCount, useUnreadNotes, viewOf, type DoneCount, type InboxView } from './inbox';
import { addon, noteFace, noteHref, noteWhen, noteWords, notesRead, onNotesRead, usePlanNotes, type Note, type NoteWords } from './plan-notes';
import type { DoneItem } from '@/lib/approval-queue';
import { endSaid } from '@/lib/agent-questions/words.mjs';
import { SettingsReadAgain } from './settings-read-again';
import { toast } from './toast';
import { yearSaid } from '@/lib/work-date.mjs';
import { useDrawnNow } from '@/lib/hydrated';
import { useZone } from '@/app/agent-made';
import { useTabName } from '@/app/tab-name';

// Inbox's page beside its panel (app/inbox.tsx): its head, what was decided, the notifications, and Mark all as read.
const isUpdate=(note:Note)=>note.kind!=='mentioned';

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
