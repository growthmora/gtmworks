'use client';
// Read aloud (#1482; design-reference-conversation/4-voice.html, "Read aloud"): an Agent's reply spoken with the Agent's
// own voice by the Engine's speech route, through gtmworks's gate (app/api/conversation-speak). The page names the
// Conversation, the reply and a part; the words never leave the browser, and the sound is played once and kept nowhere.
// One reading at a time for the whole page: Read aloud on another reply, a new reply read by the switch, and dictation
// each stop the one reading. While it reads, the reply's sender line says "Reading aloud", its button is Stop, and a bar
// above the box says so with Go to it and Stop. "Read replies aloud" is the person's own switch, kept in their browser
// under their own id (spec #1460: personal reading preferences live in the browser), and follows them into every
// Conversation.
import conversationEn from '@/lib/messages/conversation.en.json';
import conversationAr from '@/lib/messages/conversation.ar.json';
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { overlayHref } from '@/lib/settings-overlay.mjs';
import { clockOf, useZone } from '@/app/agent-made';
import { toast } from '@/app/toast';

type Text=(key:string,...values:unknown[])=>string;
type Language='en'|'ar';
// The Conversation's own catalogue in a language, each {n} filled with its value.
export const textOf=(language:Language):Text=>{ const own:Record<string,string>=language==='ar'?conversationAr:conversationEn;
 return (key,...values)=>own[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? '')); };
const useText=()=>textOf(useI18n().language);

/** Where Read aloud works: a person's own Conversation with an Agent (its view sets it; a Card's sheet and a Team chat
 * do not). `person` keys the switch, so it is that person's own in a browser two people share. */
export type ReadAloudWhere={company:string,conversation:string,person:string,slug:string,agent:{id:string,name:string,face?:string}};
const Where=createContext<ReadAloudWhere|null>(null);
export function ReadAloudPlace({where,children}:{where:ReadAloudWhere|null,children:ReactNode}) {
 return <Where.Provider value={where}>{children}</Where.Provider>;
}
export const useReadAloudPlace=()=>useContext(Where);

// The page's one reading, and the line that says no voice engine is set up.
// `live`: read as the Agent's side of a live voice conversation (#1496), whose panel says so in place of the bar.
type Reading={conversation:string,reply:number,agent:string,time:string,live?:boolean};
type State={reading:Reading|null,notSetUp:{conversation:string,admin:boolean}|null,said:string};
let state:State={reading:null,notSetUp:null,said:''};
const listeners=new Set<()=>void>();
const set=(next:Partial<State>)=>{ state={...state,...next}; listeners.forEach(listener=>listener()); };
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const useReadAloud=()=>useSyncExternalStore(subscribe,()=>state,()=>state);

// The reading now: its turn (a later reading or Stop moves it on), what fetches its parts, and the sound playing.
let turn=0;
let fetching:AbortController|null=null;
let playing:{audio:HTMLAudioElement,done:()=>void}|null=null;
const buttonOf=(reply:number)=>document.querySelector<HTMLButtonElement>(`[data-read-aloud="${reply}"]`);
// The focus goes back to the reply's Read aloud when it was on what goes away (the bar's Stop), never from the box a
// person is typing in.
function giveFocusBack(reply:number) {
 const at=document.activeElement;
 if(!at||at===document.body||at.closest('.vbar')) buttonOf(reply)?.focus({preventScroll:true});
}
function silence() {
 turn++; fetching?.abort(); fetching=null;
 const was=playing; playing=null;
 if(was) { was.audio.pause(); was.audio.removeAttribute('src'); was.done(); }
}

/** Stop the reading now. `quiet`: no "Stopped reading aloud" line (a newer reading or the switch turned off). */
export function stopReading({quiet=false,said=''}:{quiet?:boolean,said?:string}={}) {
 const was=state.reading;
 silence();
 if(!was) return;
 // A toast is its own status line: the bar's line says nothing more, or a screen reader would hear it twice.
 set({reading:null,said:quiet?said:''});
 if(!quiet) toast(said,{icon:'stop'});
 giveFocusBack(was.reply);
}

type Part={state:'spoken',dataUrl:string,part:number,parts:number}|{state:'unavailable',admin:boolean}|{state:'missing'|'notNow'|'failed'};
async function part(where:ReadAloudWhere,reply:number,at:number,signal:AbortSignal):Promise<Part> {
 try {
  const response=await fetch('/api/conversation-speak',{method:'POST',headers:{'Content-Type':'application/json'},signal,
   body:JSON.stringify({company:where.company,conversation:where.conversation,reply,part:at})});
  const answer=await response.json().catch(()=>null) as Record<string,unknown>|null;
  if(response.ok&&answer?.state==='spoken'&&typeof answer.dataUrl==='string'&&typeof answer.parts==='number') return {state:'spoken',dataUrl:answer.dataUrl,part:at,parts:answer.parts};
  if(answer?.state==='unavailable') return {state:'unavailable',admin:answer.admin===true};
  // The route names its state; an answer that names none (a refused sign-in, a proxy's page) is a failed one.
  return {state:answer?.state==='notNow'||answer?.state==='missing'?answer.state:'failed'};
 } catch { return {state:'notNow'}; }
}
// One part played: to its end, stopped by a later reading or Stop, refused by the browser (no gesture yet), or failed.
function play(dataUrl:string,mine:number):Promise<'ended'|'stopped'|'blocked'|'failed'> {
 return new Promise(resolve=>{
  const audio=new Audio(dataUrl);
  const done=(how:'ended'|'stopped'|'blocked'|'failed')=>()=>{ if(playing?.audio===audio) playing=null; resolve(how); };
  playing={audio,done:done('stopped')};
  audio.addEventListener('ended',done('ended'),{once:true});
  audio.addEventListener('error',()=>{ if(turn===mine) done('failed')(); },{once:true});
  audio.play().catch((error:unknown)=>{ if(turn===mine) done(error instanceof DOMException&&error.name==='NotAllowedError'?'blocked':'failed')(); });
 });
}

/** Read one reply aloud from the top, stopping any other. `at` is when the reply was written, drawn in the reader's
 * `zone` as the row names it; `announce` is the line a screen reader hears as it starts, given that time. */
type ReadOptions={reply:number,at:string,language:Language,zone:string|undefined,announce:(time:string)=>string,live?:boolean};
async function readAloud(where:ReadAloudWhere,{reply,at,language,zone,announce,live}:ReadOptions):Promise<'ended'|'stopped'|'failed'> {
 silence();
 const mine=turn; fetching=new AbortController(); const {signal}=fetching; const say=textOf(language);
 const time=clockOf(at,language,zone,'numeric');
 set({reading:{conversation:where.conversation,reply,agent:where.agent.name,time,...(live?{live}:{})},notSetUp:null,said:announce(time)});
 // An end stops the next part being made too: it would never play.
 const end=(said='')=>{ if(turn!==mine) return; fetching?.abort(); fetching=null; set({reading:null,said}); giveFocusBack(reply); };
 let next=part(where,reply,0,signal);
 for(;;) {
  const got=await next;
  if(turn!==mine) return 'stopped';
  if(got.state!=='spoken') {
   if(got.state==='unavailable') { set({notSetUp:{conversation:where.conversation,admin:got.admin}}); end(); return 'failed'; }
   end(); toast(say(got.state==='notNow'?'readAloudNotNow':'readAloudFailed'),{icon:'alert'}); return 'failed';
  }
  // The next part is asked for while this one plays, so the reading goes on without a gap.
  next=got.part+1<got.parts?part(where,reply,got.part+1,signal):Promise.resolve({state:'missing'} as Part);
  const played=await play(got.dataUrl,mine);
  if(turn!==mine) return 'stopped';
  if(played==='blocked') { end(); toast(say('readAloudBlocked'),{icon:'alert'}); return 'failed'; }
  if(played==='failed') { end(); toast(say('readAloudFailed'),{icon:'alert'}); return 'failed'; }
  if(got.part+1>=got.parts) { end(live?'':say('readAloudFinished')); return 'ended'; }
 }
}
/** The Agent's reply spoken as its side of a live voice conversation (#1496): read as Read aloud reads it, by the
 * Engine's speech route, with no bar over the panel. It ends when the reply has been said, or is stopped. */
export const speakReply=(where:ReadAloudWhere,options:Omit<ReadOptions,'live'>)=>readAloud(where,{...options,live:true});

/** Read aloud in the row under a reply (group 6's row, after Copy), Stop while it reads. One element, so the focus stays
 * on it as it turns. */
export function ReadAloudButton({reply,at}:{reply:number,at:string}) {
 const where=useReadAloudPlace(); const c=useText(); const {language}=useI18n(); const zone=useZone();
 const {reading}=useReadAloud();
 if(!where) return null;
 const on=reading?.conversation===where.conversation&&reading.reply===reply;
 const label=on?c('readAloudStopLabel'):c('readAloud');
 return <button type="button" className={`mact${on?' mact--label is-on':''}`} data-read-aloud={reply} aria-label={label} title={label}
  onClick={()=>{ if(on) { stopReading({said:c('readAloudStopped')}); return; } listening?.(); void readAloud(where,{reply,at,language,zone,announce:time=>c('readAloudSaying',where.agent.name,time)}); }}>
  <ShellIcon name={on?'stop':'speaker'}/>{on&&<span className="mact__t">{c('readAloudStop')}</span>}</button>;
}
/** Whether this reply is the one being read: its sender line says so, and the reply has its ring. */
export function useReadingReply(reply:number) {
 const where=useReadAloudPlace(); const {reading}=useReadAloud();
 return !!where&&reading?.conversation===where.conversation&&reading.reply===reply;
}
function Bars({large=false}:{large?:boolean}) {
 return <span className={`sbars${large?' sbars--lg':''}`} aria-hidden="true"><i/><i/><i/></span>;
}
export function ReadingTag() {
 const c=useText();
 return <span className="read-tag"><Bars/><span>{c('readAloudReading')}</span></span>;
}

/** The bar above the box while a reply of this Conversation is read, so it can be stopped from anywhere in it, and the
 * spoken line every change of the reading is said in. */
export function ReadAloudBar() {
 const where=useReadAloudPlace(); const c=useText();
 const {reading,said}=useReadAloud();
 // Leaving the Conversation stops what it reads.
 const conversation=where?.conversation;
 useEffect(()=>()=>{ if(state.reading?.conversation===conversation) stopReading({quiet:true}); },[conversation]);
 if(!where) return null;
 const mine=reading?.conversation===where.conversation&&!reading.live?reading:null;
 return <>{mine&&<div className="vbar"><span className="vbar__ic"><Bars large/></span>
   <span className="vbar__t"><span className="vbar__b">{c('readAloudReading')}</span><span className="vbar__m"><bdi>{c('readAloudWhich',mine.agent,mine.time)}</bdi></span></span>
   <button type="button" className="link-btn" onClick={()=>{ const button=buttonOf(mine.reply); button?.scrollIntoView({block:'center',behavior:'smooth'}); button?.focus({preventScroll:true}); }}>{c('readAloudGoTo')}</button>
   <button type="button" className="sbtn sbtn--quiet" onClick={()=>stopReading({said:c('readAloudStopped')})}><ShellIcon name="stop"/>{c('readAloudStop')}</button></div>}
  <p className="sr-only" role="status" aria-live="polite">{said}</p></>;
}

/** With no voice engine set up: one quiet line under the box, saying who sets it up and where. An Administrator is
 * taken to the Agent's Advanced settings, where its `tts` settings are. */
export function ReadAloudNotSetUp() {
 const where=useReadAloudPlace(); const c=useText(); const {notSetUp}=useReadAloud();
 if(!where||notSetUp?.conversation!==where.conversation) return null;
 return <p className="composer-note" role="status" data-read-aloud-note><ShellIcon name="speaker"/><span>{c('readAloudNotSetUp')}{' '}
  {notSetUp.admin?<Link className="link-btn" href={overlayHref(where.slug,'agents',{agent:where.agent.id,tab:'advanced'})}>{c('readAloudSetUp')}</Link>:<bdi>{c('readAloudAskAdmin',where.agent.name)}</bdi>}</span></p>;
}

// The switch, in the person's browser under their own id.
const switchKey=(person:string)=>`gtmworks.readRepliesAloud.${person}`;
const switchListeners=new Set<()=>void>();
const readSwitch=(person:string)=>{ try { return localStorage.getItem(switchKey(person))==='on'; } catch { return false; } };
function subscribeSwitch(listener:()=>void) {
 switchListeners.add(listener); window.addEventListener('storage',listener);
 return ()=>{ switchListeners.delete(listener); window.removeEventListener('storage',listener); };
}
function writeSwitch(person:string,on:boolean) {
 try { if(on) localStorage.setItem(switchKey(person),'on'); else localStorage.removeItem(switchKey(person)); kept.delete(person); }
 catch { kept.set(person,on); }
 switchListeners.forEach(listener=>listener());
}
// What the switch says for this page alone when the browser keeps nothing (a private window that refuses storage).
const kept=new Map<string,boolean>();
function useReadRepliesAloud() {
 const where=useReadAloudPlace(); const person=where?.person??'';
 const on=useSyncExternalStore(subscribeSwitch,()=>!!person&&(kept.get(person)??readSwitch(person)),()=>false);
 return {on:!!where&&on};
}

// The switch turned on or off, said to a screen reader; turning it off stops what this Conversation reads.
function chooseSwitch(where:ReadAloudWhere,on:boolean,c:Text) {
 // The reading stops first, so its quiet end does not take the line that says the switch is off.
 if(!on&&state.reading?.conversation===where.conversation) stopReading({quiet:true});
 writeSwitch(where.person,on); set({said:c(on?'readRepliesAloudOnSaid':'readRepliesAloudOffSaid')});
}

// The microphone and a reading never overlap, or it would hear the Agent's voice and write it into the message. While
// the person dictates, no new reply is read by the switch (it stays for Read aloud); pressing Read aloud finishes the
// recording first, its words kept; starting to dictate stops a reading (the composer's onStart).
let listening:(()=>void)|null=null;
/** The composer says while its microphone records, with how to finish the recording keeping its words, and `null` once
 * it stops. */
export function dictating(finish:(()=>void)|null) { listening=finish; }
// A live voice conversation (#1496) takes each new reply of its Conversation as the Agent's side of it, in place of the
// switch: it says it once, in the panel. It answers whether the reply was its own request's and taken. A reply names
// the request its turn answers (`request`, the Run that took the person's message, or the Engine's row where no Run
// stamped it) and the person's words (`asked`), where the thread knows them. A turn with no reply to say is given as
// `null` with the request it settles: a question's turn names its request, and `undefined` is every request settled (the
// Agent is done), so the conversation listens again.
export type Ended={id:number,at:string,body:string,asked?:string|null,request?:string|null};
let conversing:{conversation:string,reply:(ended:Ended|null,settles?:string|null)=>boolean}|null=null;
/** The request a send was taken as, or a person's message was: the Engine's row of it, else its Run's stamp. A Turn on the
 * Engine's socket (#1511) is named by its row on both sides: its send answers its Turn's name as `run` too, and the
 * person's message read back from the session carries only the row. */
export const requestOf=(sent:{run?:string,row?:number}|null|undefined)=>sent?.row?`row:${sent.row}`:sent?.run?`run:${sent.run}`:null;
/** Every name a send's request goes by: its row and its Run's stamp, where the Engine gave each (#1511). A Turn's reply
 * names it by its row, and the question its Turn waits on by the Turn's name, so a live voice conversation knows both
 * as its own. */
export const requestNamesOf=(sent:{run?:string,row?:number}|null|undefined)=>[sent?.row?`row:${sent.row}`:null,sent?.run?`run:${sent.run}`:null].filter((name):name is string=>name!==null);
/** A live voice conversation says while it is held in a Conversation, and `null` once it ends. */
export function conversingIn(held:typeof conversing) { conversing=held; }
/** "Read replies aloud" in the box's "+" menu, last, after the product's own rows and the Agents and Commands. */
export function ReadRepliesSwitch({close}:{close:()=>void}) {
 const where=useReadAloudPlace(); const c=useText(); const {on}=useReadRepliesAloud();
 if(!where) return null;
 return <><div className="menu__sep" role="separator"/>
  <button type="button" className="menu__item menu__item--sw" role="menuitemcheckbox" aria-checked={on} onClick={()=>{
   chooseSwitch(where,!on,c); close();
  }}><ShellIcon name="speaker"/><span className="menu__t"><span>{c('readRepliesAloud')}</span><span className="menu__d"><bdi>{c('readRepliesAloudSub',where.agent.name)}</bdi></span></span><span className="switch" aria-hidden="true"/></button></>;
}
/** The quiet line at the top of the box while the switch is on, with Turn off. */
export function ReadRepliesLine({off}:{off?:()=>void}) {
 const c=useText(); const where=useReadAloudPlace(); const {on}=useReadRepliesAloud();
 if(!on||!where) return null;
 return <p className="composer__ctx composer__ctx--auto"><ShellIcon name="speaker"/><span className="od-fill">{c('readRepliesAloudOn')}</span>
  <button type="button" className="link-btn" onClick={()=>{ chooseSwitch(where,false,c); off?.(); }}>{c('readRepliesAloudTurnOff')}</button></p>;
}

/** With the switch on, each new reply is read as its turn ends, never one already there. `asking`: the turn waits on the
 * person's answer to a question, which `askingFor` names the request of. `ended` is the newest reply
 * whose turn has ended, `latest` the newest reply drawn. When the Agent is first seen working, every reply then drawn is
 * known; each ended reply not yet known is read once, and known from then on. So a reply whose turn ends while a later
 * message still waits is read then, and one that only leaves the ended ones a moment (a message being sent has no turn
 * yet) is not read again when it comes back. A newer reply takes over from one being read. */
export function useReadNewReplies({ended,latest,working,asking=false,askingFor=null}:{ended:Ended|null,latest:number|null,working:boolean,asking?:boolean,askingFor?:string|null}) {
 const where=useReadAloudPlace(); const {on}=useReadRepliesAloud(); const c=useText(); const {language}=useI18n(); const zone=useZone();
 // The replies known while the Agent works; undefined while nothing is awaited.
 const known=useRef<Set<number>|undefined>(undefined);
 // Whether this turn gave a live voice conversation a reply to say.
 const given=useRef(false);
 const id=ended?.id??null;
 useEffect(()=>{
  const live=!!where&&conversing?.conversation===where.conversation;
  if(!known.current) { if(working) { known.current=new Set([latest,id].filter(each=>each!==null)); given.current=false; } return; }
  if(ended&&!known.current.has(ended.id)) {
   known.current.add(ended.id);
   if(live) given.current=!!conversing?.reply(ended);
   else if(on&&where&&!listening) void readAloud(where,{reply:ended.id,at:ended.at,language,zone,announce:()=>c('readAloudNewReply',where.agent.name)});
  }
  // A turn that ends, or waits on the person's answer, with no reply given: the live conversation listens again.
  if((!working||asking)&&live&&!given.current) given.current=!!conversing?.reply(null,working?askingFor:undefined);
  if(!working) known.current=undefined;
 },[working,id,asking,askingFor]); // eslint-disable-line react-hooks/exhaustive-deps
}
