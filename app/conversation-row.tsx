'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useDrawnNow } from '@/lib/hydrated';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { PersonFace } from '@/app/person-face';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { dayAhead, recentDay, sinceMoved, standingOf, waitsOnOwner, type Standing } from '@/lib/sidebar.mjs';
import type { Chat } from './recent-chats';
import { yearSaid } from '@/lib/work-date.mjs';
import { dateFormatter } from '@/lib/activity-log.mjs';

// What a Conversation's row says under its title (#4434; the approved drawing, prototype/chats-list): who it is, the Agent's
// own still face and name, and how it stands, in words. A list that already said one of them in its group's head does not
// say it again: under its Agent's head the Agent's last words stand in the face's and the name's place, and under its
// standing's head the word gives way to how long it has been so.
/** Where a row is drawn: its group and, with Then by, the outer group it is under. */
export type RowPlace={key:string,under?:string|null};
const said=(place:RowPlace,key:string)=>place.key===key||place.under===key;

/** The time now, which moves on by itself: a row that says how long it has waited is not left saying it. */
export function useNow(every=30000):Date {
 const drawn=useDrawnNow(); const [ticked,setTicked]=useState<number|null>(null);
 useEffect(()=>{ const timer=setInterval(()=>{ if(document.visibilityState==='visible') setTicked(Date.now()); },every); return ()=>clearInterval(timer); },[every]);
 return useMemo(()=>new Date(ticked??drawn),[ticked,drawn]);
}

const marks:Record<Exclude<Standing,''>,{icon:ShellIconName,word:string}>={waiting:{icon:'hand',word:'sbViewStatusWaiting'},unanswered:{icon:'alert',word:'sbViewStatusUnanswered'},finished:{icon:'passed',word:'sbViewStatusFinished'},working:{icon:'todoNow',word:'sbViewStatusWorking'}};
// Each row writes a time or a day, and the list is drawn again as chats move: their formatters are kept (#5433).
const clock=(date:Date)=>dateFormatter(locale,{hour:'numeric',minute:'2-digit'}).format(date);
type Translate=(key:string,...values:unknown[])=>string;
// "Tomorrow, 9:00 AM" on its own; "tomorrow, 9:00 AM" after "Snoozed until".
function timeAhead(t:Translate,value:string,now:Date,inside=false):string {
 const until=new Date(value), day=dayAhead(value,now);
 return day==='today'?clock(until):day==='tomorrow'?t(inside?'sbRowTomorrowInside':'sbRowTomorrow',clock(until)):t('sbRowDayAt',dateFormatter(locale,day==='week'?{weekday:'long'}:{day:'numeric',month:'short',...yearSaid(until,undefined,now)}).format(until),clock(until));
}
/** "Snoozed until tomorrow, 9:00 AM", as the message after a snooze and a row's card say it. */
export const snoozedUntil=(t:Translate,value:string,now:Date)=>t('sbRowSnoozedUntil',timeAhead(t,value,now,true));
/** How a chat stands as its icon alone, its word kept for a screen reader: a tab's room (#5035). */
export function StandingMark({stands}:{stands:Standing}) {
 const {t}=useI18n();
 return stands&&<span className={`thread-end thread-end--${stands}`} data-stands={stands} title={t(marks[stands].word)}><ShellIcon name={marks[stands].icon}/><span className="sr-only">{t(marks[stands].word)}</span></span>;
}
// Its Agent finished its whole to-do list (#1508, B12): the row says that much of it.
const wholeList=(chat:Chat,stands:Standing)=>stands==='finished'&&!!chat.tasksDone;

/** How a Conversation stands, at its row's end. */
export function RowStanding({chat,place,person,now}:{chat:Chat,place:RowPlace,person?:string,now:Date}) {
 const {t}=useI18n(); const stands=standingOf(chat,person); const at=new Date(chat.at);
 const pin=chat.pinned&&!said(place,'pinned')?<ShellIcon name="pin" className="thread-end__pin"/>:null;
 const end=(tone:string,children:ReactNode)=><span className={`thread-end${tone?` thread-end--${tone}`:''}`} data-stands={stands||undefined}>{pin}{children}</span>;
 if(chat.snoozedUntil) {
  return end('',<time className="thread-item__time" dateTime={chat.snoozedUntil}>{timeAhead(t,chat.snoozedUntil,now)}</time>);
 }
 if(waitsOnOwner(chat,person)) return end('other',<bdi>{t('sbRowWaitingOn',chat.ownerName||'')}</bdi>);
 if(stands) {
  const {icon,word}=marks[stands];
  const whole=wholeList(chat,stands);
  if(!whole&&said(place,stands)) return end(stands,<><span className="sr-only">{t(word)}, </span><ShellIcon name={icon}/><time className="thread-item__time" dateTime={chat.at}>{t(...sinceMoved(chat.at,now))}</time></>);
  return end(stands,<><ShellIcon name={icon}/><span data-tasks-done={whole||undefined}>{t(whole?'conversationTasksDone':word)}</span></>);
 }
 // "9:00 AM" today, and yesterday under Yesterday's own head; "Yesterday" elsewhere; the date before that.
 const day=recentDay(chat.at,now);
 return end('',<time className="thread-item__time" dateTime={chat.at}>{day==='today'||said(place,'yesterday')?clock(at):day==='yesterday'?t('yesterday'):dateFormatter(locale,{day:'numeric',month:'short',...yearSaid(at,undefined,now)}).format(at)}</time>);
}

/** How a Conversation stands and since when, in full, as its card and its sheet say it whatever its row's group has said (#4435). */
export function RowStands({chat,person,now}:{chat:Chat,person?:string,now:Date}) {
 const {t}=useI18n(); const stands=standingOf(chat,person);
 if(chat.snoozedUntil) return <span className="thread-end">{snoozedUntil(t,chat.snoozedUntil,now)}</span>;
 const since=<> · <time dateTime={chat.at}>{t(...sinceMoved(chat.at,now))}</time></>;
 if(waitsOnOwner(chat,person)) return <span className="thread-end thread-end--other"><bdi>{t('sbRowWaitingOn',chat.ownerName||'')}</bdi>{since}</span>;
 if(!stands) return <RowStanding chat={{...chat,pinned:false}} place={{key:''}} person={person} now={now}/>;
 return <span className={`thread-end thread-end--${stands}`}><ShellIcon name={marks[stands].icon}/><span>{t(wholeList(chat,stands)?'conversationTasksDone':marks[stands].word)}{since}</span></span>;
}

/** The Agent's last words, where a two-line row says them in the Agent's place: under that Agent's own head. */
export const rowWords=(chat:Chat,place:RowPlace)=>said(place,`agent:${chat.agent}`)?chat.last||chat.line:undefined;

/** Who a Conversation is with: whose it is when not the reader's, and its Agent, or the Agent's last words under its head. */
export function RowWho({chat,agent,place,person}:{chat:Chat,agent?:string,place:RowPlace,person?:string}) {
 const words=rowWords(chat,place);
 return <>
  <RowOwner chat={chat} place={place} person={person} size={16}/>
  {words?<span className="thread-item__line" dir="auto">{words}</span>
   :<>{chat.agent&&<AgentFace agent={chat.agent} size={16}/>}<span className="thread-item__who">{agent}</span></>}
 </>;
}

/** The face of the person whose Conversation it is, when it is not the reader's (#3904) and the group's head has not said so. */
export function RowOwner({chat,place,person,size}:{chat:Chat,place:RowPlace,person?:string,size:number}) {
 if(!chat.owner||!person||chat.owner===person||said(place,`person:${chat.owner}`)) return null;
 return <span className="thread-owner" title={chat.ownerName}><PersonFace person={chat.owner} name={chat.ownerName||''} photo={chat.ownerPhoto} size={size}/><span className="sr-only">{chat.ownerName}, </span></span>;
}
