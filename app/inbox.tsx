'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { useWaitingCount } from './approvals-count-pill';
import { addon, noteWhen, noteWords, usePlanNotes, type Note, type NoteWords } from './plan-notes';
import { toast } from './toast';

// Inbox (#3706; design-reference-layout #/inbox, app/r8-roles.js "per-person Inbox", app/r9-ui.js "Inbox's head counts
// what it lists"): its own context panel, Waiting on you, Mentions and Board updates, each with the count of what is in
// it; a head that says what is there ("Waiting on you · 4 waiting · 1 mention", or "Inbox · 1 mention" when nothing
// waits); and Mark all as read. Everything in it is the person's own: what waits on them (approval_queue, the Tasks that
// wait on them) and their own Plan board notifications, which the Add-on answers only to them (app/plan-notes).
export type InboxView='waiting'|'mentions'|'updates';
const viewOf=(asked:string|null):InboxView=>asked==='mentions'||asked==='updates'?asked:'waiting';
const isUpdate=(note:Note)=>note.kind!=='mentioned';

/** The person's unread mentions and board updates, while the Company has the Plan board; null while reading or without it. */
function useUnreadNotes(slug:string,plan:boolean) {
 const {held,reread}=usePlanNotes(slug,'',true,plan);
 useEffect(()=>{
  const again=()=>reread();
  window.addEventListener('inbox:read',again);
  return ()=>window.removeEventListener('inbox:read',again);
 },[reread]);
 if(!held) return null;
 const mentions=held.notes.filter(note=>!isUpdate(note)).length;
 return {mentions,updates:held.unread-mentions,unread:held.unread};
}

/** Swaps the Chats panel for Inbox's own while Inbox is open. */
export function PlacePanel({inbox,children}:{inbox:ReactNode,children:ReactNode}) {
 const pathname=usePathname();
 return inbox&&/^\/c\/[^/]+\/approvals\/?$/.test(pathname)?inbox:children;
}

export function InboxPanel({slug,company,plan,drawnCount}:{slug:string,company:string,plan:boolean,drawnCount?:number}) {
 const {t}=useI18n(); const view=viewOf(useSearchParams().get('view'));
 const waiting=useWaitingCount(company,drawnCount); const notes=useUnreadNotes(slug,plan);
 const entry=(to:InboxView,name:string,count:number|undefined,wait=false)=><Link key={to} className="sb-item inbox-entry" href={to==='waiting'?`/c/${slug}/approvals`:`/c/${slug}/approvals?view=${to}`}
  aria-current={view===to?'page':undefined}><span className="od-fill">{t(name)}</span>{!!count&&<span className={`inbox-count num${wait?' is-wait':''}`}>{count}</span>}</Link>;
 return <>
  <div className="ctx-head"><h2 className="ctx-title">{t('inbox')}</h2></div>
  <nav className="sb-scroll nav inbox-nav" aria-label={t('inbox')}>
   <div className="sb-nav">
    {entry('waiting','waitingOnYou',waiting,true)}
    {plan&&entry('mentions','inboxMentions',notes?.mentions)}
    {plan&&entry('updates','inboxBoardUpdates',notes?.updates)}
   </div>
   <p className="inbox-note"><ShellIcon name="help"/><span>{t('inboxRemovedNote')}</span></p>
   <p className="inbox-note inbox-note--plain">{t('inboxOrangeNote')}</p>
  </nav>
 </>;
}

/** What Inbox's head says: what waits, then the unread mentions; "Inbox" with the mentions when nothing waits. */
function inboxTitle(t:(name:string,...values:string[])=>string,waiting:number,mentions:number):{title:string,said:string} {
 const mentioned=mentions?t(...counted('inboxMentionCount',mentions) as [string,...string[]]):'';
 if(waiting) return {title:t('waitingOnYou'),said:[t(...counted('inboxWaitingCount',waiting) as [string,...string[]]),mentioned].filter(Boolean).join(' · ')};
 return {title:mentioned?`${t('inbox')} · ${mentioned}`:t('inbox'),said:''};
}

export function InboxHead({slug,company,plan}:{slug:string,company:string,plan:boolean}) {
 const {t}=useI18n(); const view=viewOf(useSearchParams().get('view'));
 const waiting=useWaitingCount(company)??0; const notes=useUnreadNotes(slug,plan);
 const {title,said}=view==='waiting'?inboxTitle(t,waiting,notes?.mentions??0):{title:t(view==='mentions'?'inboxMentions':'inboxBoardUpdates'),said:''};
 useEffect(()=>{ document.title=`${title}${said?` · ${said}`:''} · gtmworks`; },[title,said]);
 return <div className="heading m-0 min-w-0 inbox-head"><h1 className="page-title">{title}</h1>{said&&<span className="inbox-pill">{said}</span>}</div>;
}

/** Mark all as read: every one of the person's Plan board notifications, theirs alone (the Add-on marks only the asker's). */
export function InboxMarkAll({slug,plan}:{slug:string,plan:boolean}) {
 const {t}=useI18n(); const notes=useUnreadNotes(slug,plan);
 if(!plan||!notes?.unread) return null;
 return <button type="button" className="btn btn--secondary btn--sm inbox-mark" title={t('inboxMarkAll')} onClick={()=>{
  void addon(slug,'POST','notifications/read',{}).then(()=>{ window.dispatchEvent(new Event('inbox:read')); toast(t('inboxAllMarked')); },()=>toast(t('inboxNotesFailed'),{icon:'x'}));
 }}><ShellIcon name="check"/><span>{t('inboxMarkAll')}</span></button>;
}

/** Mentions or Board updates: the person's notifications of those kinds, newest first, each opening its card. */
export function InboxNotes({slug,plan,view}:{slug:string,plan:string,view:Exclude<InboxView,'waiting'>}) {
 const {t}=useI18n();
 const {held,reread}=usePlanNotes(slug,view==='mentions'?'mentions':'',false);
 const [words,setWords]=useState<NoteWords|null>(null);
 useEffect(()=>{ void noteWords().then(setWords,()=>{}); },[]);
 useEffect(()=>{ window.addEventListener('inbox:read',reread); return ()=>window.removeEventListener('inbox:read',reread); },[reread]);
 const shown=held?held.notes.filter(note=>view==='mentions'?!isUpdate(note):isUpdate(note)):null;
 const open=(note:Note)=>{ if(!note.read) void addon(slug,'PUT',`notifications/${note.id}`,{read:true}).then(()=>window.dispatchEvent(new Event('inbox:read')),()=>{}); };
 return <div className="inbox-list" role="region" aria-label={t(view==='mentions'?'inboxMentions':'inboxBoardUpdates')} aria-busy={held===null||!words}>
  {held===false&&<p role="alert" className="board-status">{t('inboxNotesFailed')}</p>}
  {shown&&words&&!shown.length&&<div className="board-bare" role="note"><p>{t(view==='mentions'?'inboxNoMentions':'inboxNoUpdates')}</p></div>}
  {shown&&words&&shown.map(note=><article key={note.id} className={`inbox-card${note.read?'':' is-unread'}`}>
   <span className="bell-note__face" aria-hidden="true">{(note.actor?.name||'·').slice(0,1).toUpperCase()}</span>
   <div className="inbox-card__body">
    <p className="inbox-card__t">{words.said(note)}</p>
    <p className="inbox-card__sub"><bdi dir="auto">{note.board.name}</bdi></p>
    <div className="inbox-card__acts"><Link className="btn btn--secondary btn--sm" href={`/c/${slug}/${plan}/${note.card?`c/${note.card.id}`:`b/${note.board.id}`}`} onClick={()=>open(note)}>{t(note.card?'inboxOpenCard':'inboxOpenBoard')}</Link></div>
   </div>
   <time className="inbox-card__at" dateTime={note.at}>{noteWhen(note.at,t)}</time>
  </article>)}
 </div>;
}
