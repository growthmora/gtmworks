'use client';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { useI18n } from '@/lib/i18n-client';
import { leave } from '@/lib/motion';
import { toast } from '@/app/toast';
import type { AgentScreen as Screen } from '@/lib/agent-screen.mjs';
import { useScreenLive } from '@/app/screen-live';
import { typeInto } from '@/app/screen-typing';
import { useKeepsPage } from '@/lib/quiet-moment';
import { TryAgain } from './try-again';

// The "Agent's screen" card at the top of an Agent's details' Activity tab, and its large view (#712; design-reference:
// screenSecHTML, scrStatusHTML, scrLine, scrScreenHTML, renderViewer, openViewer, scrWake, closeDlg, the viewer's close
// handler). The card is just the Screen: its state beside the heading (Awake, Asleep, Waking up), a small picture while
// it is awake, and on pointing or focus its one action: Watch while awake, Wake it while asleep. Wake it is for a Member
// who is not a Viewer (the reference's canWrite); a Viewer sees the asleep Screen with no action. Watch opens the large
// view, whose picture keeps refreshing, with the keyboard on its first action; the close button, Escape or a press on
// the backdrop (the last two only while watching) runs the reference's 190 ms leave and hands the keyboard back to the card.
//
// Everything is read through gtmworks after the panel is drawn, so no page waits on the Engine: the state from
// /api/agent-screen, the picture from /api/agent-screen/picture (ADR 0011). Waking up is this page's own state while
// its start is on its way: the Engine has none. A refused start says why in one line and leaves the Screen asleep.
// Not built, because the Engine reports no steps of a Screen: the reference's step list, "Done today", the view's sub
// line and the card's current step line.
//
// While the view is open on an awake Screen its picture is the live stream (#713, app/screen-live.ts), which replaces
// the refreshing one. A Member who is not a Viewer takes control there for this session (renderViewer, the scr-take,
// and scr-giveback cases): one press of "Take control" takes it (#5401; the line beside it says what that does), then the
// foot, the frame's outline and the card's line say they have control, and their mouse and keyboard work the Screen, which
// has the keyboard at once: Escape goes there, a press outside the view does nothing, and what they paste is pasted there.
// F8, the key a VNC viewer keeps for itself, moves the keyboard from the Screen to "Done" and back. "Done" gives control
// back; closing the view, leaving the page, the Screen sleeping or going, or losing the connection gives it back too, said
// once by the live stream (#1184): closing the view in the reference's words, every other way with the same words naming no
// cause (#1288).
// While that connection is lost and opened again, the foot says so in place of "You have control" (#4709).
// Anyone else watching meanwhile sees "Watching only" with who has control, and no picture of what is typed.
// On a phone or a tablet the person in control also has "Keyboard" (#4709): it opens the device's own keyboard on a field
// kept out of sight, whose typing goes to the Screen (app/screen-typing.ts), and the view keeps to the room above it.
//
type Read=Screen|'unreadable'|null|undefined;
const leaveMs=190;
// The picture refreshes at least every two seconds; the state is read again every ten, to see the Screen wake by itself.
const pictureEvery=1500, stateEvery=10000;
// The keys a browser pastes with, in any keyboard layout: the letter where it is a Latin one, else the key's place.
const pastes=(event:{key:string,code:string,ctrlKey:boolean,metaKey:boolean,altKey:boolean,shiftKey:boolean})=>event.key==='Insert'?event.shiftKey&&!event.ctrlKey:(event.ctrlKey||event.metaKey)&&!event.altKey&&(/^[a-z]$/i.test(event.key)?event.key.toLowerCase()==='v':event.code==='KeyV');
const escapeKey=0xff1b;
// A device worked by touch, whose keyboard opens only for a text field.
const coarse='(pointer: coarse)';
const onCoarse=(notify:()=>void)=>{ const media=window.matchMedia(coarse); media.addEventListener('change',notify); return ()=>media.removeEventListener('change',notify); };
const refusalKeys={busy:'screenWakeBusy',missing:'screenWakeMissing',failed:'screenWakeFailed'} as const;

export function AgentScreen({company,agent,name,canWake}:{company:string,agent:string,name:string,canWake:boolean}) {
 const {t}=useI18n();
 const [read,setRead]=useState<Read>(undefined);
 const [waking,setWaking]=useState(false);
 const [refusal,setRefusal]=useState<{reason:keyof typeof refusalKeys,busy?:string}|null>(null);
 const [picture,setPicture]=useState<string|null>(null);
 const [withheld,setWithheld]=useState(false);
 const [open,setOpen]=useState(false);
 // What the open view says of the Screen: whether its live stream shows it, and whether this page holds control.
 const [streaming,setStreaming]=useState(false);
 const [holding,setHolding]=useState(false);
 const thumb=useRef<HTMLButtonElement>(null);
 const query=`company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`;

 // The state is read once the card is drawn, again every ten seconds while the page is in view, and whenever something
 // here asks (`reads`): a refused wake, a picture that says the Screen fell asleep.
 const [asked,setAsked]=useState(0); const [reads]=useState(readOrder);
 const readState=useCallback(()=>setAsked(count=>count+1),[]);
 useEffect(()=>{
  const lay=(body:{screen?:Screen,error?:string}|null)=>{
   const screen=body?.screen;
   // A read that fails after the Screen was read keeps what it said (#907): an Engine that answers one read late must
   // not take the open view, its socket and the control in it away, as an unreadable Screen has no view.
   setRead(now=>screen&&typeof screen.state==='string'?screen:body?.error==='agentScreenNotFound'?null:typeof now==='object'&&now?now:'unreadable');
  };
  return reads.ask(()=>readRoute(`/api/agent-screen?${query}`).then(response=>response.json()),lay,{failed:()=>lay(null)});
 },[query,asked,reads]);
 useEffect(()=>{
  const every=setInterval(()=>{ if(document.visibilityState==='visible') readState(); },stateEvery);
  return ()=>clearInterval(every);
 },[readState]);

 const awake=typeof read==='object'&&read?.state==='awake';
 // While awake, the picture is fetched again and again, each a new grab; the one before is let go once the next is drawn.
 useEffect(()=>{
  if(!awake||streaming) return;
  const pictures=readOrder(), left=new AbortController(); let live=true; let timer:ReturnType<typeof setTimeout>|undefined;
  const grab=async()=>{
   const response=(await pictures.take(()=>fetch(`/api/agent-screen/picture?${query}`,{cache:'no-store'}),left.signal))?.answer;
   if(!live) return;
   if(response?.ok&&response.headers.get('content-type')?.startsWith('image/')) {
    const url=URL.createObjectURL(await response.blob());
    if(!live) { URL.revokeObjectURL(url); return; }
    // The one drawn before is let go once the next is drawn, never before: a browser reading it as the card refreshes
    // keeps it whole (#1723).
    setPicture(url); setWithheld(false);
   } else if(response?.status===409) {
    const body=await response.json().catch(()=>null);
    if(!live) return;
    if(body?.picture==='withheld') setWithheld(true); else readState();
   }
   timer=setTimeout(()=>void grab(),pictureEvery);
  };
  void grab();
  return ()=>{ live=false; left.abort(); clearTimeout(timer); setPicture(null); setWithheld(false); };
 },[awake,streaming,query,readState]);
 // Each picture is let go after the one that replaced it is drawn (and the last when the card goes): a blob still read
 // from the page's own address stays whole until then (#1723).
 useEffect(()=>()=>{ if(picture) URL.revokeObjectURL(picture); },[picture]);

 const wake=async()=>{
  if(waking||!canWake) return;
  setWaking(true); setRefusal(null);
  const response=await fetch('/api/agent-screen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent})}).catch(()=>null);
  const body=await response?.json().catch(()=>null);
  if(response?.ok&&body?.screen==='awake') {
   // The Screen was read asleep a moment before the wake: that answer, landing now, does not put it back to sleep.
   reads.fence();
   setRead(now=>({...(typeof now==='object'&&now?now:{control:'agent' as const}),state:'awake',refusal:null}));
   toast(t('screenAwakeToast',name),{icon:'monitor'});
  } else {
   setRefusal({reason:body?.reason==='busy'||body?.reason==='missing'?body.reason:'failed',...(typeof body?.busy==='string'?{busy:body.busy}:{})});
   readState();
  }
  setWaking(false);
 };

 const screen=typeof read==='object'&&read&&read.state!=='none'?read:null;
 const state=waking?'waking':screen?.state==='awake'?'awake':'asleep';
 const refused=refusal?<p className="scr-err" role="status">{t(refusalKeys[refusal.reason],refusal.busy??name)}</p>:null;

 // No Screen to show (none, not found, not read yet, or not readable): the reference's asleep frame, not a button. Until the
 // first read answers it says it is loading, never that nothing runs: a Screen may be awake.
 if(!screen) return <section className="dp-sec" aria-labelledby="scr-h"><h3 className="dp-label"><span id="scr-h">{t('agentScreen')}</span></h3>
  <div className="scr-card"><div className="scr-thumb is-static"><div className="scr is-off">
   <span className="scr__bar" aria-hidden="true"><span className="scr__dots"><i/><i/><i/></span><span className="scr__url" dir="ltr"/></span>
   <span className="scr__body"><span className="scr__off"><ShellIcon name="moon"/><span><span>{t(read===undefined?'agentScreenLoading':read==='unreadable'?'screenUnreadable':'agentScreenOff')}</span>{read==='unreadable'&&<> <TryAgain again={readState}/></>}</span></span></span>
  </div></div></div></section>;

 const can=state!=='asleep'||canWake;
 const pill=state==='asleep'?<><ShellIcon name="sun"/><span>{t('screenWake')}</span></>:state==='waking'?<span>{t('screenWakingPill')}</span>:<><ShellIcon name="eye"/><span>{t('screenWatch')}</span></>;
 const line=state==='asleep'?t('screenAsleepLine'):state==='awake'&&holding?t('screenControlLine'):null;
 const overlay=<span className="scr-ov" aria-hidden={can?'false':'true'}>
  {can?<span className="scr-ov__pill">{pill}</span>:null}
  {line?<span className="scr-ov__line">{line}</span>:null}
 </span>;
 const frame=<ScreenFrame state={state} picture={picture} withheld={withheld&&!holding} large={false} control={holding} t={t}/>;
 const watch=()=>setOpen(true);
 return <section className="dp-sec" aria-labelledby="scr-h">
  <h3 className="dp-label"><span id="scr-h">{t('agentScreen')}</span><ScreenStatus state={state} t={t}/></h3>
  <div className="scr-card">
   {can?<button ref={thumb} type="button" className="scr-thumb" aria-disabled={state==='waking'?'true':undefined} aria-haspopup={state==='awake'?'dialog':undefined}
    aria-label={state==='asleep'?t('screenWake'):state==='awake'?t('screenWatch'):t('screenWakingPill')}
    onClick={()=>{ if(state==='asleep') void wake(); else if(state==='awake') watch(); }}>{frame}{overlay}</button>
    :<div className="scr-thumb is-static">{frame}{overlay}</div>}
  </div>
  {refused}
  {open?<ScreenViewer company={company} agent={agent} name={name} state={state} picture={picture} withheld={withheld} canWake={canWake} refused={refused}
   onWake={()=>void wake()} onStale={readState} onLive={setStreaming} onControl={setHolding}
   onClosed={()=>{ setOpen(false); setStreaming(false); setHolding(false); readState(); thumb.current?.focus(); }}/>:null}
 </section>;
}

type T=ReturnType<typeof useI18n>['t'];
function ScreenStatus({state,t}:{state:'asleep'|'waking'|'awake',t:T}) {
 const dot=state==='asleep'?'dot--idle':state==='waking'?'dot--waking':'dot--working';
 return <span className="scr-st"><span className={`dot ${dot}`} aria-hidden="true"/>{t(state==='asleep'?'screenAsleep':state==='waking'?'screenWaking':'screenAwake')}</span>;
}

// The Screen drawn as the reference draws it (scrScreenHTML), at the card's size or the view's: its browser bar, and
// the Engine's own picture while awake, or the asleep and waking frames. The view's awake Screen has no drawn bar: the real
// desktop shows its own (#5401).
// In the view, `live` is the element the live stream is drawn in, over the last picture until the stream shows.
function ScreenFrame({state,picture,withheld,large,control=false,live,streaming=false,t}:{state:'asleep'|'waking'|'awake',picture:string|null,withheld:boolean,large:boolean,control?:boolean,live?:ReactNode,streaming?:boolean,t:T}) {
 let body;
 if(state==='asleep') body=<span className="scr__off"><ShellIcon name="moon"/><span>{t('screenOffBody')}</span></span>;
 else if(state==='waking') body=<span className="scr__off scr__off--waking"><span className="scr__wake"><i className="scr__ln" style={{'--w':'70%'} as CSSProperties}/><i className="scr__ln" style={{'--w':'48%'} as CSSProperties}/><i className="scr__ln" style={{'--w':'60%'} as CSSProperties}/></span><span>{t('screenWakingPill')}</span></span>;
 else if(withheld) body=<>{live}<span className="scr__off"><ShellIcon name="hand"/><span>{t('screenWithheld')}</span></span></>;
 else body=<>{live}{streaming?null:picture?<img className="scr__shot" src={picture} alt=""/>:<span className="scr__off"/>}</>;
 const bare=large&&state==='awake';
 return <div className={`scr${large?' scr--lg':''}${bare?' scr--bare':''}${state!=='awake'?' is-off':''}${control&&state==='awake'?' is-control':''}`} aria-hidden={live?undefined:'true'}>
  {bare?null:<span className="scr__bar"><span className="scr__dots"><i/><i/><i/></span><span className="scr__url" dir="ltr"/></span>}
  <span className="scr__body">{body}</span>
 </div>;
}

// The field a phone's keyboard opens on, out of sight over the Screen (#4709). While it has the focus the view takes the
// height the keyboard leaves (the page's own height does not change as a phone's keyboard opens), so the Screen stays in
// sight above it.
function ScreenField({ref,box,label,press,typing}:{ref:RefObject<HTMLTextAreaElement|null>,box:RefObject<HTMLDialogElement|null>,label:string,press:(keysym:number)=>void,typing:(open:boolean)=>void}) {
 useEffect(()=>{
  const field=ref.current, dialog=box.current, room=window.visualViewport;
  if(!field||!dialog) return;
  const stop=typeInto(field,press);
  const fit=()=>{ dialog.style.setProperty('--vw-room',`${room?.height??window.innerHeight}px`); dialog.style.setProperty('--vw-top',`${room?.offsetTop??0}px`); };
  const open=()=>{ typing(true); fit(); dialog.classList.add('is-typing'); room?.addEventListener('resize',fit); room?.addEventListener('scroll',fit); };
  const closed=()=>{ typing(false); dialog.classList.remove('is-typing'); room?.removeEventListener('resize',fit); room?.removeEventListener('scroll',fit); };
  field.addEventListener('focus',open); field.addEventListener('blur',closed);
  return ()=>{ stop(); closed(); field.removeEventListener('focus',open); field.removeEventListener('blur',closed); };
 },[ref,box,press,typing]);
 return <textarea ref={ref} className="vw-type" aria-label={label} tabIndex={-1} rows={1} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}/>;
}

function ScreenViewer({company,agent,name,state,picture,withheld,canWake,refused,onWake,onStale,onLive,onControl,onClosed}:{company:string,agent:string,name:string,state:'asleep'|'waking'|'awake',picture:string|null,withheld:boolean,canWake:boolean,refused:ReactNode,onWake:()=>void,onStale:()=>void,onLive:(live:boolean)=>void,onControl:(mine:boolean)=>void,onClosed:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const first=useRef<HTMLButtonElement|null>(null); const closeButton=useRef<HTMLButtonElement>(null);
 const takeButton=useRef<HTMLButtonElement|null>(null); const doneButton=useRef<HTMLButtonElement>(null);
 const target=useRef<HTMLDivElement>(null);
 const [leaving,setLeaving]=useState(false); const stopLeaving=useRef(()=>{});
 const focusLater=(button:RefObject<HTMLButtonElement|null>)=>requestAnimationFrame(()=>(button.current??closeButton.current)?.focus());
 const screen=useScreenLive({company,agent,on:state==='awake',label:t('screenCanvas',name),target,onStale},{
  taken:()=>toast(t('screenControlToast'),{icon:'hand'}),
  given:()=>{ toast(t('screenGaveBackToast',name),{icon:'hand'}); focusLater(takeButton); },
  refused:reason=>{ if(reason!=='held') toast(t('screenTakeFailed'),{icon:'hand'}); focusLater(takeButton); },
  // Closing the view says so in the reference's words; a drop, sleep, a Screen not found or leaving the page names no cause.
  lost:cause=>toast(t(cause==='closed'?'screenClosedToast':'screenControlBackToast',name),{icon:'hand'}),
 });
 const touch=useSyncExternalStore(onCoarse,()=>window.matchMedia(coarse).matches,()=>false);
 const field=useRef<HTMLTextAreaElement>(null);
 const mine=screen.control==='mine'; const other=screen.control==='other';
 useEffect(()=>{ onLive(screen.live); },[screen.live,onLive]);
 useEffect(()=>{ onControl(mine); },[mine,onControl]);
 useKeepsPage(mine);
 // The view is modal, so the page behind it is inert; the keyboard starts on its first action (openViewer): Take control
 // for a Member who may take it, Wake it on an asleep Screen for one who may wake it, else the close button.
 useLayoutEffect(()=>{
  if(box.current&&!box.current.open) box.current.showModal();
  (first.current??closeButton.current)?.focus();
  return ()=>stopLeaving.current();
 },[]);
 // Wake it leaves the view once the Screen wakes: the keyboard moves to the close button rather than out of the view.
 useEffect(()=>{ if(state!=='asleep'&&box.current&&!box.current.contains(document.activeElement)) closeButton.current?.focus(); },[state]);
 // The browser's own paste, by its keys or its menu, while in control: the view is modal, so it is always for the Screen.
 const pasting=useRef<'ctrl'|'meta'|null>(null); const {paste}=screen;
 useEffect(()=>{
  if(!mine) return;
  const pasted=(event:ClipboardEvent)=>{
   const held=pasting.current; pasting.current=null; event.preventDefault();
   const text=event.clipboardData?.getData('text/plain');
   if(!text) toast(t('screenPasteNoText'),{icon:'hand'});
   else if(!paste(text,held)) toast(t('screenPasteTooLong'),{icon:'hand'});
  };
  document.addEventListener('paste',pasted);
  return ()=>document.removeEventListener('paste',pasted);
 },[mine,paste,t]);
 // In control every key is the Screen's but these: the paste keys are left to the browser, which then gives the text, and F8
 // moves the keyboard between the Screen and Done. Escape pressed off the Screen goes to it as well.
 // Before that, the Enter that opened the view, still held down, does not go on to take control.
 const keys=(event:KeyboardEvent)=>{
  if(!mine) { if(event.repeat&&event.key==='Enter') event.preventDefault(); return; }
  if(event.key==='F8') { event.preventDefault(); event.stopPropagation(); if(document.activeElement===doneButton.current) screen.focus(); else doneButton.current?.focus(); }
  else if(pastes(event)) { pasting.current=event.metaKey?'meta':event.ctrlKey?'ctrl':null; event.stopPropagation(); }
 };
 // Closing while in control gives it back: the socket closes with the view, and the live stream says so as it ends.
 const close=()=>{
  const dialog=box.current; if(!dialog?.open||leaving) return;
  screen.closedByPerson();
  stopLeaving.current=leave(leaveMs,()=>setLeaving(true),()=>dialog.close());
 };
 // Hidden with the phone's own key, the keyboard leaves its field focused, and only a new focus opens it again.
 const openKeyboard=()=>{ field.current?.blur(); field.current?.focus({preventScroll:true}); };
 const awake=state==='awake'; const types=awake&&mine&&touch;
 const named=(key:string)=>t(key,'{0}').split('{0}').flatMap((part,at)=>at?[<bdi key={at}>{name}</bdi>,part]:[part]);
 let foot:ReactNode;
 // Asleep or waking up, the picture says so itself.
 if(!awake) foot=null;
 else if(other) foot=<div className="vw-mode"><b>{t('screenWatchingOnly')}</b><span>{screen.by?t('screenHeldBy',screen.by):t('screenHeldByOther')}</span></div>;
 else if(!canWake) foot=<div className="vw-mode"><b>{t('screenWatchingOnly')}</b><span>{t('screenFootViewer')}</span></div>;
 else if(mine) foot=<><div className={`vw-mode${screen.reconnecting?' is-lost':''}`} aria-live="polite">{screen.reconnecting?<><b>{t('screenConnectionLost')}</b><span>{t('screenReconnecting')}</span></>:<><b>{t('screenYouHaveControl')}</b><span>{t('screenFootControl',name)} {t(touch?'screenFootPaste':'screenFootKeys')}</span></>}</div>
  <span className="vw-foot__acts">{types?<button type="button" className="btn btn--secondary" onClick={openKeyboard}><ShellIcon name="keyboard"/><span>{t('screenKeyboard')}</span></button>:null}
   <button ref={doneButton} type="button" className="btn btn--primary" onClick={()=>screen.giveBack()}>{t('screenDone')}</button></span></>;
 else foot=<><div className="vw-mode" id="vw-take-t"><b>{t('screenWatchingOnly')}</b><span>{t('screenTakeBody',name)}</span></div>
  <span className="vw-foot__acts"><button ref={node=>{ takeButton.current=node; first.current=node; }} type="button" className="btn btn--primary" aria-describedby="vw-take-t"
    onClick={()=>screen.take()}><ShellIcon name="hand"/><span>{t('screenTake')}</span></button></span></>;
 // The live stream's element, drawn over the picture once a stream shows; gtmworks streams nothing while another person
 // holds control, so it stays empty then, over the withheld frame.
 const live=awake?<div ref={target} className={`scr__live${screen.live?'':' is-waiting'}`} dir="ltr"/>:undefined;
 return <dialog ref={box} className={`viewer${leaving?' is-closing':''}`} aria-labelledby="viewer-title"
  // Escape closes the view and must not reach the details panel's own Escape listener, which would close it too.
  // In control it is the Screen's key, wherever the keyboard is.
  onKeyDownCapture={keys}
  onKeyDown={event=>{ if(event.key!=='Escape') return; event.stopPropagation(); if(mine) { event.preventDefault(); screen.press(escapeKey); if(document.activeElement!==field.current) screen.focus(); } }}
  onCancel={event=>{ if(event.cancelable) { event.preventDefault(); if(!mine) close(); } }}
  // A press on the view's own buttons leaves the phone's keyboard open: closing it would give the view its height back, and
  // the button would move from under the finger before the press ends (#4709).
  // And the Screen keeps the keyboard of the person in control through a press beside it.
  onMouseDown={event=>{ const at=document.activeElement; if(at&&(at===field.current||mine&&target.current?.contains(at)&&!target.current.contains(event.target as Node))) event.preventDefault(); }}
  onClose={()=>{ stopLeaving.current(); setLeaving(false); screen.closedByPerson(); onClosed(); }}
  onClick={event=>{ if(event.target===event.currentTarget&&!mine) close(); }}>
  <div className="vw">
   <header className="vw__head"><AgentFace agent={agent} size={32}/>
    <div className="vw__titles"><h2 className="vw__title" id="viewer-title">{named('screenViewerTitle')}</h2></div>
    <button ref={closeButton} type="button" className="circle-btn" aria-label={t('screenClose')} onClick={close}><ShellIcon name="x"/></button>
   </header>
   <div className="vw__body"><div className="vw__stage">
    <div className="vw__screen"><ScreenFrame state={state} picture={picture} withheld={withheld&&!mine||other} large control={mine} live={live} streaming={screen.live} t={t}/>
     {types?<ScreenField ref={field} box={box} label={t('screenTypeField')} press={screen.press} typing={screen.typing}/>:null}</div>
    {state==='asleep'?<div className="vw-off"><p>{t('screenSleepNote',name)}</p>
     {canWake?<button ref={first} type="button" className="btn btn--primary" onClick={onWake}><ShellIcon name="sun"/><span>{t('screenWake')}</span></button>:null}
    </div>:null}
    {state==='asleep'?refused:null}
   </div></div>
   {foot&&<footer className="vw__foot">{foot}</footer>}
  </div>
 </dialog>;
}
