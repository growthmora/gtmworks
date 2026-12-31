'use client';
// The wake word "hey hermes" (#1506; design-reference-conversation/4-voice.html, "the wake word's ear button and its
// status"), held by the page as Hermes Desktop's renderer holds it for a remote Engine (apps/desktop/src/store/
// wake-word.ts): the ear in the Conversation's head turns it on and off, and its status beside it says what it does.
// It is off whenever the page opens and is the person's own: on, the page opens the microphone and gtmworks's wake socket
// (lib/wake-stream.mjs), which holds the Engine's own listener for this page and feeds it what the microphone hears
// (lib/wake-capture.ts). When the Engine hears the phrase, the live voice conversation starts (app/live-voice.tsx), and
// once it ends the ear listens again. It listens only while this page is open: closing the page, leaving the
// Conversation or pressing the ear again closes the socket and the microphone. While the box dictates, or the tab is
// hidden, nothing is sent. Only where a live voice conversation can be held: the person's own Conversation with an Agent.
import { useEffect, useRef, useState } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { startWakeCapture, type WakeCapture } from '@/lib/wake-capture';
import { toast } from '@/app/toast';
import { movedCode } from '@/lib/holding.mjs';
import { useKeepsPage } from '@/lib/quiet-moment';
import { textOf, useReadAloudPlace } from './read-aloud';
import { useDictating, useLiveHeld, useWakeDeclined, wakeHeard } from './live-voice';

type Ear='off'|'arming'|'on'|'heard'|'hidden'|'back';
type Held={socket:WebSocket|null,capture:WakeCapture|null,listening:boolean,closing:boolean,renewed:boolean};
const backFor=2500;
// The wake socket's close for a session whose access token ran out (lib/wake-stream.mjs wakeCloseCodes).
const signedOut=4401;
const refusals:Record<string,'wakeUnavailable'|'wakeOwned'|'wakeFailed'>={unavailable:'wakeUnavailable',owned:'wakeOwned'};

export function WakeEar() {
 const where=useReadAloudPlace(); const c=textOf();
 const conversation=where?.conversation;
 const live=useLiveHeld(conversation); const dictatingNow=useDictating();
 const [ear,setEar]=useState<Ear>('off'); const [phrase,setPhrase]=useState(''); const [said,setSaid]=useState('');
 useKeepsPage(ear!=='off');
 // A line about the phrase, or about "the wake word" when the Engine's label for it may not be shown (lib/engine/wake.mjs).
 const about=(key:'wakeListen'|'wakeStop'|'wakeOn'|'wakeBack'|'wakeHeard'|'wakeSaidOn'|'wakeSaidHeard',words:string)=>words?c(key,words):c(`${key}Any`);
 const held=useRef<Held|null>(null);
 // What `sending` reads from the microphone's callback, kept current.
 const pausedBy=useRef({live,dictating:dictatingNow}); useEffect(()=>{ pausedBy.current={live,dictating:dictatingNow}; });
 const backTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);

 const off=(line?:string)=>{
  const now=held.current; held.current=null; clearTimeout(backTimer.current);
  if(now) { now.closing=true; now.listening=false; now.capture?.stop(); now.socket?.close(); }
  setEar('off');
  if(line) { toast(line,{icon:'alert'}); setSaid(line); }
 };
 const offNow=useRef(off); useEffect(()=>{ offNow.current=off; });

 async function on() {
  if(!where||held.current) return;
  const mine:Held={socket:null,capture:null,listening:false,closing:false,renewed:false};
  held.current=mine;
  setEar('arming'); setSaid(c('wakeSaidArming'));
  // The microphone first: a browser that refuses it never arms the Engine.
  const capture=await startWakeCapture({
   frame:pcm=>{ if(mine.socket?.readyState===WebSocket.OPEN) mine.socket.send(pcm); },
   sending:()=>mine.listening&&!document.hidden&&!pausedBy.current.live&&!pausedBy.current.dictating,
   // A microphone that went away hears no phrase: the ear says it stopped, not that it listens.
   gone:()=>{ if(held.current===mine) off(c('wakeFailed')); },
  });
  if(held.current!==mine) { capture?.stop(); return; }
  if(!capture) { off(c('liveMicDenied')); return; }
  mine.capture=capture;
  connect(mine,where);
 }
 // The socket for a page that listens. One the server closed because the session's access token ran out (4401) is
 // opened again once an ordinary read has refreshed the session, as the Screen's socket is (app/screen-live.ts); the
 // microphone stays open meanwhile and nothing is sent until the Engine listens again.
 function connect(mine:Held,place:{company:string,conversation:string}) {
  const socket=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/api/wake/ws?${new URLSearchParams(place)}`);
  socket.binaryType='arraybuffer'; mine.socket=socket;
  socket.addEventListener('message',event=>{
   if(held.current!==mine||typeof event.data!=='string') return;
   let message:{listening?:string,heard?:string,refused?:string}; try { message=JSON.parse(event.data); } catch { return; }
   if(typeof message.listening==='string') {
    const words=message.listening;
    mine.listening=true; mine.renewed=false; setPhrase(words);
    setEar(now=>now==='hidden'||document.hidden?'hidden':'on'); setSaid(about('wakeSaidOn',words));
   } else if(typeof message.heard==='string') {
    const words=message.heard;
    mine.listening=false;
    // Heard in what was sent before the box began dictating or the tab was hidden: nothing starts, and the Engine listens
    // again once the page sends again.
    if(pausedBy.current.dictating||document.hidden) { socket.send(JSON.stringify({resume:true})); return; }
    setEar('heard'); setSaid(about('wakeSaidHeard',words));
    wakeHeard(place.conversation,words);
   } else if(typeof message.refused==='string') {
    mine.closing=true;
    off(c(refusals[message.refused]??'wakeFailed'));
   }
  });
  socket.addEventListener('close',async event=>{
   if(held.current!==mine||mine.closing) return;
   mine.socket=null; mine.listening=false;
   // Another process of gtmworks's server holds the listener from here on (#4494).
   if(event.code===movedCode) { connect(mine,place); return; }
   // Once for each time the Engine listened: a session the read could not refresh is signed out, and the ear goes off.
   if(event.code!==signedOut||mine.renewed) { off(c('wakeFailed')); return; }
   mine.renewed=true;
   const read=await fetch(`/api/live-voice?${new URLSearchParams(place)}`,{cache:'no-store'}).catch(()=>null);
   if(held.current!==mine) return;
   if(read?.ok) connect(mine,place); else off(c('wakeFailed'));
  });
 }

 // The voice conversation the phrase started ended, or none could start: the ear listens again.
 const declined=useWakeDeclined();
 const wasLive=useRef(live); const wasDeclined=useRef(declined);
 useEffect(()=>{
  const ended=(wasLive.current&&!live)||declined!==wasDeclined.current; wasLive.current=live; wasDeclined.current=declined;
  const now=held.current;
  if(ended&&now?.socket?.readyState===WebSocket.OPEN&&!now.listening) now.socket.send(JSON.stringify({resume:true}));
 },[live,declined]);
 // A hidden tab sends nothing; shown again, the ear says it listens again.
 const shownNow=useRef({ear,phrase,about}); useEffect(()=>{ shownNow.current={ear,phrase,about}; });
 useEffect(()=>{
  const changed=()=>{
   clearTimeout(backTimer.current);
   const now=shownNow.current;
   if(document.hidden) { if(now.ear==='on'||now.ear==='back') setEar('hidden'); return; }
   if(now.ear!=='hidden') return;
   setEar('back'); setSaid(now.about('wakeBack',now.phrase));
   backTimer.current=setTimeout(()=>setEar(later=>later==='back'?'on':later),backFor);
  };
  document.addEventListener('visibilitychange',changed);
  return ()=>document.removeEventListener('visibilitychange',changed);
 },[]);
 // Leaving the Conversation, or the page, turns it off.
 useEffect(()=>()=>offNow.current(),[conversation]);

 if(!where) return null;
 // The live voice conversation has its own status; the ear's last words stay for a screen reader.
 if(live) return <p className="sr-only" aria-live="polite">{said}</p>;
 const listening=ear!=='off';
 const name=about(listening?'wakeStop':'wakeListen',phrase);
 const shown:Ear|'dictating'=dictatingNow&&(ear==='on'||ear==='back')?'dictating':ear;
 const words=shown==='arming'?c('wakeArming'):shown==='on'?about('wakeOn',phrase):shown==='back'?about('wakeBack',phrase):shown==='heard'?about('wakeHeard',phrase)
  :shown==='dictating'?c('wakeDictating'):shown==='hidden'?c('wakeHidden'):'';
 const mark=shown==='on'||shown==='back'||shown==='arming'?<span className="dot dot--run" aria-hidden="true"/>:shown==='heard'?<ShellIcon name="check"/>:<ShellIcon name="pause"/>;
 return <>
  {listening&&<p className={`ear-pill ear-pill--${shown}`} role="status" data-ear={shown}>{mark}<span dir="auto">{words}</span></p>}
  <button type="button" className={`circle-btn ear-btn${listening?' is-on':''}`} aria-pressed={listening} aria-label={phrase?c('wakeButton',name):name} title={name}
   onClick={()=>{ if(listening) { off(); setSaid(c('wakeSaidOff')); } else void on(); }}><ShellIcon name={listening?'ear':'earOff'}/></button>
  <p className="sr-only" aria-live="polite">{said}</p>
 </>;
}
