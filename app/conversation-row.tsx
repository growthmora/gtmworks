'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { PersonFace } from '@/app/person-face';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { dayAhead, recentDay, sinceMoved, standingOf, waitsOnOwner, type Standing } from '@/lib/sidebar.mjs';
import type { Chat } from './recent-chats';

// What a Conversation's row says under its title (#4434; the approved drawing, prototype/chats-list): who it is, the Agent's
// own still face and name, and how it stands, in words. A list that already said one of them in its group's head does not
// say it again: under its Agent's head the Agent's last words stand in the face's and the name's place, and under its
// standing's head the word gives way to how long it has been so.
/** Where a row is drawn: its group and, with Then by, the outer group it is under. */
export type RowPlace={key:string,under?:string|null};
const said=(place:RowPlace,key:string)=>place.key===key||place.under===key;

/** The time now, which moves on by itself: a row that says how long it has waited is not left saying it. */
export function useNow(every=30000):Date {
 const [now,setNow]=useState(()=>new Date());
 useEffect(()=>{ const timer=setInterval(()=>{ if(document.visibilityState==='visible') setNow(new Date()); },every); return ()=>clearInterval(timer); },[every]);
 return now;
}

const marks:Record<Exclude<Standing,''>,{icon:ShellIconName,word:string}>={waiting:{icon:'hand',word:'sbViewStatusWaiting'},finished:{icon:'passed',word:'sbViewStatusFinished'},working:{icon:'todoNow',word:'sbViewStatusWorking'}};
const clock=(date:Date)=>date.toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'});

/** How a Conversation stands, at its row's end. */
export function RowStanding({chat,place,person,now}:{chat:Chat,place:RowPlace,person?:string,now:Date}) {
 const {t}=useI18n(); const stands=standingOf(chat,person); const at=new Date(chat.at);
 const pin=chat.pinned&&!said(place,'pinned')?<ShellIcon name="pin" className="thread-end__pin"/>:null;
 const end=(tone:string,children:ReactNode)=><span className={`thread-end${tone?` thread-end--${tone}`:''}`} data-stands={stands||undefined}>{pin}{children}</span>;
 if(chat.snoozedUntil) {
  const until=new Date(chat.snoozedUntil), day=dayAhead(chat.snoozedUntil,now);
  const words=day==='today'?clock(until):day==='tomorrow'?t('sbRowTomorrow',clock(until)):t('sbRowDayAt',until.toLocaleDateString(locale,day==='week'?{weekday:'long'}:{day:'numeric',month:'short'}),clock(until));
  return end('',<time className="thread-item__time" dateTime={chat.snoozedUntil}>{words}</time>);
 }
 if(waitsOnOwner(chat,person)) return end('other',<bdi>{t('sbRowWaitingOn',chat.ownerName||'')}</bdi>);
 if(stands) {
  const {icon,word}=marks[stands];
  // Its Agent finished its whole to-do list (#1508, B12): the row says that much of it.
  const whole=stands==='finished'&&chat.tasksDone;
  if(!whole&&said(place,stands)) return end(stands,<><span className="sr-only">{t(word)}, </span><ShellIcon name={icon}/><time className="thread-item__time" dateTime={chat.at}>{t(...sinceMoved(chat.at,now))}</time></>);
  return end(stands,<><ShellIcon name={icon}/><span data-tasks-done={whole||undefined}>{t(whole?'conversationTasksDone':word)}</span></>);
 }
 // "9:00 AM" today, and yesterday under Yesterday's own head; "Yesterday" elsewhere; the date before that.
 const day=recentDay(chat.at,now);
 return end('',<time className="thread-item__time" dateTime={chat.at}>{day==='today'||said(place,'yesterday')?clock(at):day==='yesterday'?t('yesterday'):at.toLocaleDateString(locale,{day:'numeric',month:'short'})}</time>);
}

/** Who a Conversation is with: whose it is when not the reader's, and its Agent, or the Agent's last words under its head. */
export function RowWho({chat,agent,place,person}:{chat:Chat,agent?:string,place:RowPlace,person?:string}) {
 const words=said(place,`agent:${chat.agent}`)?chat.last||chat.line:undefined;
 return <>
  <RowOwner chat={chat} place={place} person={person} size={16}/>
  {words?<span className="thread-item__line" dir="auto">{words}</span>
   :<>{chat.agent&&<AgentFace agent={chat.agent} size={16}/>}<span className="thread-item__who"><bdi>{agent}</bdi></span></>}
 </>;
}

/** The face of the person whose Conversation it is, when it is not the reader's (#3904) and the group's head has not said so. */
export function RowOwner({chat,place,person,size}:{chat:Chat,place:RowPlace,person?:string,size:number}) {
 if(!chat.owner||!person||chat.owner===person||said(place,`person:${chat.owner}`)) return null;
 return <span className="thread-owner" title={chat.ownerName}><PersonFace person={chat.owner} name={chat.ownerName||''} photo={chat.ownerPhoto} size={size}/><span className="sr-only">{chat.ownerName}, </span></span>;
}
