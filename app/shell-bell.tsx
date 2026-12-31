'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { later } from '@/lib/later';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { refreshPush } from '@/addons/plan-board/public/page/push-client.js';
import { BellMention, useTeamChatMentions, type TeamChatMention } from './shell-mentions';
import { BellAlerts, BellNoDevice, useCompanyAlerts, type CompanyAlert } from './shell-alerts';
import { toast } from './toast';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { opensHere } from '@/lib/opens-here';
import { openOnBoard } from '@/lib/plan-board-open';
import { addon, noteFace, noteHref, noteWords, noteWhen as when, notesRead, onNotesRead, pageSize, type Note, type NoteWords as Words } from './plan-notes';

// The bell of the top bar (#3706, #4131; design-reference-layout/system/shell.js topbar() and pops.bell, app/r8-pages.js 18,
// app/r8-roles.js): the person's own Plan board notifications, read and marked through the Plan board Add-on's own routes
// behind this Company's gate (addons/plan-board/routes/notifications.mjs), which answer only the signed-in person's: so the
// bell counts, shows and clears nobody else's. It opens a panel of them grouped by Plan card (a board's own in the board's
// group), newest first, with Only unread, a filter by kind, Mark read or unread on each, "Mark card read" on a card's group,
// Mark all as read, Show more, and Preferences: Settings › Your account, at the notification choices, or, over a Guest's
// board, whose reader has no Settings (`preferences` is 'here'), the choices themselves in the panel.
// `plan` is the Company's Plan board path while it has the Plan board on, `alertsOf` the Company whose alerts the reader is
// told of, an Administrator's only (#4438, app/shell-alerts.tsx): they stand above the notifications whatever the filter, and
// are the whole panel in a Company without the Plan board. `mentionsOf` is the Company whose Team chats the reader is a Member of
// (#5084, app/shell-mentions.tsx): one who was mentioned there has a line for it among the notifications, by its time, under "All"
// and "Mentions", with or without the Plan board. With none of the three there is no bell. A notification made while a Plan board page is open reaches it at
// once (addons/plan-board/public/page/notes-live.js says so on the window), and its words are the Plan board's own
// (note-words.js and its catalogue), loaded when the panel first opens.
type Group={key:string,card:Note['card'],board:Note['board'],notes:Note[]};
const filters=[['','bellFilterAll'],['mentions','bellFilterMentions'],['comments','bellFilterComments'],['assigned','bellFilterAssigned'],
 ['dates','bellFilterDates'],['cards','bellFilterCards'],['boards','bellFilterBoards']] as const;
const dueFormat=(at:string,locale:string)=>{
 const date=new Date(at);
 return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(date);
};

/** The panel's groups: a notification's card, or its board for a board's own, in the order their newest came. */
function groupsOf(notes:Note[]):Group[] {
 const groups=new Map<string,Group>();
 for(const note of notes) {
  const key=note.card?`c ${note.card.id}`:`b ${note.board.id}`;
  const group=groups.get(key)??{key,card:note.card,board:note.board,notes:[]};
  group.notes.push(note); groups.set(key,group);
 }
 return [...groups.values()];
}

const firstCountAfter=1500;
const NoteChoices=later(()=>import('./plan-note-choices'),file=>file.NoteChoices);

export function ShellBell({slug,plan,alertsOf,mentionsOf,preferences='settings'}:{slug:string,plan?:string,alertsOf?:string,mentionsOf?:string,preferences?:'settings'|'here'}) {
 const {t,locale}=useI18n(); const id=useId();
 const {alerts,device,read:readAlerts,mark:markAlerts,handle:handleAlert}=useCompanyAlerts(alertsOf);
 const {unread:unreadMentions,mentions,read:readMentions,mark:markMentions}=useTeamChatMentions(mentionsOf);
 const [unread,setUnread]=useState<number|null>(null);
 const [open,setOpen]=useState(false); const [choosing,setChoosing]=useState(false);
 const [onlyUnread,setOnlyUnread]=useState(false);
 const [filter,setFilter]=useState('');
 const [notes,setNotes]=useState<Note[]|null>(null);
 const [more,setMore]=useState(false);
 const [failed,setFailed]=useState(false);
 const [words,setWords]=useState<Words|null>(null);
 const button=useRef<HTMLButtonElement>(null); const box=useRef<HTMLDivElement>(null);
 // The order of the panel's reads, and of the count's, which the panel's reads, the timer's and each mark's answer all give:
 // a count asked before a mark and landing after it would put the number back up until the next minute (#4455).
 const [reads]=useState(readOrder); const [counts]=useState(readOrder);

 // The count, read a moment after the first draw, when the window comes back, and each minute: a Company without the
 // Plan board's routes answering has no bell (null). The first read waits so that it never competes with what the page
 // itself is reading as it draws (Settings › Providers shows its controls within a second, tests/settings-engine-fanout).
 const count=useCallback(()=>{ if(plan) counts.ask(()=>addon<{unread:number}>(slug,'GET','notifications?unread=1'),answer=>setUnread(answer.unread)); },[slug,plan,counts]);
 // The first read in each Company also renews this browser when it has notifications on, as a page of the Plan board does: a Company
 // without the Plan board opens none.
 const renewed=useRef('');
 useEffect(()=>{
  const ask=()=>{
   count(); readAlerts(); readMentions();
   if((alertsOf||mentionsOf)&&renewed.current!==slug) { renewed.current=slug; void refreshPush(`/c/${slug}/plan/addon/`); }
  };
  const first=setTimeout(ask,firstCountAfter); const every=setInterval(ask,60000);
  const back=()=>{ if(document.visibilityState==='visible') ask(); };
  document.addEventListener('visibilitychange',back);
  return ()=>{ clearTimeout(first); clearInterval(every); document.removeEventListener('visibilitychange',back); };
 },[count,readAlerts,readMentions,alertsOf,mentionsOf,slug]);

 const read=useCallback((next=false,from:Note[]=[])=>{
  if(!plan) return;
  // Another filter, or the panel from its newest again, is a new question: an answer to the one before is not drawn.
  if(!next) reads.fence();
  const query=new URLSearchParams();
  if(onlyUnread) query.set('unread','1');
  if(filter) query.set('filter',filter);
  const before=next?from[from.length-1]?.id:undefined;
  if(before!==undefined) query.set('before',String(before));
  const counted=counts.next();
  reads.ask(()=>addon<{unread:number,notifications:Note[]}>(slug,'GET',`notifications?${query}`),answer=>{
   if(counts.draw(counted)) setUnread(answer.unread);
   setFailed(false); setMore(answer.notifications.length>=pageSize);
   // An older page joins the list as it is now, with what was marked meanwhile.
   setNotes(list=>next?[...(list??[]).filter(note=>!answer.notifications.some(one=>one.id===note.id)),...answer.notifications]:answer.notifications);
  },{failed:()=>setFailed(true)});
 },[slug,plan,onlyUnread,filter,reads,counts]);

 // The read of the filter chosen now, for an answer that settles after the filter changed (an Undo, #3732's review).
 const latestRead=useRef(read);
 useEffect(()=>{ latestRead.current=read; },[read]);
 // The read starts after the draw that opened the panel.
 useEffect(()=>{ if(open) queueMicrotask(()=>read()); },[open,read]);
 useEffect(()=>{ if(open) queueMicrotask(()=>{ readAlerts(); readMentions(); }); },[open,readAlerts,readMentions]);
 // A read elsewhere (the Inbox) counts again; the bell's own marks tell the Inbox the same way.
 useEffect(()=>onNotesRead(count),[count]);
 // A notification made while a Plan board page is open reaches the count, and the open panel, at once (#4131). That page
 // reads its notifications as it opens and says how many are unread: the bell takes its number and asks nothing again.
 useEffect(()=>{
  const heard=(event:Event)=>{
   const told=(event as CustomEvent<{unread?:unknown}|null>).detail?.unread;
   if(open) read(); else if(typeof told==='number') { counts.fence(); setUnread(told); } else count();
  };
  window.addEventListener('planboard:notes',heard);
  return ()=>window.removeEventListener('planboard:notes',heard);
 },[count,read,open,counts]);
 // Opening moves the focus into the panel, to its first control.
 useEffect(()=>{ if(open) box.current?.querySelector<HTMLElement>('button,a[href]')?.focus(); },[open]);
 useEffect(()=>{ if(open&&plan&&!words) void noteWords().then(setWords,()=>setFailed(true)); },[open,plan,words]);
 useEffect(()=>{
  if(!open) return;
  const outside=(event:PointerEvent)=>{ const at=event.target as Node; if(!box.current?.contains(at)&&!button.current?.contains(at)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);

 if(unread===null&&!alerts&&!mentions.length) return null;
 // The Plan board's part: its notifications, their filters and Preferences. Until its count answers the bell counts the
 // alerts alone, and the open panel says that the notifications are being read, or could not be.
 const board=plan!==undefined;
 const waiting=(unread??0)+(alerts??[]).filter(alert=>!alert.read).length+unreadMentions;
 const close=()=>{ setOpen(false); button.current?.focus(); };
 const keys=(event:KeyboardEvent)=>{ if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); } };

 // The number a change answered with is the newest, and a list read before the change is read again.
 const counted=(unread:number)=>{ counts.fence(); setUnread(unread); notesRead(); if(reads.fence()) latestRead.current(); };
 // A write whose answer did not come may still have been saved: the count, the panel and the Inbox are read again.
 const reconcile=()=>{ notesRead(); read(); };
 /** One notification marked read or unread, drawn from the Add-on's answer. */
 const mark=async(note:Note,to:boolean)=>{
  try {
   const answer=await addon<{read:boolean,unread:number}>(slug,'PUT',`notifications/${note.id}`,{read:to});
   counted(answer.unread);
   setNotes(list=>list&&(onlyUnread&&answer.read?list.filter(one=>one.id!==note.id):list.map(one=>one.id===note.id?{...one,read:answer.read}:one)));
  } catch { toast(t('bellFailed'),{icon:'x'}); reconcile(); }
 };
 const markAlert=(alert:CompanyAlert|null,to:boolean)=>markAlerts(alert?.id??null,to).catch(()=>{ toast(t('bellFailed'),{icon:'x'}); readAlerts(); });
 /** A request from outside marked handled leaves with its button, so the focus goes to the panel's first control. */
 const endAlert=(alert:CompanyAlert)=>handleAlert(alert.id).then(()=>box.current?.querySelector<HTMLElement>('button,a[href]')?.focus(),()=>{ toast(t('bellFailed'),{icon:'x'}); readAlerts(); });
 /** Every notification marked read, or a group's: one card's, or a board's own of none of its cards. The Add-on answers the
  * ids it marked, those the panel never read included, and Undo marks exactly those back in one write (#3732). `quiet`: a
  * group opened, which says nothing of what it marked. */
 const markAll=async(group?:Group,quiet=false)=>{
  try {
   const answer=await addon<{unread:number,marked:number[]}>(slug,'POST',group&&!group.card?`boards/${group.board.id}/notifications/read`:'notifications/read',group?.card?{card:group.card.id}:{});
   counted(answer.unread);
   const marked=new Set(answer.marked);
   setNotes(list=>list&&(onlyUnread?list.filter(note=>!marked.has(note.id)):list.map(note=>marked.has(note.id)?{...note,read:true}:note)));
   if(quiet) return;
   // The Add-on marks back at most 10000 ids in one write (mostUnmarked, addons/plan-board/store/notifications.mjs): more
   // than that is no Undo it could keep, so none is offered.
   // It settles later, under whichever filter is chosen then: the count, the Inbox and that filter are read again.
   const settled=()=>{ notesRead(); latestRead.current(); };
   const undo=marked.size&&marked.size<=10000?{label:t('bellUndo'),undoes:true as const,run:()=>{ void addon(slug,'POST','notifications/unread',{ids:answer.marked}).then(settled,()=>{ toast(t('bellFailed'),{icon:'x'}); settled(); }); }}:undefined;
   toast(group?t('bellCardMarked',group.card?group.card.name||t('bellCard'):group.board.name):t('bellAllMarked'),{action:undo});
  } catch { toast(t('bellFailed'),{icon:'x'}); reconcile(); }
 };

 const markMention=(mention:TeamChatMention|null,to:boolean)=>void markMentions(mention,to).catch(()=>{ toast(t('bellFailed'),{icon:'x'}); readMentions(); });
 /** "Mark all as read": the alerts, the mentions and, with the Plan board, its notifications. */
 const markEverything=()=>{ if(alerts?.some(alert=>!alert.read)) void markAlert(null,true); if(unreadMentions) markMention(null,true); if(board&&unread) void markAll(); };

 const groups=notes&&words?groupsOf(notes):null;
 // The mentions stand among the notifications by their time, a group where its newest is.
 const lines=[...(!filter||filter==='mentions'?mentions.filter(one=>!onlyUnread||!one.read):[]).map(mention=>({at:mention.at,mention,group:null})),
  ...(board&&groups||[]).map(group=>({at:group.notes[0].at,mention:null,group}))].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 const opens=(note:Note)=>noteHref(slug,plan!,note);
 /** A group's heading opens what it names, its card or board, though its newest notification opens the board's Review content (#5809). */
 const headOf=(note:Note)=>note.kind==='contentSubmitted'?{...note,kind:''}:note;
 /** A notification pressed: the Plan board on screen goes to it itself, and the link opens it from any other page (#5009). */
 const press=(event:MouseEvent<HTMLAnchorElement>,note:Note)=>{ if(opensHere(event,event.currentTarget)&&openOnBoard(opens(note))) event.preventDefault(); setOpen(false); };
 return <div className="bell-place">
  <button ref={button} type="button" className="top-btn bell-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined}
   aria-label={waiting?t('bellUnread',String(waiting)):t('bellLabel')} title={t('bellLabel')} onClick={()=>{ setChoosing(false); setOpen(!open); }}>
   <ShellIcon name="bell"/>{waiting>0&&<span className="bell-count num" aria-hidden="true">{waiting>99?t('bellMany'):waiting}</span>}
  </button>
  {open&&<div ref={box} className="bell-pop" id={id} role="dialog" aria-label={t('bellLabel')} aria-busy={board&&!groups&&!failed} onKeyDown={keys}>
   <div className="bell-pop__head">
    <h2 className="bell-pop__t">{t('bellLabel')}</h2>
    {(board||mentions.length>0)&&!choosing&&<span className="bell-pop__only"><span id={`${id}-only`}>{t('bellOnlyUnread')}</span><button type="button" role="switch" className="switch" aria-checked={onlyUnread} aria-labelledby={`${id}-only`} onClick={()=>setOnlyUnread(!onlyUnread)}/></span>}
    <button type="button" className="bell-icon-btn bell-pop__close" aria-label={t('close')} title={t('close')} onClick={close}><ShellIcon name="x"/></button>
   </div>
   {board&&!choosing&&<div className="bell-pop__kinds" role="group" aria-label={t('bellShow')}>
    {filters.map(([value,word])=><button key={value||'all'} type="button" className="bell-kind" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{t(word)}</button>)}
   </div>}
   <div className="bell-pop__body">
    {choosing?<NoteChoices slug={slug} meanwhile={<p className="bell-pop__empty">{t('accountPlanBoardReading')}</p>}/>:<>
    {!!alerts?.length&&<BellAlerts slug={slug} alerts={alerts} onMark={(alert,to)=>void markAlert(alert,to)} onHandle={alert=>void endAlert(alert)} onOpen={()=>setOpen(false)}/>}
    {preferences==='settings'&&device===false&&<BellNoDevice slug={slug} onOpen={()=>setOpen(false)}/>}
    {board&&failed?<p className="bell-pop__empty" role="alert">{t('bellFailed')}</p>
     :board&&!groups?<p className="bell-pop__empty">{t('bellReading')}</p>
     :!lines.length&&!alerts?.length&&<p className="bell-pop__empty">{t(onlyUnread?'bellNoneUnread':'bellNone')}</p>}
    {lines.length>0&&<ul className="bell-groups">{lines.map(({mention,group})=>{
      if(mention) return <BellMention key={`m ${mention.agent} ${mention.message}`} slug={slug} mention={mention} onMark={to=>markMention(mention,to)} onOpen={()=>setOpen(false)}/>;
      const left=group.notes.filter(note=>!note.read).length;
      const cardName=group.card?.name||t('bellCard');
      const name=group.card?cardName:t('bellBoardGroup',group.board.name);
      const markName=group.card?cardName:group.board.name;
      return <li key={group.key} className="bell-group" data-group={group.card?.id??group.board.id}>
       <div className="bell-group__head">
        <Link className="bell-group__t" href={opens(headOf(group.notes[0]))} onClick={event=>{ press(event,headOf(group.notes[0])); if(unread) void markAll(group,true); }}>
         <bdi dir="auto">{name}</bdi>{group.card&&<span className="bell-group__b"> · <bdi dir="auto">{group.board.name}</bdi></span>}
        </Link>
        {left>0&&<button type="button" className="bell-icon-btn" aria-label={t(group.card?'bellMarkCard':'bellMarkBoard',markName)} title={t(group.card?'bellMarkCard':'bellMarkBoard',markName)} onClick={()=>void markAll(group)}><ShellIcon name="readAll"/></button>}
       </div>
       <ul className="bell-notes">{group.notes.map(note=>{
        const quote=words!.quote(note);
        const due=typeof note.about?.due==='string'?dueFormat(note.about.due,locale):'';
        return <li key={note.id} className={`bell-note${note.read?'':' is-unread'}`} data-note={note.id} data-kind={note.kind}>
         <span className="bell-note__face" aria-hidden="true">{noteFace(note)}</span>
         <Link className="bell-note__t" href={opens(note)} onClick={event=>{ press(event,note); if(!note.read) void mark(note,true); }}>
          <span className="bell-note__said">{words!.said(note)}</span>
          {quote&&<span className="bell-note__quote"><bdi dir="auto">{quote}</bdi></span>}
          {due&&<span className="bell-note__due">{t('bellDue',due)}</span>}
          <time className="bell-note__at" dateTime={note.at}>{when(note.at,t)}</time>
         </Link>
         <button type="button" className="bell-icon-btn" aria-label={t(note.read?'bellMarkUnread':'bellMarkRead')} title={t(note.read?'bellMarkUnread':'bellMarkRead')} onClick={()=>void mark(note,!note.read)}>
          <ShellIcon name={note.read?'unread':'check'}/>
         </button>
        </li>;
       })}</ul>
      </li>;
     })}</ul>}</>}
   </div>
   <div className="bell-pop__foot">
    <button type="button" className="btn btn--primary btn--sm" disabled={!waiting} onClick={markEverything}>{t('bellMarkAll')}</button>
    {board&&more&&!choosing&&<button type="button" className="btn btn--secondary btn--sm" onClick={()=>read(true,notes??[])}>{t('bellMore')}</button>}
    {board&&preferences==='here'&&<button type="button" className="btn btn--secondary btn--sm bell-pop__prefs" aria-pressed={choosing} onClick={()=>setChoosing(!choosing)}>{t('bellPreferences')}</button>}
    {board&&preferences==='settings'&&<Link className="btn btn--secondary btn--sm bell-pop__prefs" href={`${settingsHref(slug,'account')}#account-notifications`} onClick={()=>setOpen(false)}>{t('bellPreferences')}</Link>}
   </div>
  </div>}
 </div>;
}
