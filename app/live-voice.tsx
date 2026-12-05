'use client';
// A live voice conversation with an Agent (#1496; design-reference-conversation/4-voice.html, "A live voice
// conversation"), held by the page as Hermes Desktop's renderer holds one (apps/desktop: use-voice-conversation.ts,
// use-voice-live-conversation.ts). "Talk with {Agent}" beside the mic starts it in the person's own Conversation; the
// panel takes the box's place (a full screen on a phone) until End.
// Chained, Hermes's own loop: the page listens, a pause as long as the person chose ends their turn, the recording is
// turned into words by the Engine's speech-to-text (app/api/dictation), the words go as an ordinary message of the
// Conversation, and the Agent's reply is said by the Engine's voice (app/read-aloud speakReply). Both sides are the
// Conversation's own messages, which Hermes keeps; gtmworks keeps none of it. Talking over the reply stops it, where the
// Agent profile's `voice.barge_in` is on; a stop phrase alone ends the conversation.
// GPT-Live, where an Administrator turned it on for the Company (Settings → Voice) and the Engine finds the Company's
// OpenAI key: one voice model listens and speaks over WebRTC (lib/voice-live-session.ts), and every request it hands
// to Hermes goes as the same ordinary message, its reply given back to the voice to say.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { FaceState } from '@/components/face-life';
import { isStopPhrase, turnDetector } from '@/lib/live-voice-turns.mjs';
import { LiveSession } from '@/lib/voice-live-session';
import { playThinkingSound } from '@/lib/thinking-sound';
import { useZone } from '@/app/agent-made';
import { toast } from '@/app/toast';
import { audioUrl, type DictationTarget } from './composer-mic';
import { conversingIn, speakReply, stopReading, textOf, useReadAloudPlace, type Ended, type ReadAloudWhere } from './read-aloud';
import type { LiveVoiceOptions } from '@/lib/live-voice';

type Language='en'|'ar';

type Phase='connecting'|'listening'|'muted'|'thinking'|'speaking';
type Options=LiveVoiceOptions;
type View={phase:Phase,muted:boolean,you:string,agent:string,heard:boolean,seconds:number,sound:Options['thinkingSound']};
const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

// The page's one live voice conversation, and the line each one that was talked in leaves over its exchanges ("Voice
// conversation · 3:42"), for this page's life: the exchanges themselves are the Conversation's messages.
type Line={conversation:string,after:number|null|undefined,length:string|null};
type Store={held:string|null,lines:Line[]};
let store:Store={held:null,lines:[]};
const listeners=new Set<()=>void>();
const put=(next:Partial<Store>)=>{ store={...store,...next}; listeners.forEach(listener=>listener()); };
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const useStore=()=>useSyncExternalStore(subscribe,()=>store,()=>store);
/** Whether a live voice conversation is held in this Conversation now: the composer's area makes room for its panel. */
export function useLiveHeld(conversation:string|undefined) { const {held}=useStore(); return !!conversation&&held===conversation; }
/** The lines over each live voice conversation's exchanges in this Conversation: each is placed after the message that
 * was the newest as it started (`after`; null before every message), learnt from `newest` as the thread draws. */
export function useVoiceLines(conversation:string,newest:number|null) {
 const {lines}=useStore();
 const unplaced=lines.some(line=>line.conversation===conversation&&line.after===undefined);
 useEffect(()=>{ if(unplaced) put({lines:store.lines.map(line=>line.conversation===conversation&&line.after===undefined?{...line,after:newest}:line)}); },[unplaced,conversation,newest]);
 return lines.filter((line):line is Line&{length:string,after:number|null}=>line.conversation===conversation&&line.after!==undefined&&line.length!==null);
}
/** The line over a live voice conversation's exchanges. */
export function VoiceLine({length}:{length:string}) {
 const c=textOf(useI18n().language);
 return <li className="vdiv" data-voice-line><span className="vdiv__l" aria-hidden="true"/><span className="vdiv__t"><ShellIcon name="live"/><span>{c('liveLine',length)}</span></span><span className="vdiv__l" aria-hidden="true"/></li>;
}

// The microphone's level, 0 to 1: the RMS of what it hears now.
function levelOf(analyser:AnalyserNode,buffer:Uint8Array<ArrayBuffer>) {
 analyser.getByteTimeDomainData(buffer);
 let sum=0; for(const sample of buffer) { const value=(sample-128)/128; sum+=value*value; }
 return Math.sqrt(sum/buffer.length);
}
type Ends='ended'|'stopPhrase'|'denied'|'unavailable'|'failed'|'off'|'lost';
type Hooks={where:ReadAloudWhere,target:DictationTarget,options:Options,language:Language,zone:string|undefined,
 send:(text:string)=>Promise<string|null>,show:(change:Partial<View>)=>void,say:(line:string)=>void,ended:(how:Ends)=>void};
type Call={start:()=>Promise<void>,reply:(ended:Ended|null)=>void,mute:(muted:boolean)=>void,sendNow:()=>void,stop:()=>void,exchanges:()=>number};

// The microphone, with the browser's echo cancelling so the Agent's own voice is not heard as the person's; null when
// it cannot be opened. One opened after the conversation already ended is let go at once.
async function microphone(over:()=>boolean):Promise<MediaStream|null> {
 try {
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder) return null;
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  if(over()) { for(const track of stream.getTracks()) track.stop(); return null; }
  return stream;
 } catch { return null; }
}

// Hermes's chained loop in the page: listen, hear the turn end, words by the Engine, a message, the reply said.
function chainedCall(hooks:Hooks):Call {
 const {where,target,options,send,show,say,ended}=hooks; const c=textOf(hooks.language); const agent=where.agent.name;
 let stream:MediaStream|null=null; let context:AudioContext|null=null; let analyser:AnalyserNode|null=null;
 let recorder:MediaRecorder|null=null; let chunks:Blob[]=[];
 let meter:ReturnType<typeof setInterval>|null=null; let quietSound=()=>{};
 let phase:Phase='connecting'; let muted=false; let heard=false; let over=false; let said=0;
 const detector=turnDetector({turnEnd:options.turnEnd});
 const set=(next:Phase,change:Partial<View>={})=>{ phase=next; show({phase:next,...change}); };
 const record=()=>{
  try { recorder?.stop(); } catch {}
  chunks=[];
  if(!stream) return;
  const Recorder=window.MediaRecorder; let made:MediaRecorder;
  try { made=new Recorder(stream,{mimeType:'audio/webm'}); } catch { made=new Recorder(stream); }
  made.ondataavailable=event=>{ if(recorder===made&&event.data?.size) chunks.push(event.data); };
  recorder=made; made.start();
 };
 // What was recorded since the turn started, once its recorder has given it all.
 const recorded=()=>new Promise<Blob|null>(resolve=>{
  const made=recorder; recorder=null;
  const done=()=>resolve(chunks.length?new Blob(chunks,{type:chunks[0].type||'audio/webm'}):null);
  if(!made||made.state==='inactive') { done(); return; }
  made.ondataavailable=event=>{ if(event.data?.size) chunks.push(event.data); };
  made.onstop=done; try { made.stop(); } catch { done(); }
 });
 // `started`: the person already talks (they talked over the reply), so the turn the ear heard start goes on.
 const listen=(started=false)=>{
  if(over) return;
  heard=started; if(!started) detector.reset();
  set(muted?'muted':'listening',{you:'',heard:started});
  record();
 };
 async function turn() {
  if(over||!heard||(phase!=='listening'&&phase!=='muted')) return;
  detector.reset();
  set('thinking',{heard:false});
  const blob=await recorded();
  if(over) return;
  if(!blob) { listen(); return; }
  let text='';
  try {
   const response=await fetch('/api/dictation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...target,dataUrl:await audioUrl(blob),mimeType:blob.type||'audio/webm'})});
   const body=await response.json().catch(()=>null) as {text?:unknown,state?:unknown}|null;
   if(over) return;
   if(response.ok&&body?.state==='unavailable') { ended('unavailable'); return; }
   if(!response.ok||typeof body?.text!=='string') { toast(c('liveNotHeard'),{icon:'alert'}); listen(); return; }
   text=body.text.trim();
  } catch { if(!over) { toast(c('liveNotHeard'),{icon:'alert'}); listen(); } return; }
  if(!text) { listen(); return; }
  if(isStopPhrase(text,options.stopPhrases)) { ended('stopPhrase'); return; }
  show({you:text,agent:''}); say(c('liveSaidSent',text,agent));
  if(options.thinkingSound!=='none') quietSound=playThinkingSound(options.thinkingSound);
  const failure=await send(text);
  if(over) return;
  if(failure) { quietSound(); toast(c('liveNotSent'),{icon:'alert'}); listen(); return; }
  said+=1;
 }
 const tick=()=>{
  if(!analyser||muted||over) return;
  const level=levelOf(analyser,buffer); const now=performance.now();
  if(phase==='listening') {
   const heardNow=detector.hear(level,now);
   if(heardNow==='start') { heard=true; show({heard:true}); }
   if(heardNow==='end') void turn();
  } else if(phase==='speaking'&&options.bargeIn&&detector.hear(level,now,{playing:true})==='start') {
   // Talking over the reply stops it, and what they say is their next turn.
   stopReading({quiet:true}); say(c('liveSaidInterrupted',agent));
   listen(true);
  }
 };
 let buffer=new Uint8Array(new ArrayBuffer(256));
 return {
  async start() {
   stream=await microphone(()=>over);
   if(!stream) { if(!over) ended('denied'); return; }
   try {
    context=new AudioContext(); analyser=context.createAnalyser(); analyser.fftSize=512;
    context.createMediaStreamSource(stream).connect(analyser); buffer=new Uint8Array(new ArrayBuffer(analyser.fftSize));
   } catch { analyser=null; }
   meter=setInterval(tick,50);
   say(c('liveSaidListening',agent));
   listen();
  },
  reply(ended) {
   if(over||phase!=='thinking') return;
   quietSound(); quietSound=()=>{};
   detector.reset();
   // A turn with no reply to say: the panel listens again.
   if(!ended) { say(c(muted?'liveSaidFinishedMuted':'liveSaidFinished',agent)); listen(); return; }
   set('speaking',{agent:ended.body}); say(c('liveSaidSpeaking',agent));
   void speakReply(where,{reply:ended.id,at:ended.at,language:hooks.language,zone:hooks.zone,announce:()=>''}).then(()=>{
    if(!over&&phase==='speaking') { say(c(muted?'liveSaidFinishedMuted':'liveSaidFinished',agent)); listen(); }
   });
  },
  mute(next) {
   muted=next;
   for(const track of stream?.getAudioTracks()??[]) track.enabled=!next;
   if(phase==='listening'||phase==='muted') { detector.reset(); set(next?'muted':'listening'); }
   say(next?c('liveSaidMuted',agent):c('liveSaidUnmuted'));
  },
  sendNow() { void turn(); },
  stop() {
   over=true;
   if(meter) clearInterval(meter);
   quietSound();
   if(phase==='speaking') stopReading({quiet:true});
   try { recorder?.stop(); } catch {}
   recorder=null;
   for(const track of stream?.getTracks()??[]) track.stop();
   void context?.close().catch(()=>{});
  },
  exchanges:()=>said,
 };
}

// GPT-Live: the voice listens and speaks; each request it hands to Hermes goes as the Conversation's message.
function liveCall(hooks:Hooks):Call {
 const {where,options,send,show,say,ended}=hooks; const c=textOf(hooks.language); const agent=where.agent.name;
 let session:LiveSession|null=null; let over=false; let muted=false; let exchanges=0;
 // `asking`: a request is with Hermes, its reply not yet given back to the voice (the voice may talk meanwhile).
 let asking:{delegation:string|null}|null=null; let you=''; let voice=''; let lastSpeaker:'user'|'assistant'|null=null;
 let phase:Phase='connecting'; let talking=false;
 // The voice model answers a bare "stop" itself and never hands it on, so the person's own words are checked once they
 // settle, as Hermes Desktop does (use-voice-live-conversation.ts UTTERANCE_SETTLE_MS).
 let settle:ReturnType<typeof setTimeout>|null=null;
 const set=(next:Phase,change:Partial<View>={})=>{ phase=next; show({phase:next,...change}); };
 const rest=()=>set(talking?'speaking':asking?'thinking':muted?'muted':'listening');
 async function ask(text:string,delegation:string|null) {
  if(isStopPhrase(text,options.stopPhrases)) { ended('stopPhrase'); return; }
  asking={delegation};
  you=''; set(talking?'speaking':'thinking',{you:text,heard:false}); say(c('liveSaidSent',text,agent));
  const failure=await send(text);
  if(over) return;
  if(failure) { asking=null; toast(c('liveNotSent'),{icon:'alert'}); if(delegation) session?.speak(delegation,c('liveNotSentSpoken',agent)); rest(); return; }
  exchanges+=1;
 }
 return {
  async start() {
   const stream=await microphone(()=>over);
   if(!stream) { if(!over) ended('denied'); return; }
   session=new LiveSession({
    delegated:(id,prompt)=>{ if(prompt) void ask(prompt,id); },
    heard:({speaker,text})=>{
     if(speaker==='user') {
      you=lastSpeaker==='user'?you+text:text;
      if(phase==='listening'||phase==='muted') show({you:you.trim(),heard:!!you.trim()});
      if(settle) clearTimeout(settle);
      settle=setTimeout(()=>{ if(!over&&isStopPhrase(you,options.stopPhrases)) ended('stopPhrase'); },1500);
     } else { voice=lastSpeaker==='assistant'?voice+text:text; show({agent:voice.trim()}); }
     lastSpeaker=speaker;
    },
    speaking:on=>{ if(over) return; if(on&&!talking) say(c('liveSaidSpeaking',agent)); talking=on; rest(); },
    closed:reason=>{ if(!over) ended(reason==='off'?'off':reason==='failed'?'failed':reason==='connection_lost'?'lost':'ended'); },
   });
   const opened=await session.start(async({sdp})=>{
    try {
     const response=await fetch('/api/live-voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:where.company,conversation:where.conversation,sdp})});
     const body=await response.json().catch(()=>null) as {sdp?:unknown,state?:unknown}|null;
     if(response.ok&&typeof body?.sdp==='string') return {sdp:body.sdp};
     return {refused:body?.state==='off'?'off':'failed'};
    } catch { return {refused:'failed'}; }
   },stream).catch(()=>{ session?.fail(); return 'failed'; });
   if(over||opened!=='opened') return;
   say(c('liveSaidListening',agent)); rest();
  },
  reply(ended) {
   if(over||!asking) return;
   if(!ended) { asking=null; rest(); return; }
   show({agent:ended.body});
   if(asking.delegation) session?.speak(asking.delegation,ended.body);
   else void speakReply(where,{reply:ended.id,at:ended.at,language:hooks.language,zone:hooks.zone,announce:()=>''});
   asking=null; rest();
  },
  mute(next) { muted=next; session?.mute(next); rest(); say(next?c('liveSaidMuted',agent):c('liveSaidUnmuted')); },
  sendNow() { const text=you.trim(); if(text&&(phase==='listening'||phase==='muted')) void ask(text,null); },
  stop() { over=true; if(settle) clearTimeout(settle); stopReading({quiet:true}); session?.close(); },
  exchanges:()=>exchanges,
 };
}

const faceOf:Record<Phase,FaceState>={connecting:'idle',listening:'listening',muted:'idle',thinking:'thinking',speaking:'working'};
const endLines:Partial<Record<Ends,string>>={denied:'liveMicDenied',unavailable:'liveNotSetUp',failed:'liveFailed',off:'liveOff',lost:'liveLost'};

/** "Talk with {Agent}" for the box, and the panel that takes the box's place while the conversation is held. Only in the
 * person's own Conversation with an Agent (where Read aloud works): `target` is the Agent the mic dictates for, `send`
 * the box's own send. `starting` lets the box finish what it was doing (a dictation). */
export function useLiveVoice({target,send,starting}:{target?:DictationTarget,send:(text:string)=>Promise<string|null>,starting:()=>void}):{button:ReactNode,panel:ReactNode} {
 const where=useReadAloudPlace(); const {language}=useI18n(); const zone=useZone(); const c=textOf(language);
 const [view,setView]=useState<View|null>(null);
 const [said,setSaid]=useState('');
 const call=useRef<Call|null>(null);
 const talkButton=useRef<HTMLButtonElement>(null); const endButton=useRef<HTMLButtonElement>(null); const muteButton=useRef<HTMLButtonElement>(null);
 const sendNow=useRef(send); const startingNow=useRef(starting);
 const conversation=where?.conversation;
 const finish=(how:Ends,seconds:number)=>{
  const held=call.current; if(!held) return;
  call.current=null; held.stop(); conversingIn(null);
  const talked=held.exchanges();
  put({held:null,lines:store.lines.flatMap(line=>line.conversation!==conversation||line.length!==null?[line]:talked?[{...line,length:clock(seconds)}]:[])});
  setView(null);
  const line=endLines[how];
  if(line) toast(c(line,where?.agent.name??''),{icon:'alert'});
  setSaid(talked?c('liveSaidEnded',clock(seconds)):c('liveSaidEndedEmpty'));
  setTimeout(()=>talkButton.current?.focus({preventScroll:true}),0);
 };
 const seconds=useRef(0);
 const finishNow=useRef(finish);
 useEffect(()=>{ sendNow.current=send; startingNow.current=starting; finishNow.current=finish; });
 async function start() {
  if(!where||!target||call.current) return;
  startingNow.current(); stopReading({quiet:true});
  seconds.current=0;
  setView({phase:'connecting',muted:false,you:'',agent:'',heard:false,seconds:0,sound:'none'});
  setSaid(c('liveSaidConnecting',where.agent.name));
  put({held:where.conversation,lines:[...store.lines,{conversation:where.conversation,after:undefined,length:null}]});
  setTimeout(()=>endButton.current?.focus({preventScroll:true}),0);
  const placeholder:Call={start:async()=>{},reply:()=>{},mute:()=>{},sendNow:()=>{},stop:()=>{},exchanges:()=>0};
  call.current=placeholder;
  let options:Options;
  try {
   const response=await fetch(`/api/live-voice?${new URLSearchParams({company:where.company,conversation:where.conversation})}`,{cache:'no-store'});
   const body=await response.json().catch(()=>null) as Options|null;
   if(!response.ok||typeof body?.turnEnd!=='number') throw new Error('not read');
   options=body;
  } catch { if(call.current===placeholder) finishNow.current('failed',0); return; }
  if(call.current!==placeholder) return;
  const hooks:Hooks={where,target,options,language,zone,send:text=>sendNow.current(text),
   show:change=>{ if(call.current===made) setView(current=>current&&{...current,...change}); },
   say:line=>{ if(call.current===made) setSaid(line); },
   ended:how=>{ if(call.current===made) finishNow.current(how,seconds.current); }};
  const made=options.live?liveCall(hooks):chainedCall(hooks);
  call.current=made;
  setView(current=>current&&{...current,sound:options.thinkingSound});
  conversingIn({conversation:where.conversation,reply:ended=>made.reply(ended)});
  await made.start();
  if(call.current===made) setTimeout(()=>muteButton.current?.focus({preventScroll:true}),0);
 }
 // The time talked, from when the Agent first listens.
 const counting=!!view&&view.phase!=='connecting';
 useEffect(()=>{
  if(!counting) return;
  const timer=setInterval(()=>{ seconds.current+=1; setView(current=>current&&{...current,seconds:seconds.current}); },1000);
  return ()=>clearInterval(timer);
 },[counting]);
 // Leaving the Conversation ends it.
 useEffect(()=>()=>{ if(call.current) finishNow.current('ended',seconds.current); },[conversation]);
 if(!where||!target) return {button:null,panel:null};
 const name=where.agent.name;
 const button=view?null:<button ref={talkButton} type="button" className="composer__btn composer__mic composer__live" aria-label={c('liveTalkWith',name)} title={c('liveTalkWithTitle',name)} onClick={()=>void start()}><ShellIcon name="live"/></button>;
 const status=<p className="sr-only" role="status" aria-live="polite">{said}</p>;
 if(!view) return {button:<>{button}{status}</>,panel:null};
 const {phase}=view; const muted=view.muted;
 const states:Record<Phase,string>={connecting:c('liveConnecting'),listening:c('liveListening'),muted:c('liveMuted',name),thinking:c('liveThinking'),speaking:c('liveSpeaking')};
 const line=(who:string,text:string,past=false)=><p className={`lv__line${past?' is-past':''}`}><span className="lv__lbl"><bdi>{who}</bdi></span><span className="lv__said" dir="auto">{text}</span></p>;
 let caption:ReactNode;
 if(phase==='connecting') caption=<p className="lv__hint">{c('liveStarting',name)}</p>;
 else caption=<>
  {phase==='speaking'?<>{view.you&&line(c('liveYou'),view.you,true)}{line(name,view.agent)}</>
   :view.you?line(c('liveYou'),view.you)
   :<p className="lv__hint">{muted?c('liveUnmuteHint',name):c('liveTalk',name)}</p>}
  {phase==='thinking'&&view.sound!=='none'&&<p className="lv__sound"><ShellIcon name="note"/><span>{c('liveSound',c(view.sound==='tick'?'liveSoundTick':'liveSoundHum'))}</span></p>}
 </>;
 const listening=phase==='listening'||phase==='muted';
 const panel=<section className={`lv lv--${phase}`} aria-label={c('livePanel',name)}>
  <div className="lv__head"><span className="lv__face" aria-hidden="true"><AgentFace agent={where.agent.face||where.agent.id} name={name} size={40} state={faceOf[phase]}/></span>
   <span className="lv__who"><span className="lv__name"><bdi>{name}</bdi></span><span className="lv__st" role="status">{(phase==='listening'||phase==='speaking')&&<span className="sbars" aria-hidden="true"><i/><i/><i/></span>}<span>{states[phase]}</span></span></span>
   <span className="lv__t num" title={c('liveTimeTalked')} aria-label={`${c('liveTimeTalked')} ${clock(view.seconds)}`}>{clock(view.seconds)}</span></div>
  <div className="lv__cap" aria-live="polite">{caption}</div>
  <div className="lv__acts">
   {listening&&<button type="button" className="lv__b lv__b--send" disabled={!view.heard} onClick={()=>call.current?.sendNow()}><span className="lv__bi"><ShellIcon name="send"/></span><span className="lv__bl">{c('liveSend')}</span></button>}
   <span className="lv__pair">
    <button ref={muteButton} type="button" className="lv__b lv__b--mute" aria-pressed={muted} disabled={phase==='connecting'} onClick={()=>{ const next=!muted; setView(current=>current&&{...current,muted:next}); call.current?.mute(next); }}>
     <span className="lv__bi"><ShellIcon name={muted?'micOff':'mic'}/></span><span className="lv__bl">{muted?c('liveUnmute'):c('liveMute')}</span></button>
    <button ref={endButton} type="button" className="lv__b lv__b--end" onClick={()=>finishNow.current('ended',seconds.current)}><span className="lv__bi"><ShellIcon name="x"/></span><span className="lv__bl">{c('liveEnd')}</span></button>
   </span>
  </div>
  {status}
 </section>;
 return {button:null,panel};
}
