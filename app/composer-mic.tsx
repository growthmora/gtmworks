'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { noChange } from '@/lib/hydrated';
import { keepsPage, useKeepsPage } from '@/lib/quiet-moment';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import Link from '@/lib/link';

// Voice dictation in the composer (#160). A hold of the microphone longer than 400 ms records until it is released; a
// quick click starts and a second click finishes; Escape and the cross cancel. While it records, 28 bars take the place
// of the field, the dot breathes and the clock runs; the words then go in at the caret (design-reference: recs,
// recClock, WAVE_N, phFor, syncMic, waveTick, startMic, stopMic, composerHTML 1350-1356, the mic press and click, Escape
// and insertAtCaret). The recording is made by the browser and sent once to the Engine, which turns it into text for the
// Agent's own profile, and the Engine's answer is only its words. One that did not become text (#5357) is held in this
// page's memory, and nowhere else, until it does, the person discards it, they record again or the Agent changes: Try again
// sends the same recording, and one an Engine that is away never received is sent again by itself.
// The shortcut (#1481, design-reference-conversation/4-voice.html): Ctrl+Shift+Space, ⌘+Shift+Space on a Mac, starts
// dictation in the box that holds the focus and stops it again, keeping the words as the second click does. The longest
// recording is the Agent profile's own `voice.max_recording_seconds`, read with the listening language, as Hermes Desktop
// reads it; until the read lands the Engine's default holds.
export type DictationTarget={company:string,agent:string};
const WAVE_N=28;
const HOLD_MS=400;
const LIMIT_S=120;
const isMac=()=>typeof navigator!=='undefined'&&/Mac|iPhone|iPad|iPod/.test(navigator.userAgent||'');
// The keys as a keyboard prints them. The server and the first draw name
// Ctrl; a Mac names ⌘ once hydrated, so the server's page and the browser's first draw agree.
const keysFor=(mac:boolean)=>[mac?'⌘':'Ctrl','Shift','Space'];
const isShortcut=(event:KeyboardEvent)=>event.code==='Space'&&event.shiftKey&&!event.altKey&&(isMac()?event.metaKey&&!event.ctrlKey:event.ctrlKey&&!event.metaKey);
// Each box that can dictate: whether it holds a node, and whether it records. The shortcut pressed outside every box starts
// the one box on the page, and while any box records it only finishes that one.
type Box={holds:(node:Node|null)=>boolean,recording:()=>boolean,usable:()=>boolean};
const boxes=new Set<Box>();
const TICK_MS=140;
// With reduced motion the bars stand still, at the reference's own heights (design-reference: waveTick).
const baseBars=()=>Array.from({length:WAVE_N},(_,index)=>0.3+0.5*Math.abs(Math.sin(index*0.9)));
const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
const reducedMotion=()=>typeof window!=='undefined'&&!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// The listening language's name in English, the interface's one language (ADR 0070); a language Intl does not know is
// shown by its tag.
const languageName=(language:string)=>{ try { return new Intl.DisplayNames(['en'],{type:'language'}).of(language)||language; } catch { return language; } };
export const audioUrl=async(blob:Blob)=>{
 const bytes=new Uint8Array(await blob.arrayBuffer());
 let binary=''; for(const byte of bytes) binary+=String.fromCharCode(byte);
 return `data:${blob.type||'audio/webm'};base64,${btoa(binary)}`;
};

type Mode='press'|'hold'|'click'|'key';
type Session={mode:Mode,started:number};
// A recording on its way to being text: whom it was made for, the `line` that says why it is not text yet (none while a try
// is under way), and when its own tries end (`until`, 0 while none is planned) with the pause before the next. `dropped`: let
// go, so no answer to it is taken. `nth`: how many recordings its place had seen, so a later one replaces it in any box.
type KeptLine='chatDictationWaiting'|'chatDictationAway'|'chatDictationFailed';
type Recording={id:number,blob:Blob,place:{target:DictationTarget,turn:number},line:KeptLine|null,nth:number,dropped:boolean,until:number,pause:number,timer?:ReturnType<typeof setTimeout>};
type DictationAnswer={text?:unknown,state?:unknown,again?:unknown,owner?:unknown,slug?:unknown};
// The kept recordings of boxes the person left, by each box's place, for when it opens again. In this page's memory only.
const leftBehind=new Map<string,Recording>(); keepsPage(()=>leftBehind.size>0);
// How many recordings each place has seen, and the box open at it now, which takes one that fails after its own box closed.
const recorded=new Map<string,number>();
const openAt=new Map<string,()=>void>();
// An Engine that restarts is back in about a minute: its recording is sent again after 2 s, 4 s, 8 s, then every 30 s at most.
const AGAIN_FIRST_MS=2000;
const AGAIN_MOST_MS=30_000;
const AGAIN_FOR_MS=180_000;

// The microphone's own state and its four parts in the composer: the cross, the waveform with its hint, the dot and
// clock, and the button. `insert` puts the words in at the caret; `field` gives the field the focus again.
// `holds` says whether a node is inside this box, for the shortcut.
// `send` sends the box with the dictation's words put in (#3558, #3587): a Send pressed while recording (`finishAndSend`, and
// Enter in this box while it records) or while the words are being written (`sendWhenWritten`) waits for them and sends
// them with the box instead of only putting them in; `sending` holds while it waits. A dictation that fails sends nothing.
// `closed` takes the words of a recording whose box was closed while they were being written. `keep` names the box's place, so
// a recording that is not text yet is there when the person comes back to it (#5357).
export function useComposerDictation({target,keep='',insert,closed,field,holds,usable,onStart,send:sendBox}:{target?:DictationTarget,keep?:string,insert:(text:string)=>void,closed?:(text:string)=>void,field:()=>void,holds?:(node:Node|null)=>boolean,usable?:()=>boolean,onStart?:()=>void,send?:(words:string)=>void}) {
 // The clock's own count, so reaching the longest recording stops it once, outside React's state updater.
 const counted=useRef(0);
 const {t}=useI18n();
 const tipId=`${useId()}-tip`;
 const [session,setSession]=useState<Session|null>(null);
 const [seconds,setSeconds]=useState(0);
 const [bars,setBars]=useState<number[]>(baseBars);
 const [writing,setWriting]=useState(false);
 // Between the press and the browser handing the microphone over (#3194): the bar says it is opening the microphone, and
 // neither the clock nor the wave runs, so no second is counted that nobody could be heard in.
 const [opening,setOpening]=useState(false);
 const [error,setError]=useState('');
 const [unavailable,setUnavailable]=useState(false);
 // A recording, its words on their way, or one that is not text yet: this page alone has it.
 useKeepsPage(!!session||writing||(['chatDictationWaiting','chatDictationAway','chatDictationFailed'] satisfies KeptLine[] as string[]).includes(error));
 // Who reads the unavailable line (#430): an Owner is linked to the Company's speech-to-text setting, anyone else is told
 // the Owner sets it. The route says which, with the Company's address.
 const [noProvider,setNoProvider]=useState<{owner:boolean,slug:string}|null>(null);
 // The language read with the Agent it was read for, so another Agent's language never shows here.
 const placeKeyOf=(place?:DictationTarget)=>place?`${place.company}:${place.agent}`:'';
 const placeKey=placeKeyOf(target);
 const [spoken,setSpoken]=useState<{key:string,language:string}|null>(null);
 const listening=spoken?.key===placeKey?spoken.language:null;
 // The longest recording, per Agent as the language is, so another Agent's limit never stops this one's recording.
 const limits=useRef(new Map<string,number>());
 const [limit,setLimit]=useState(LIMIT_S);
 // The recording's own longest: what its own read answered, else the last one known for its Agent. Only the newest read
 // writes what is known, so an older answer that arrives late never shortens a newer recording.
 const recordingLimit=useRef(LIMIT_S);
 const [reads]=useState(readOrder);
 const mac=useSyncExternalStore(noChange,isMac,()=>false);
 const live=useRef<Session|null>(null);
 const clockTimer=useRef<ReturnType<typeof setInterval>|null>(null);
 const waveTimer=useRef<ReturnType<typeof setInterval>|null>(null);
 const modeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const skipClick=useRef(false); const skipTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const press=useRef<Session|null>(null);
 // Each recording owns its stream, audio, recorder and chunks, keyed by its session number: a later session, or an
 // earlier one whose recorder stops late, never takes another's microphone.
 type Assets={stream:MediaStream|null,audio:{context:AudioContext,analyser:AnalyserNode}|null,recorder:MediaRecorder|null,chunks:Blob[]};
 const owned=useRef(new Map<number,Assets>());
 const phase=useRef(0); const mounted=useRef(true);
 // Each recording is its own session: a permission that comes back late, or a recorder's callback from a session the
 // person already replaced, is let go instead of taking the live session's stream, audio or recorder.
 const sessionNo=useRef(0);
 // As the box was last drawn, so the words join what it holds when they come, not what it held as the recording began.
 const insertNow=useRef(insert); insertNow.current=insert;
 const closedNow=useRef(closed); closedNow.current=closed;
 // The box's send as it was last drawn, so the words go with what the box holds when they come.
 const sendNow=useRef(sendBox); sendNow.current=sendBox;
 // The recording a Send waits for, by its session number (0: none): another recording's words never take it (#3611 review).
 const sendAfter=useRef(0);
 const [sending,setSending]=useState(false);
 const letSendGo=()=>{ sendAfter.current=0; if(mounted.current) setSending(false); };
 // The recording whose words are on their way: a superseded one that ends late lets go of nothing a newer one holds.
 const writingFor=useRef(0);
 const doneWriting=(id:number)=>{ if(writingFor.current!==id) return; letSendGo(); if(mounted.current) setWriting(false); };
 const holdsNow=useRef(holds); holdsNow.current=holds;
 const focusField=useRef(field); focusField.current=field;
 // Composer controls never take the focus from the text field (#3985, ADR 0074): the field keeps it, out of sight, while
 // it records, so a phone's keyboard never closes and opens again under the finger. The focus is given to the field only
 // when it was in this box as the recording started and has since left the field for one of the box's controls or for
 // nothing (a keyboard press on the mic or the cross, or a control that went away); the words go in without asking for
 // it. A press from outside the box never opens a phone's keyboard.
 const focusWasHere=useRef(false);
 const noteFocus=()=>{ focusWasHere.current=!!holdsNow.current?.(document.activeElement); };
 const giveFocusBack=()=>{
  const active=document.activeElement;
  if(active instanceof HTMLTextAreaElement&&holdsNow.current?.(active)) return;
  if(focusWasHere.current&&(holdsNow.current?.(active)||!active||active===document.body)) focusField.current();
 };
 // A control's own press leaves the focus where it was (#3985).
 const keepFocus=(event:{preventDefault:()=>void})=>event.preventDefault();
 // The field may change while React draws the recording's end: the focus is looked at once that draw is done.
 const focusAfterDraw=()=>setTimeout(giveFocusBack,0);
 const targetNow=useRef(target); targetNow.current=target;
 // What the last draw was for: every change of it invalidates an answer already on its way, even one that comes back to
 // the same Agent (A → B → A), so an old recording is never put into the box the person is looking at.
 const lastPlaceKey=useRef(placeKey);
 // What a recording was started for: a later pick never redirects it. `turn` counts the picks.
 const recordingFor=useRef<{target:DictationTarget,turn:number}|null>(null);
 const turnNow=useRef(0);
 const finishing=useRef(false);
 // The recording that did not become text yet (#5357).
 const kept=useRef<Recording|null>(null);
 const keepNow=useRef(keep); keepNow.current=keep;
 function drop() {
  const recording=kept.current; if(!recording) return;
  kept.current=null; recording.dropped=true; clearTimeout(recording.timer);
  doneWriting(recording.id); if(mounted.current) setError('');
 }

 const put=(next:Session|null)=>{ live.current=next; if(mounted.current) setSession(next); };
 const assetsOf=(id:number)=>{ let found=owned.current.get(id); if(!found) { found={stream:null,audio:null,recorder:null,chunks:[]}; owned.current.set(id,found); } return found; };
 const currentAssets=()=>owned.current.get(sessionNo.current)??null;
 const stopClock=()=>{ if(clockTimer.current) { clearInterval(clockTimer.current); clockTimer.current=null; } };
 const stopWave=()=>{ if(waveTimer.current) { clearInterval(waveTimer.current); waveTimer.current=null; } };
 const stopAudio=(assets:Assets|null=currentAssets())=>{
  if(assets?.audio) { void assets.audio.context.close().catch(()=>{}); assets.audio=null; }
  for(const track of assets?.stream?.getTracks?.()??[]) { try { track.stop(); } catch {} }
  if(assets) assets.stream=null;
 };
 const level=()=>{
  const node=currentAssets()?.audio?.analyser; if(!node) return null;
  const values=new Uint8Array(node.frequencyBinCount); node.getByteFrequencyData(values);
  const sum=values.reduce((total,value)=>total+value,0);
  // A silent stream has no level to follow: the bars keep the reference's own motion rather than freezing.
  return sum?Math.min(1,(sum/values.length/255)*3):null;
 };
 const waveTick=()=>{
  phase.current+=0.55; const heard=level();
  if(!mounted.current) return;
  setBars(Array.from({length:WAVE_N},(_,index)=>{
   const envelope=0.35+0.65*Math.abs(Math.sin(phase.current*0.45+index*0.32));
   const value=heard===null?envelope:heard*(0.4+envelope*0.6);
   return Math.max(0.12,Math.min(1,value));
  }));
 };
 function startWave() {
  setBars(baseBars());
  if(reducedMotion()) return;
  waveTick();
  waveTimer.current=setInterval(waveTick,TICK_MS);
 }
 function askLanguage(id:number) {
  const place=targetNow.current; if(!place) return;
  const key=placeKeyOf(place);
  // Read again for each recording, so a limit or language changed on the Agent since holds from the next one.
  const query=new URLSearchParams({company:place.company,agent:place.agent});
  reads.ask(()=>fetch(`/api/dictation?${query}`,{cache:'no-store'}).then(response=>response.ok?response.json():null),body=>{
    if(typeof body.limit==='number'&&Number.isFinite(body.limit)&&body.limit>0) {
     limits.current.set(key,body.limit);
     if(id===sessionNo.current&&live.current) recordingLimit.current=body.limit;
    }
    if(mounted.current&&typeof body.language==='string'&&body.language) setSpoken({key,language:body.language});
   });
 }
 async function start(mode:Mode) {
  if(live.current||!targetNow.current||unavailable) return;
  noteFocus();
  drop();
  if(keep) { leftBehind.delete(keep); recorded.set(keep,(recorded.get(keep)??0)+1); }
  const id=++sessionNo.current;
  const assets=assetsOf(id);
  const place=targetNow.current;
  recordingFor.current={target:place,turn:turnNow.current};
  finishing.current=false;
  setError(''); setSeconds(0); counted.current=0; recordingLimit.current=limits.current.get(placeKeyOf(place))??LIMIT_S; setLimit(recordingLimit.current); put({mode,started:Date.now()});
  onStart?.();
  askLanguage(id);
  setOpening(true);
  try {
   if(!navigator.mediaDevices?.getUserMedia) throw new Error('no microphone');
   const media=await navigator.mediaDevices.getUserMedia({audio:true});
   // Cancelled while the browser was asking, or replaced by a later session: its tracks are let go at once, and the
   // live session's stream, audio and recorder are left alone.
   if(id!==sessionNo.current||!live.current||!mounted.current) { for(const track of media.getTracks?.()??[]) { try { track.stop(); } catch {} } return; }
   assets.stream=media;
   let context:AudioContext|undefined;
   try {
    const Context=window.AudioContext;
    context=new Context();
    const source=context.createMediaStreamSource(media);
    const analyser=context.createAnalyser(); analyser.fftSize=256; source.connect(analyser);
    assets.audio={context,analyser};
   } catch { void context?.close().catch(()=>{}); assets.audio=null; }
   const Recorder=window.MediaRecorder;
   if(!Recorder) throw new Error('no recorder');
   let made:MediaRecorder;
   try { made=new Recorder(media,{mimeType:'audio/webm'}); } catch { made=new Recorder(media); }
   assets.chunks=[];
   made.ondataavailable=event=>{ if(id!==sessionNo.current) return; if(event.data?.size) assets.chunks.push(event.data); };
   // It stops by itself when its microphone goes away (unplugged, or taken back by the person): what it heard is kept.
   made.onstop=()=>{ if(id===sessionNo.current&&live.current) finish(true); };
   assets.recorder=made; made.start();
   // The microphone is open and recording: the clock counts from here, and the wave follows it.
   setOpening(false);
   startWave();
   clockTimer.current=setInterval(()=>{
    if(!live.current) return;
    counted.current+=1;
    const most=recordingLimit.current;
    setLimit(most);
    if(counted.current>=most) { setSeconds(most); finish(true); return; }
    setSeconds(counted.current);
   },1000);
  } catch {
   if(id!==sessionNo.current) return;
   setOpening(false); clearTimers(); stopAudio(assets); owned.current.delete(id); put(null); setSeconds(0); setBars(baseBars()); focusAfterDraw();
   if(mounted.current) setError('chatDictationDenied');
  }
 }
 function clearTimers() {
  stopClock(); stopWave();
  if(modeTimer.current) { clearTimeout(modeTimer.current); modeTimer.current=null; }
  if(skipTimer.current) { clearTimeout(skipTimer.current); skipTimer.current=null; }
 }
 // `byItself`: a try nobody pressed for, which never moves the focus off what the person is at.
 async function transcribe(recording:Recording,byItself=false) {
  const {id,blob,place}=recording;
  recording.line=null; writingFor.current=id; if(mounted.current) setWriting(true);
  let response:Response|null=null; let body:DictationAnswer|null=null;
  try {
   const dataUrl=await audioUrl(blob);
   response=await fetch('/api/dictation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...place.target,dataUrl,mimeType:blob.type||'audio/webm'})});
   body=await response.json().catch(()=>null);
  } catch { response=null; }
  if(recording.dropped) return;
  if(waitsAfter(recording,response?.ok===true,body)) return;
  doneWriting(id);
  if(!mounted.current) return;
  if(!byItself) giveFocusBack();
  else if(document.activeElement?.closest('.composer-error__kept')) focusField.current();
 }
 // Takes one answer to a recording: whether it now waits to be sent again by itself.
 function waitsAfter(recording:Recording,ok:boolean,body:DictationAnswer|null) {
  const {id,place}=recording;
  // Another Agent picked while this one was being written owns the box now: its answer is not this composer's to put in.
  if(place.turn!==turnNow.current) return false;
  // Recorded again since, in this place's next box: only the words of a first try are still taken, as below.
  const heard=ok&&typeof body?.text==='string';
  if(recording.nth!==(recorded.get(keepNow.current)??0)&&(!heard||kept.current===recording)) return false;
  if(ok&&typeof body?.text==='string') {
   const words=body.text.trim();
   if(kept.current===recording) { kept.current=null; if(mounted.current) setError(''); }
   if(!mounted.current) { if(words) closedNow.current?.(words); return false; }
   // A newer recording never costs this one its words: they go in the box, and only the newest is sent by a Send.
   if(id===sessionNo.current&&sendAfter.current===id&&sendNow.current) { const go=sendNow.current; letSendGo(); go(words); return false; }
   if(words) insertNow.current(words);
   return false;
  }
  if(id!==sessionNo.current) return false;
  if(ok&&body?.state==='unavailable') {
   kept.current=null; if(!mounted.current) return false;
   setUnavailable(true); setNoProvider({owner:body.owner===true,slug:typeof body.slug==='string'?body.slug:''}); setError('chatDictationUnavailable'); return false;
  }
  kept.current=recording;
  const away=body?.state==='unreachable';
  if(away&&body?.again===true) {
   // It never reached the Engine, so it goes again by itself.
   recording.until||=Date.now()+AGAIN_FOR_MS;
   recording.pause=Math.min(AGAIN_MOST_MS,recording.pause*2||AGAIN_FIRST_MS);
   if(Date.now()+recording.pause<=recording.until) recording.line='chatDictationWaiting';
  }
  recording.line??=away?'chatDictationAway':'chatDictationFailed';
  if(!mounted.current) { leave(); return false; }
  setError(recording.line);
  if(recording.line!=='chatDictationWaiting') return false;
  recording.timer=setTimeout(()=>tryByItself(recording),recording.pause);
  return true;
 }
 // Its own try, unless its three minutes ended meanwhile (a sleeping computer, a box closed for longer).
 function tryByItself(recording:Recording) {
  if(Date.now()<=recording.until) { void transcribe(recording,true); return; }
  recording.line='chatDictationAway'; setError(recording.line); doneWriting(recording.id);
 }
 // The box closed on a recording that is not text yet: it waits for the box to open again. One on its way is left to land.
 function leave() {
  const recording=kept.current; if(!recording?.line) return;
  clearTimeout(recording.timer); kept.current=null;
  if(!keepNow.current) return;
  leftBehind.set(keepNow.current,recording); openAt.get(keepNow.current)?.();
 }
 function comeBack() {
  const left=leftBehind.get(keep); if(!left||!mounted.current||live.current||kept.current) return;
  leftBehind.delete(keep);
  const place=targetNow.current; if(!place||placeKeyOf(left.place.target)!==placeKeyOf(place)) return;
  const recording:Recording={...left,id:++sessionNo.current,place:{target:place,turn:turnNow.current}};
  kept.current=recording; setError(recording.line??'');
  if(recording.line==='chatDictationWaiting') tryByItself(recording);
 }
 // Try again and Discard, in the line under the box: the focus goes back to the field as their button goes (#3985).
 function sendAgain() {
  const recording=kept.current; if(!recording) return;
  noteFocus();
  Object.assign(recording,{until:0,pause:0}); setError(''); void transcribe(recording); focusAfterDraw();
 }
 function discard() { noteFocus(); drop(); focusAfterDraw(); }
 function finish(keep:boolean) {
  if(!live.current||finishing.current) return;
  finishing.current=true;
  const id=sessionNo.current;
  const assets=currentAssets();
  put(null); clearTimers(); stopWave(); setSeconds(0); setOpening(false);
  const made=assets?.recorder??null; if(assets) assets.recorder=null;
  if(!keep) {
   if(writingFor.current===id) letSendGo();
   try { made?.stop(); } catch {}
   stopAudio(assets); owned.current.delete(id); setBars(baseBars()); focusAfterDraw(); finishing.current=false; return;
  }
  // The words are on their way from the moment the recording is kept, through the recorder's own stop, until the Engine's
  // answer is in the box (#3558): a Send pressed meanwhile waits for them, never going without them.
  writingFor.current=id; setWriting(true);
  const done=()=>{
   // This recording's own microphone goes whatever happened since: a later session's stream is not this one's to stop.
   stopAudio(assets); owned.current.delete(id);
   if(id!==sessionNo.current) { doneWriting(id); finishing.current=false; return; }
   const chunks=assets?.chunks??[];
   // Stopped before anything was recorded (the microphone was still opening): the person is told, not left with an
   // empty box (#3194).
   if(!chunks.length) { doneWriting(id); if(mounted.current) setError('chatDictationNothingHeard'); focusAfterDraw(); finishing.current=false; return; }
   const place=recordingFor.current;
   if(place&&mounted.current) void transcribe({id,blob:chunks[0],place,line:null,nth:recorded.get(keepNow.current)??0,dropped:false,until:0,pause:0}); else doneWriting(id);
   finishing.current=false;
  };
  if(made&&made.state!=='inactive') { made.onstop=done; try { made.stop(); } catch { done(); } }
  else done();
 }
 // The reference's press-and-hold: a press starts at once, 400 ms makes it a hold, and a release after that finishes it
 // while an earlier one leaves it recording for the next click.
 function onPointerDown(event:PointerEvent<HTMLButtonElement>) {
  keepFocus(event);
  if(event.button>0||unavailable) return;
  if(live.current) { press.current=null; skipClick.current=false; return; }
  press.current={mode:'press',started:Date.now()}; skipClick.current=true;
  void start('press');
  if(modeTimer.current) clearTimeout(modeTimer.current);
  modeTimer.current=setTimeout(()=>{
   if(!live.current||!press.current) return;
   const next={...live.current,mode:'hold' as Mode}; put(next);
  },HOLD_MS);
 }
 function onPointerUp() {
  const held=press.current; if(!held) return;
  press.current=null;
  if(modeTimer.current) { clearTimeout(modeTimer.current); modeTimer.current=null; }
  if(live.current) {
   if(Date.now()-held.started>HOLD_MS) finish(true);
   else { const next={...live.current,mode:'click' as Mode}; put(next); }
  }
  if(skipTimer.current) clearTimeout(skipTimer.current);
  skipTimer.current=setTimeout(()=>{skipClick.current=false;},0);
 }
 function onPointerCancel() {
  // Only the finger on the microphone: a page scrolled by touch cancels its own pointer, and ends no recording.
  const held=press.current; if(!held) return;
  press.current=null;
  if(modeTimer.current) { clearTimeout(modeTimer.current); modeTimer.current=null; }
  skipClick.current=false;
  // The browser took the finger away, not the person: a hold keeps its words, as a release does.
  finish(Date.now()-held.started>HOLD_MS);
 }
 function onClick() {
  if(skipClick.current) { skipClick.current=false; return; }
  if(unavailable) return;
  if(live.current) finish(true); else void start('click');
 }
 function cancel() { finish(false); }
 // Send pressed while recording: the recording finishes and its words go with the box once they come.
 function finishAndSend() {
  if(!live.current||finishing.current) return;
  sendAfter.current=sessionNo.current; setSending(true);
  finish(true);
 }
 // Send pressed while the words are being written: they go with the box once they come.
 function sendWhenWritten() {
  if(!writing) return;
  sendAfter.current=writingFor.current; setSending(true);
 }

 // Escape cancels a recording wherever the focus is, as the reference does, and a release outside the button still ends a
 // hold (the reference listens on the document).
 const finishNow=useRef(finish); finishNow.current=finish;
 const dropNow=useRef(drop); dropNow.current=drop;
 const leaveNow=useRef(leave); leaveNow.current=leave;
 const comeBackNow=useRef(comeBack); comeBackNow.current=comeBack;
 const finishAndSendNow=useRef(finishAndSend); finishAndSendNow.current=finishAndSend;
 const upNow=useRef(onPointerUp); upNow.current=onPointerUp;
 const cancelNow=useRef(onPointerCancel); cancelNow.current=onPointerCancel;
 // A pick changes the Agent without remounting this box: every target change invalidates the session, so a recording
 // started for the old one is cancelled and a transcription still on its way inserts nothing, even when the pick
 // comes back to the Agent it started on (A → B → A).
 useEffect(()=>{
  if(lastPlaceKey.current===placeKey) return;
  lastPlaceKey.current=placeKey;
  if(live.current) finishNow.current(false);
  dropNow.current();
  sessionNo.current+=1; turnNow.current+=1;
  recordingFor.current=null;
 },[placeKey]);
 useEffect(()=>{
  if(!session) return;
  // Enter in this box, the focus on its microphone or its Send, finishes the recording and sends it with the box (#3587).
  const keys=(event:KeyboardEvent)=>{
   if(event.key==='Escape') { event.preventDefault(); finishNow.current(false); return; }
   // Enter on another button of the box (the cross that cancels) is that button's own press, never a send.
   if(event.key==='Enter'&&!(document.activeElement instanceof HTMLButtonElement&&!document.activeElement.classList.contains('composer__mic')&&!document.activeElement.classList.contains('composer__send'))&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.repeat&&!event.isComposing&&sendNow.current&&holdsNow.current?.(document.activeElement as Node|null)) { event.preventDefault(); finishAndSendNow.current(); }
  };
  const up=()=>upNow.current();
  const cancelled=()=>cancelNow.current();
  document.addEventListener('keydown',keys);
  document.addEventListener('pointerup',up);
  document.addEventListener('pointercancel',cancelled);
  return ()=>{ document.removeEventListener('keydown',keys); document.removeEventListener('pointerup',up); document.removeEventListener('pointercancel',cancelled); };
 },[session]);
 // The shortcut: pressed in this box, or with the focus on no box while this is the only one, it starts dictation; pressed
 // anywhere while this box records, it finishes the recording and keeps the words. A held key's repeats do nothing.
 const startNow=useRef(start); startNow.current=start;

 const usableNow=useRef(usable); usableNow.current=usable;
 const able=!!target;
 useEffect(()=>{
  if(!able) return;
  const me:Box={holds:node=>!!holdsNow.current?.(node),recording:()=>!!live.current,usable:()=>usableNow.current?.()??true}; boxes.add(me);
  const keys=(event:KeyboardEvent)=>{
   if(!isShortcut(event)||event.defaultPrevented) return;
   if(live.current) { event.preventDefault(); if(!event.repeat&&!press.current) finishNow.current(true); return; }
   if([...boxes].some(box=>box.recording())) return;
   const focused=document.activeElement;
   const mine=me.holds(focused);
   // A box behind a dialog (Settings over the Conversation marks it inert) is no box to start: it cannot be seen or used.
   const open=[...boxes].filter(box=>box.usable());
   const nowhere=open.length===1&&open[0]===me&&![...boxes].some(box=>box.holds(focused));
   if(!mine&&!nowhere) return;
   event.preventDefault();
   if(!event.repeat) void startNow.current('key');
  };
  document.addEventListener('keydown',keys);
  return ()=>{ boxes.delete(me); document.removeEventListener('keydown',keys); };
 },[able]);
 useEffect(()=>{ mounted.current=true; return ()=>{ mounted.current=false; clearTimers(); leaveNow.current(); for(const assets of owned.current.values()) { stopAudio(assets); try { assets.recorder?.stop(); } catch {} } owned.current.clear(); }; },[]); // eslint-disable-line react-hooks/exhaustive-deps

 useEffect(()=>{
  if(!keep) return;
  const back=()=>comeBackNow.current(); openAt.set(keep,back); back();
  return ()=>{ if(openAt.get(keep)===back) openAt.delete(keep); };
 },[keep]);

 const mode=session?.mode;
 // The catalogue's "Listening ·" keeps its separator; the language and its own separator are left out when none was read,
 // so the hint never shows two separators in a row.
 const listeningLine=t('chatDictationListening').replace(/\s*·\s*$/,'');
 const keyNames=keysFor(mac).join('+');
 // The last ten seconds count down in the line, and the clock turns amber (the reference's "Near the limit").
 const left=limit-seconds;
 const near=!!session&&left<=10;
 const ending=near?` · ${t('chatDictationLeft',String(left),clock(limit))}`:mode==='hold'?` ${t('chatDictationHold')}`:mode==='click'?` ${t('chatDictationClick')}`:mode==='key'?` ${t('chatDictationKey',keyNames)}`:'';
 const hint=session&&opening?t('chatDictationOpening'):session?`${listeningLine}${listening?` · ${languageName(listening)}`:''}${ending}`:'';
 const disabled=unavailable?'true':undefined;
 const label=session?t('chatDictationFinish'):unavailable?t('chatDictationUnavailable'):t('chatDictationStart');
 const cancelButton=<button type="button" className="composer__btn" aria-label={t('chatDictationCancel')} title={t('chatDictationCancel')} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={cancel}><ShellIcon name="x"/></button>;
 const wave=<div className="wave"><span className="wave__bars" aria-hidden="true">{bars.map((value,index)=><span key={index} className="wave__bar" style={{transform:`scaleY(${value.toFixed(2)})`}}/>)}</span><span className="wave__hint">{hint}</span>{near&&<span className="sr-only" role="status">{t('chatDictationTenLeft')}</span>}</div>;
 const rec=<span className={`composer__rec${near?' is-near':''}`}><span className="rec-dot" aria-hidden="true"/><span className="num">{clock(seconds)}</span></span>;
 const button=<button type="button" className="composer__btn composer__mic" aria-pressed={!!session} aria-disabled={disabled} aria-label={label}
  title={session?`${t('chatDictationFinish')} · ${keyNames}`:unavailable?t('chatDictationUnavailable'):t('chatDictationTitle',keyNames)} aria-describedby={session||unavailable?undefined:tipId}
  onPointerDown={onPointerDown} onMouseDown={keepFocus} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onClick={onClick}><ShellIcon name={session?'stop':'mic'}/></button>;
 // The mic's tip (#1481): what the mic does and the shortcut, shown while the mic is pointed at or has the keyboard's focus.
 const tip=<div className="mtip" role="tooltip" id={tipId}><p className="mtip__t">{t('chatDictation')}</p><p className="mtip__d">{t('chatDictationTipStart')}</p>
  <p className="mtip__k"><span className="kbds">{keysFor(mac).map(name=><kbd key={name} className="kbd">{name}</kbd>)}</span><span>{t('chatDictationTipKeys')}</span></p></div>;
 const help=error==='chatDictationUnavailable'&&noProvider?(noProvider.owner&&noProvider.slug
  ?<> <Link className="composer-error__link" href={`${settingsHref(noProvider.slug,'models')}#md-stt`}>{t('chatDictationSetProvider')}</Link></>
  :!noProvider.owner?<> {t('chatDictationAskOwner')}</>:null):null;
 // While it is sent again by itself there is nothing to press but Discard.
 const waiting=error==='chatDictationWaiting';
 const act={type:'button',className:'composer-error__link composer-error__act',onPointerDown:keepFocus,onMouseDown:keepFocus} as const;
 const keptActs=waiting||error==='chatDictationFailed'||error==='chatDictationAway'?<span className="composer-error__kept">{!waiting&&<> <button {...act} onClick={sendAgain}>{t('tryAgain')}</button></>} <button {...act} onClick={discard}>{t('chatDictationDiscard')}</button></span>:null;
 return {recording:!!session,writing,waiting,sending,error,help:keptActs??help,unavailable,cancel:cancelButton,wave,clock:rec,button,tip:unavailable?null:tip,finish,finishAndSend,sendWhenWritten};
}
