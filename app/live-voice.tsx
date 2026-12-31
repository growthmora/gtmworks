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
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { FaceState } from '@/components/face-life';
import { isStopPhrase, turnDetector } from '@/lib/live-voice-turns.mjs';
import { LiveSession } from '@/lib/voice-live-session';
import { playThinkingSound } from '@/lib/thinking-sound';
import { useZone } from '@/app/agent-made';
import { keepsPage } from '@/lib/quiet-moment';
import { toast } from '@/app/toast';
import { audioUrl, type DictationTarget } from './composer-mic';
import { conversingIn, speakReply, stopReading, textOf, useReadAloudPlace, type Ended, type ReadAloudWhere } from './read-aloud';
import type { LiveVoiceOptions } from '@/lib/live-voice';

type Phase='connecting'|'listening'|'muted'|'thinking'|'speaking';
type Options=LiveVoiceOptions;
// `woke`: the phrase of the wake word that started it (#1506), shown over what is said; empty when the phrase is not
// shown (lib/engine/wake.mjs), undefined when no wake word started it.
type View={phase:Phase,muted:boolean,you:string,agent:string,heard:boolean,seconds:number,sound:Options['thinkingSound'],woke?:string};
const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

// The page's one live voice conversation, and the line each one that was talked in leaves over its exchanges ("Voice
// conversation · 3:42"), for this page's life: the exchanges themselves are the Conversation's messages.
type Line={conversation:string,after:number|null|undefined,length:string|null};
// `woke`: the wake word heard in a Conversation (#1506, app/wake-word.tsx), which starts its live voice conversation; `n`
// tells one hearing from the next; `declined` counts the hearings no conversation could start for. `dictating`: the box
// dictates now, which pauses the wake word.
type Store={held:string|null,lines:Line[],woke:{conversation:string,phrase:string,n:number}|null,declined:number,dictating:boolean};
let store:Store={held:null,lines:[],woke:null,declined:0,dictating:false};
const listeners=new Set<()=>void>();
const put=(next:Partial<Store>)=>{ store={...store,...next}; listeners.forEach(listener=>listener()); };
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const useStore=()=>useSyncExternalStore(subscribe,()=>store,()=>store);
keepsPage(()=>store.held!==null);
/** The wake word heard its phrase in this Conversation: its live voice conversation starts, as "Talk with" would. */
export function wakeHeard(conversation:string,phrase:string) { put({woke:{conversation,phrase,n:(store.woke?.n??0)+1}}); }
/** The box dictates, or no longer does: the wake word pauses meanwhile. */
/** How many times the wake word was heard and no live voice conversation started: the ear listens again after each. */
export function useWakeDeclined() { return useStore().declined; }
export function markDictating(on:boolean) { if(store.dictating!==on) put({dictating:on}); }
export function useDictating() { return useStore().dictating; }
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
 const c=textOf();
 return <li className="vdiv" data-voice-line><span className="vdiv__l" aria-hidden="true"/><span className="vdiv__t"><ShellIcon name="live"/><span>{c('liveLine',length)}</span></span><span className="vdiv__l" aria-hidden="true"/></li>;
}

// The microphone's level, 0 to 1: the RMS of what it hears now.
function levelOf(analyser:AnalyserNode,buffer:Uint8Array<ArrayBuffer>) {
 analyser.getByteTimeDomainData(buffer);
 let sum=0; for(const sample of buffer) { const value=(sample-128)/128; sum+=value*value; }
 return Math.sqrt(sum/buffer.length);
}
type Ends='ended'|'stopPhrase'|'denied'|'micGone'|'unavailable'|'failed'|'off'|'lost';
// A send's failure, or every name of the request the Engine took it as (app/read-aloud requestNamesOf), where it says.
type Sending=(text:string)=>Promise<{failure:string|null,requests:string[]}>;
type Hooks={where:ReadAloudWhere,target:DictationTarget,options:Options,zone:string|undefined,
 send:Sending,show:(change:Partial<View>)=>void,say:(line:string)=>void,ended:(how:Ends)=>void};
type Call={start:()=>Promise<void>,reply:(ended:Ended|null,settles?:string|null)=>boolean,mute:(muted:boolean)=>void,sendNow:()=>void,stop:()=>void,exchanges:()=>number};

// The call's own request: its words, and the request the Engine took them as once the send has answered (`sent`). What
// the thread gives while the send has not answered is held, and weighed once it has: a reply or a question then is
// another request's unless it names this one.
// A Turn's request goes by its row and its Turn's name (#1511): a reply names the row, a question the Turn.
type Mine={words:string,requests:string[],sent:boolean,held:[Ended|null,string|null][]};
const mineOf=(words:string):Mine=>({words,requests:[],sent:false,held:[]});
// Whether a reply answers the call's own request: by the request both name (a reply to another message, one typed
// before the call even in the same words, is left to the thread), and by its words only where the Engine named none.
const plain=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu,' ').trim();
const answers=(ended:Ended,mine:Mine)=>mine.requests.length?!!ended.request&&mine.requests.includes(ended.request):!!ended.asked&&plain(ended.asked)===plain(mine.words);
// Whether a turn with no reply settles the call's own request: every request is settled once the Agent is done
// (`undefined`), and an open question settles only its own request's.
const settles=(settled:string|null|undefined,mine:Mine)=>settled===undefined||!!settled&&mine.requests.includes(settled);
// Held while the send has not answered: a reply, or a question's turn. "The Agent is done" is not held: the Agent is
// done again once the call's own request ends.
const held=(mine:Mine,ended:Ended|null,settled:string|null|undefined)=>{ if(mine.sent) return false; if(ended||settled!==undefined) mine.held.push([ended,settled??null]); return true; };
// The send answered: what was held is weighed, in order, until one is the call's own.
const answered=(mine:Mine,requests:string[],reply:(ended:Ended|null,settled?:string|null)=>boolean)=>{
 mine.requests=requests; mine.sent=true;
 for(const [ended,settled] of mine.held.splice(0)) if(reply(ended,settled)) return;
};

// The microphone, with the browser's echo cancelling so the Agent's own voice is not heard as the person's; null when
// it cannot be opened. One opened after the conversation already ended is let go at once. `gone`: it was unplugged, or the
// browser took it back, so nothing said from here on is heard.
async function microphone(over:()=>boolean,gone:()=>void):Promise<MediaStream|null> {
 try {
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder) return null;
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  if(over()) { for(const track of stream.getTracks()) track.stop(); return null; }
  for(const track of stream.getAudioTracks()) track.addEventListener('ended',()=>{ if(!over()) gone(); });
  return stream;
 } catch { return null; }
}
const micGone=(stream:MediaStream|null)=>!!stream&&!stream.getAudioTracks().some(track=>track.readyState==='live');

// Hermes's chained loop in the page: listen, hear the turn end, words by the Engine, a message, the reply said.
const ROLL_MS=2000;
const ROLL_WHILE_SPEAKING_MS=1000;
// What a turn keeps of before the ear knew it had started: enough for its first word (the ear knows about 300 ms in).
const PRE_ROLL_MS=700;
// A turn is sent once it has run this long, so a recording never grows past what speech-to-text takes.
const TURN_LIMIT_MS=120000;
function chainedCall(hooks:Hooks):Call {
 const {where,target,options,send,show,say,ended}=hooks; const c=textOf(); const agent=where.agent.name;
 let stream:MediaStream|null=null; let context:AudioContext|null=null; let analyser:AnalyserNode|null=null;
 // The recordings running, oldest first. Until a turn starts they roll: a new one starts every `ROLL_MS` and the oldest
 // is let go. Once a turn starts, the newest that holds `PRE_ROLL_MS` before it is the turn's (its first word, with at
 // most `ROLL_MS` and that of the idle wait before it), and the others go. While the reply plays they roll faster, so
 // talking over it keeps its start and little of the Agent's own voice.
 let recordings:{made:MediaRecorder,chunks:Blob[],at:number}[]=[];
 let meter:ReturnType<typeof setInterval>|null=null; let quietSound=()=>{};
 let phase:Phase='connecting'; let muted=false; let heard=false; let over=false; let said=0; let turnAt=0;
 // `asked`: the turn's words went to the Agent, and their reply is awaited.
 let asked:Mine|null=null;
 // An upload of a turn's recording that End stops.
 let upload:AbortController|null=null;
 const detector=turnDetector({turnEnd:options.turnEnd});
 const set=(next:Phase,change:Partial<View>={})=>{ phase=next; show({phase:next,...change}); };
 const letGo=(recording:{made:MediaRecorder})=>{ recording.made.ondataavailable=null; try { recording.made.stop(); } catch {} };
 const roll=()=>{
  if(!stream||micGone(stream)) return;
  const Recorder=window.MediaRecorder; let made:MediaRecorder;
  try { made=new Recorder(stream,{mimeType:'audio/webm'}); } catch { made=new Recorder(stream); }
  const recording={made,chunks:[] as Blob[],at:performance.now()};
  made.ondataavailable=event=>{ if(event.data?.size) recording.chunks.push(event.data); };
  made.start(); recordings.push(recording);
  while(recordings.length>2) letGo(recordings.shift()!);
 };
 // No recording; and a fresh one, with nothing heard before it.
 const drop=()=>{ recordings.forEach(letGo); recordings=[]; };
 const record=()=>{ drop(); roll(); };
 // The turn has started: it keeps the oldest recording.
 const keep=()=>{
  turnAt=performance.now();
  const kept=recordings.findLast(recording=>turnAt-recording.at>=PRE_ROLL_MS)??recordings[0];
  recordings.filter(recording=>recording!==kept).forEach(letGo); recordings=kept?[kept]:[];
 };
 // What was recorded for the turn, once its recorder has given it all.
 const recorded=()=>new Promise<Blob|null>(resolve=>{
  const recording=recordings[0]; recordings.slice(1).forEach(letGo); recordings=[];
  if(!recording) { resolve(null); return; }
  const done=()=>resolve(recording.chunks.length?new Blob(recording.chunks,{type:recording.chunks[0].type||'audio/webm'}):null);
  if(recording.made.state==='inactive') { done(); return; }
  recording.made.onstop=done; try { recording.made.stop(); } catch { done(); }
 });
 // `started`: the person already talks (they talked over the reply), so the turn the ear heard start goes on, in the
 // recording that rolled while the reply played.
 const listen=(started=false)=>{
  if(over) return;
  if(micGone(stream)) { ended('micGone'); return; }
  heard=started; if(!started) detector.reset();
  set(muted?'muted':'listening',{you:'',heard:started});
  // Muted, nothing is recorded until Unmute starts a fresh recording.
  if(started&&recordings.length) keep(); else if(muted) drop(); else record();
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
   const dataUrl=await audioUrl(blob);
   // Once End is pressed no upload starts, and one under way is aborted (what already left may still arrive).
   if(over) return;
   upload=new AbortController();
   const response=await fetch('/api/dictation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...target,dataUrl,mimeType:blob.type||'audio/webm'}),signal:upload.signal});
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
  const mine=mineOf(text); asked=mine;
  const {failure,requests}=await send(text);
  if(over||asked!==mine) return;
  if(failure) { asked=null; quietSound(); toast(c('liveNotSent'),{icon:'alert'}); listen(); return; }
  said+=1; answered(mine,requests,reply);
 }
 function reply(ended:Ended|null,settled?:string|null):boolean {
  if(over||phase!=='thinking'||asked===null||held(asked,ended,settled)||(ended?!answers(ended,asked):!settles(settled,asked))) return false;
  asked=null; quietSound(); quietSound=()=>{};
  detector.reset();
  // A turn with no reply to say: the panel listens again.
  if(!ended) { say(c(muted?'liveSaidFinishedMuted':'liveSaidFinished',agent)); listen(); return true; }
  set('speaking',{agent:ended.body}); say(c('liveSaidSpeaking',agent));
  // While the reply plays, only talking over it is recorded, and nothing while muted.
  if(options.bargeIn&&!muted) record(); else drop();
  void speakReply(where,{reply:ended.id,at:ended.at,zone:hooks.zone,announce:()=>''}).then(()=>{
   if(!over&&phase==='speaking') { say(c(muted?'liveSaidFinishedMuted':'liveSaidFinished',agent)); listen(); }
  });
  return true;
 }
 const tick=()=>{
  if(over||!analyser) return;
  const now=performance.now();
  // Muted mid-turn, the turn's recording still ends at the limit.
  if(muted) { if(heard&&phase==='muted'&&now-turnAt>=TURN_LIMIT_MS) void turn(); return; }
  const level=levelOf(analyser,buffer);
  const newest=recordings.at(-1);
  if(phase==='listening') {
   const heardNow=detector.hear(level,now);
   if(heardNow==='start') { heard=true; keep(); show({heard:true}); }
   if(heardNow==='end') void turn();
   else if(heard&&now-turnAt>=TURN_LIMIT_MS) void turn();
   else if(!heard&&newest&&now-newest.at>=ROLL_MS) roll();
  } else if(phase==='speaking'&&options.bargeIn) {
   if(detector.hear(level,now,{playing:true})==='start') {
    // Talking over the reply stops it, and what they say is their next turn.
    stopReading({quiet:true}); say(c('liveSaidInterrupted',agent));
    listen(true);
   } else if(newest&&now-newest.at>=ROLL_WHILE_SPEAKING_MS) roll();
  }
 };
 let buffer=new Uint8Array(new ArrayBuffer(256));
 return {
  async start() {
   // What was already said when the microphone went is still sent, and its reply said, before the conversation ends (listen).
   stream=await microphone(()=>over,()=>{ if(phase!=='listening'&&phase!=='muted') return; if(heard) void turn(); else ended('micGone'); });
   if(!stream) { if(!over) ended('denied'); return; }
   try {
    context=new AudioContext(); analyser=context.createAnalyser(); analyser.fftSize=512;
    context.createMediaStreamSource(stream).connect(analyser); buffer=new Uint8Array(new ArrayBuffer(analyser.fftSize));
   } catch {
    // With no level to hear, no turn could start or end: the conversation cannot run, and records nothing.
    if(!over) ended('failed'); return;
   }
   meter=setInterval(tick,50);
   say(c('liveSaidListening',agent));
   listen();
  },
  reply,
  mute(next) {
   muted=next;
   for(const track of stream?.getAudioTracks()??[]) track.enabled=!next;
   if(phase==='listening'||phase==='muted') {
    detector.reset(); set(next?'muted':'listening');
    // Before a turn starts, nothing heard is kept across a mute.
    if(!heard) { if(next) drop(); else record(); }
   } else if(phase==='speaking'&&options.bargeIn) {
    // Nor while the reply plays: talking over it after unmuting keeps only what was said since.
    detector.reset(); if(next) drop(); else record();
   }
   say(next?c('liveSaidMuted',agent):c('liveSaidUnmuted'));
  },
  sendNow() { void turn(); },
  stop() {
   over=true;
   if(meter) clearInterval(meter);
   quietSound();
   if(phase==='speaking') stopReading({quiet:true});
   upload?.abort();
   drop();
   for(const track of stream?.getTracks()??[]) track.stop();
   void context?.close().catch(()=>{});
  },
  exchanges:()=>said,
 };
}

// GPT-Live: the voice listens and speaks; each request it hands to Hermes goes as the Conversation's message.
function liveCall(hooks:Hooks):Call {
 const {where,options,send,show,say,ended}=hooks; const c=textOf(); const agent=where.agent.name;
 let session:LiveSession|null=null; let over=false; let muted=false; let exchanges=0;
 // `asking`: a request is with Hermes, its reply not yet given back to the voice (the voice may talk meanwhile).
 let asking:(Mine&{delegation:string|null})|null=null; let you=''; let voice=''; let lastSpeaker:'user'|'assistant'|null=null;
 // Requests the voice hands on while one is still with Hermes wait their turn, so each reply answers its own request.
 const waiting:{text:string,delegation:string}[]=[];
 // A reply to "Stop listening and send" read by the Engine's voice, which the person's voice stops.
 let reading=false;
 let phase:Phase='connecting'; let talking=false;
 // The voice model answers a bare "stop" itself and never hands it on, so the person's own words are checked once they
 // settle, as Hermes Desktop does (use-voice-live-conversation.ts UTTERANCE_SETTLE_MS).
 let settle:ReturnType<typeof setTimeout>|null=null;
 const set=(next:Phase,change:Partial<View>={})=>{ phase=next; show({phase:next,...change}); };
 const rest=()=>set(talking?'speaking':asking?'thinking':muted?'muted':'listening');
 // The request settled: the next waiting one goes.
 const settled=()=>{ asking=null; const next=waiting.shift(); if(next&&!over) void ask(next.text,next.delegation); else rest(); };
 async function ask(text:string,delegation:string|null) {
  if(over) return;
  if(asking) { if(delegation) waiting.push({text,delegation}); return; }
  if(isStopPhrase(text,options.stopPhrases)) { ended('stopPhrase'); return; }
  const mine={...mineOf(text),delegation}; asking=mine;
  you=''; set(talking?'speaking':'thinking',{you:text,heard:false}); say(c('liveSaidSent',text,agent));
  const {failure,requests}=await send(text);
  if(over||asking!==mine) return;
  if(failure) { toast(c('liveNotSent'),{icon:'alert'}); if(delegation) session?.speak(delegation,c('liveNotSentSpoken',agent)); settled(); return; }
  exchanges+=1; answered(mine,requests,reply);
 }
 function reply(ended:Ended|null,closed?:string|null):boolean {
  if(over||!asking||held(asking,ended,closed)||(ended?!answers(ended,asking):!settles(closed,asking))) return false;
  if(!ended) { settled(); return true; }
  show({agent:ended.body});
  if(asking.delegation) session?.speak(asking.delegation,ended.body);
  else { reading=true; void speakReply(where,{reply:ended.id,at:ended.at,zone:hooks.zone,announce:()=>''}).then(()=>{ reading=false; }); }
  settled(); return true;
 }
 return {
  async start() {
   const stream=await microphone(()=>over,()=>ended('micGone'));
   if(!stream) { if(!over) ended('denied'); return; }
   session=new LiveSession({
    delegated:(id,prompt)=>{ if(prompt&&!over) void ask(prompt,id); },
    heard:({speaker,text})=>{
     if(speaker==='user') {
      if(reading&&text.trim()) { reading=false; stopReading({quiet:true}); say(c('liveSaidInterrupted',agent)); }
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
  reply,
  mute(next) { muted=next; session?.mute(next); rest(); say(next?c('liveSaidMuted',agent):c('liveSaidUnmuted')); },
  sendNow() { const text=you.trim(); if(text&&(phase==='listening'||phase==='muted')) void ask(text,null); },
  stop() { over=true; waiting.length=0; if(settle) clearTimeout(settle); stopReading({quiet:true}); session?.close(); },
  exchanges:()=>exchanges,
 };
}

const faceOf:Record<Phase,FaceState>={connecting:'idle',listening:'listening',muted:'idle',thinking:'thinking',speaking:'working'};
const endLines:Partial<Record<Ends,string>>={denied:'liveMicDenied',micGone:'liveMicGone',unavailable:'liveNotSetUp',failed:'liveFailed',off:'liveOff',lost:'liveLost'};

/** "Talk with {Agent}" for the box, and the panel that takes the box's place while the conversation is held. Only in the
 * person's own Conversation with an Agent (where Read aloud works): `target` is the Agent the mic dictates for, `send`
 * the box's own send. `starting` lets the box finish what it was doing (a dictation), and `over` gives it back what was
 * said and never sent. `closed`: none starts now (the box holds a queued message being edited). */
export function useLiveVoice({target,send,starting,over,closed=false}:{target?:DictationTarget,send:Sending,starting:()=>void,over:()=>void,closed?:boolean}):{button:ReactNode,panel:ReactNode} {
 const where=useReadAloudPlace(); const zone=useZone(); const c=textOf();
 const [view,setView]=useState<View|null>(null);
 const [said,setSaid]=useState('');
 const call=useRef<Call|null>(null);
 const talkButton=useRef<HTMLButtonElement>(null); const endButton=useRef<HTMLButtonElement>(null); const muteButton=useRef<HTMLButtonElement>(null);
 const sendNow=useRef(send); const startingNow=useRef(starting); const overNow=useRef(over);
 const conversation=where?.conversation;
 const finish=(how:Ends,seconds:number)=>{
  const held=call.current; if(!held) return;
  call.current=null; held.stop(); conversingIn(null);
  const talked=held.exchanges();
  put({held:null,lines:store.lines.flatMap(line=>line.conversation!==conversation||line.length!==null?[line]:talked?[{...line,length:clock(seconds)}]:[])});
  setView(null); overNow.current();
  const line=endLines[how];
  if(line) toast(c(line,where?.agent.name??''),{icon:'alert'});
  setSaid(talked?c('liveSaidEnded',clock(seconds)):c('liveSaidEndedEmpty'));
  setTimeout(()=>talkButton.current?.focus({preventScroll:true}),0);
 };
 const seconds=useRef(0);
 const finishNow=useRef(finish);
 useEffect(()=>{ sendNow.current=send; startingNow.current=starting; overNow.current=over; finishNow.current=finish; });
 async function start(woke?:string) {
  if(!where||!target||closed||call.current) { if(woke!==undefined) put({declined:store.declined+1}); return; }
  startingNow.current(); stopReading({quiet:true});
  seconds.current=0;
  setView({phase:'connecting',muted:false,you:'',agent:'',heard:false,seconds:0,sound:'none',woke});
  setSaid(c('liveSaidConnecting',where.agent.name));
  put({held:where.conversation,lines:[...store.lines,{conversation:where.conversation,after:undefined,length:null}]});
  setTimeout(()=>endButton.current?.focus({preventScroll:true}),0);
  const placeholder:Call={start:async()=>{},reply:()=>false,mute:()=>{},sendNow:()=>{},stop:()=>{},exchanges:()=>0};
  call.current=placeholder;
  let options:Options;
  try {
   const response=await fetch(`/api/live-voice?${new URLSearchParams({company:where.company,conversation:where.conversation})}`,{cache:'no-store'});
   const body=await response.json().catch(()=>null) as Options|null;
   if(!response.ok||typeof body?.turnEnd!=='number') throw new Error('not read');
   options=body;
  } catch { if(call.current===placeholder) finishNow.current('failed',0); return; }
  if(call.current!==placeholder) return;
  const hooks:Hooks={where,target,options,zone,send:text=>sendNow.current(text),
   show:change=>{ if(call.current===made) setView(current=>current&&{...current,...change}); },
   say:line=>{ if(call.current===made) setSaid(line); },
   ended:how=>{ if(call.current===made) finishNow.current(how,seconds.current); }};
  const made=options.live?liveCall(hooks):chainedCall(hooks);
  call.current=made;
  setView(current=>current&&{...current,sound:options.thinkingSound});
  conversingIn({conversation:where.conversation,reply:(ended,settled)=>made.reply(ended,settled)});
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
 // The wake word heard its phrase in this Conversation (#1506): the conversation starts as Talk with starts it.
 const {woke}=useStore(); const wokeSeen=useRef(woke?.n??0); const startNow=useRef(start);
 useEffect(()=>{ startNow.current=start; });
 useEffect(()=>{
  if(!woke||woke.n===wokeSeen.current) return;
  wokeSeen.current=woke.n;
  if(woke.conversation===conversation) void startNow.current(woke.phrase);
 },[woke,conversation]);
 // Leaving the Conversation ends it.
 useEffect(()=>()=>{ if(call.current) finishNow.current('ended',seconds.current); },[conversation]);
 if(!where||!target) return {button:null,panel:null};
 const name=where.agent.name;
 const button=view||closed?null:<button ref={talkButton} type="button" className="composer__btn composer__mic composer__live" aria-label={c('liveTalkWith',name)} title={c('liveTalkWithTitle',name)} onClick={()=>void start()}><ShellIcon name="live"/></button>;
 const status=<p className="sr-only" role="status" aria-live="polite">{said}</p>;
 if(!view) return {button:<>{button}{status}</>,panel:null};
 const {phase}=view; const muted=view.muted;
 const states:Record<Phase,string>={connecting:c('liveConnecting'),listening:c('liveListening'),muted:c('liveMuted',name),thinking:c('liveThinking'),speaking:c('liveSpeaking')};
 const line=(who:string,text:string,past=false)=><p className={`lv__line${past?' is-past':''}`}><span className="lv__lbl"><bdi>{who}</bdi></span><span className="lv__said" dir="auto">{text}</span></p>;
 let caption:ReactNode;
 if(phase==='connecting') caption=<p className="lv__hint">{c('liveStarting',name)}</p>;
 else caption=<>
  {view.woke!==undefined&&<p className="lv__heard"><ShellIcon name="ear"/><span>{view.woke?c('liveHeard',view.woke):c('liveHeardAny')}</span></p>}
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
