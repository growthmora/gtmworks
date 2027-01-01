'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { useWaitingCount } from './approvals-count-pill';
import { onNotesRead, usePlanNotes } from './plan-notes';

// Inbox (#3706; design-reference-layout #/inbox, app/r8-roles.js "per-person Inbox", app/r9-ui.js "Inbox's head counts
// what it lists"): its own context panel, Waiting on you, Mentions, Board updates and Done, each with the count of what
// is in it; a head that says what is there ("Waiting on you · 4 waiting · 1 mention", or "Inbox · 1 mention" when
// nothing waits); and Mark all as read. Everything in it is the person's own: what waits on them (approval_queue, the
// Tasks that wait on them), their own Plan board notifications (app/plan-notes), and the items they decided (#3997). This is its panel,
// which the frame of every page holds; its page is app/inbox-page.tsx, which comes with the page (#5792).
export type InboxView='waiting'|'mentions'|'updates'|'done';
// Mentions and Board updates are the Plan board's: without it, Inbox shows what waits or Done, as the page does.
export const viewOf=(asked:string|null,plan:boolean):InboxView=>asked==='done'?'done':plan&&(asked==='mentions'||asked==='updates')?asked:'waiting';

/** The person's unread mentions and board updates, while the Company has the Plan board; null while reading or without it.
 * The mentions are read as their own kind, a page of them: a full page says there are at least that many (`more`), and
 * the board updates are then not counted, since the unread count is of every kind (CodeRabbit on #3726). */
export function useUnreadNotes(slug:string,plan:boolean) {
 const {held,reread}=usePlanNotes(slug,'mentions',true,plan);
 useEffect(()=>onNotesRead(reread),[reread]);
 if(!held) return null;
 const mentions=held.notes.length;
 return {mentions,more:held.more,updates:held.more?undefined:held.unread-mentions,unread:held.unread};
}
/** How many items Done has, or, with `more`, at least has. */
export type DoneCount={count:number,more:boolean};
/** A count as the panel and the head show it: "50+" past a full page. */
export const shownCount=(count:number,more:boolean)=>more?`${count}+`:String(count);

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
