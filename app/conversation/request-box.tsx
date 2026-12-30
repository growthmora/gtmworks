'use client';
import { readOrder } from '@/lib/read-order';
import { withinLimit } from '@/lib/within-limit';
import { createContext, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';

// What a box an Agent puts in its reply for an Administrator's press is made of (ADR 0083), whatever it asks for: an App
// (app-box.tsx, #4561), a Skill (skill-box.tsx, #4563) or a plugin (plugin-box.tsx, #4564). `RequestBox` draws what is asked for, who may press it, and its waiting,
// done and refused states; who may press is read here, and a press is kept here while its box is drawn again.

/** The chat's own send, for the message that tells the Agent to carry on; null where the reader writes nothing. */
export const ChatSay=createContext<((text:string)=>void)|null>(null);

// Who may press a box in this Company, read when the first box that waits is shown and kept for the page's life.
export type Pressers={may:boolean,who:string[]};
const pressers=new Map<string,Promise<Pressers|null>>();
function pressersOf(company:string,person:string) {
 const key=`${company}:${person}`;
 // Shared by every box, so no box's leaving ends it; one never answered is over at its limit, and is asked again (#5068).
 const reading=pressers.get(key)??withinLimit(null,signal=>fetch(`/api/company-apps?${new URLSearchParams({company,who:'1'})}`,{cache:'no-store',signal}).then(answer=>answer.ok?answer.json() as Promise<Pressers>:null)).catch(()=>null);
 pressers.set(key,reading);
 void reading.then(answer=>{ if(!answer&&pressers.get(key)===reading) pressers.delete(key); });
 return reading;
}
export function usePressers(company:string,person:string) {
 const [read,setRead]=useState<Pressers|null>(null); const [reads]=useState(readOrder);
 useEffect(()=>{
  let leave=()=>{},again:ReturnType<typeof setTimeout>|undefined;
  // One that failed is asked again while the box is on the page: without it nobody could press.
  const ask=()=>{ leave=reads.ask(()=>pressersOf(company,person),setRead,{failed:()=>{ again=setTimeout(ask,4000); }}); };
  ask();
  return ()=>{ leave(); clearTimeout(again); };
 },[company,person,reads]);
 return read;
}

/** `words`: what the one kind of request says of itself, done and of who may press it. `facts`: what every reader is told of it
 * before the press. `closed`: nothing is left to press, and why. */
export function RequestBox({tile,title,use,done,closed,facts,words,pressers:read=null,children,left,error,named:kind}:{tile:ReactNode,title:ReactNode,use?:ReactNode,done:boolean,closed?:ReactNode,facts?:ReactNode,words:{done:string,who:(names:string)=>ReactNode},pressers?:Pressers|null,children?:ReactNode,left?:{label:string,run:()=>void,busy:boolean},error?:ReactNode,named:string}) {
 const id=useId(); const sub=closed??use;
 return <section className="reply-card app-box card-in" aria-labelledby={id} data-box={kind} data-state={done?'done':closed?'closed':'waiting'}>
  <div className="app-box__head">{tile}<div className="card__titles"><h4 className="card__title" id={id}>{title}</h4>{!done&&sub&&<p className="card__sub">{sub}</p>}</div>
   {done&&<span className="app-box__done" role="status"><ShellIcon name="check"/>{words.done}</span>}</div>
  {!done&&!closed&&facts}
  {!done&&!closed&&read&&<>
   {read.may?children:<p className="app-box__line">{words.who(new Intl.ListFormat('en',{type:'disjunction'}).format(read.who))}</p>}
   {error&&<p className="app-box__error" role="alert">{error}</p>}
  </>}
  {!done&&!closed&&left&&!read?.may&&<div className="card__actions"><button type="button" className="btn btn--secondary" aria-disabled={left.busy} onClick={left.run}>{left.label}</button></div>}
 </section>;
}

// A sign-in belongs to the page, not to the box that started it: a Turn that ends while its person is in the vendor's window
// draws its box again from the session, and that one goes on showing the same sign-in and its end.
// `sheet` (#4832): the press opened the App in the apps sheet over the chat, where it is finished.
export type Press={at:'connecting'|'sheet'|'connected'|'failed',error?:string,why?:string,stop?:()=>void,told?:boolean,read?:boolean};
export const presses=new Map<string,Press>(); const watching=new Set<()=>void>();
export const setPress=(key:string,press:Press|null)=>{ if(press) presses.set(key,press); else presses.delete(key); for(const one of watching) one(); };
// One that connected is let go once its Agent knows and the list of Apps says so itself: an App taken off later is asked for anew.
export const letGo=(key:string,part:'told'|'read')=>{ const now=presses.get(key); if(now?.at!=='connected') return; const next={...now,[part]:true}; if(next.told&&next.read) setPress(key,null); else presses.set(key,next); };
/** One box for each thing a reply asked for: one that ended connected, else the card with a press still going, else the last. A
 * sign-in begun on an earlier card of the same reply keeps its box, so its end is still told (#4650). */
export function boxOfEach<T extends {card:string}>(asked:T[],nameOf:(one:T)=>string,done:(one:T)=>boolean|undefined):T[] {
 const kept=new Map<string,T>(); const pressed=(one:T)=>presses.has(`${one.card}:${nameOf(one)}`);
 for(const one of asked) { const now=kept.get(nameOf(one)); if(!now||!done(now)&&(done(one)||pressed(one)||!pressed(now))) kept.set(nameOf(one),one); }
 return [...kept.values()];
}
export const usePress=(key:string)=>useSyncExternalStore(changed=>{ watching.add(changed); return ()=>{ watching.delete(changed); }; },()=>presses.get(key),()=>undefined);
