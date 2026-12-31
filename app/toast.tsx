'use client';
import './tokens.css';
import './toast.css';
import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { isolate } from '@/lib/bidi';
import { isUndo } from '@/lib/composer-undo.mjs';
import { leave } from '@/lib/motion';
import { broughtOver, goesOver } from '@/lib/quiet-moment';
import { topModal } from '@/lib/top-modal';

// `undoes`: it takes back what the person just did, so Ctrl+Z, or ⌘Z, presses it too (#5296).
type ToastAction={label:string,run:()=>void,undoes?:true};
// `from`: the page a toast raised as its page opens another was raised on (opensPage); its clock waits until the page
// shown is another one.
// `time`: how long it shows, where its raiser says (an update's turn, #3409); else as `toastTime` says.
type Toast={id:number,text:string,icon:ShellIconName,action?:ToastAction,from?:string,time?:number};
type ToastState={toast:Toast,leaving:boolean}|null;

// One toast at a time for the whole page (design-reference/app.js: toast). toastOut in toast.css runs 140ms.
let shown:ToastState=null;
let count=0;
let stop=()=>{};
const listeners=new Set<()=>void>();
// Toasts that wait for the one showing to leave (`inTurn`), oldest first.
const queue:Toast[]=[];
function show(next:ToastState) { const turn=next?undefined:queue.shift(); shown=turn?{toast:turn,leaving:false}:next; listeners.forEach(listener=>listener()); }
// What was said as the page went to one of the other door's (#5792, lib/quiet-moment.ts) is still said there: its words, as what its
// button does went with the page that made it.
const said='toast';
for(const [,{text,icon}] of broughtOver<Pick<Toast,'text'|'icon'>>(said)) shown={toast:{id:++count,text,icon},leaving:false};
goesOver(over=>{ if(shown&&!shown.leaving) over[said]={text:shown.toast.text,icon:shown.toast.icon}; });
function subscribe(listener:()=>void) { listeners.add(listener); return ()=>{ listeners.delete(listener); }; }

// The polite live region stays one element for the whole visit, so a toast is announced as a change to it. A modal
// dialog puts the rest of the page under it and makes it inert, so the region sits in the topmost modal one (lib/top-modal.ts): it moves
// when a toast is raised and whenever a dialog opens, closes or leaves the page with the region in it (Back from
// the card sheet unmounts it open), so a toast already showing follows the sheet in and survives it. The phone shell's open
// overlay (app/frame: the drawer, Lead's dock) is a modal dialog too and is treated the same (#4324): the keyboard it holds
// and a screen reader reach the toast's action inside it.
let region:HTMLDivElement|undefined;
function liveRegion() {
 if(!region) { region=document.createElement('div'); region.className='gw toast-host'; region.setAttribute('role','status'); region.setAttribute('aria-live','polite'); }
 return region;
}
function place() {
 const home=topModal()??document.querySelector('.app-layout > [aria-modal="true"]')??document.body;
 if(liveRegion().parentElement===home) return;
 home.append(liveRegion());
 // Moved, it says nothing of the pointer or the focus it lost: its clock goes on until they come back to it.
 if(on.size&&shown&&!shown.leaving) { on.clear(); startClock(shown.toast); }
}

// A new toast replaces the one showing and stops its clock, whichever step it is in. Its own clock starts once it is on
// the page (startClock): 2.8 seconds, or 6 with an action, before it leaves. A toast raised as its page opens another
// (`opensPage`: a drop the board refuses opens the Card it is about) starts its clock once that page is shown, so a page
// that takes longer to arrive than the toast's time still shows it there (#746).
// A toast with an action stays while the pointer or the focus is on it (#4435), and has its whole time again once both
// have left or its action is pressed; one whose raiser gave it a time (what its action takes back is timed too) keeps to that time.
// One of several told together (`inTurn`, #4908) replaces nothing: it waits until the toast showing has left.
export const toastTime={plain:2800,action:6000};
const on=new Set<'pointer'|'focus'>();
export function toast(text:string,{icon='check',action,opensPage=false,time,inTurn=false}:{icon?:ShellIconName,action?:ToastAction,opensPage?:boolean,time?:number,inTurn?:boolean}={}) {
 if(inTurn&&shown) { queue.push({id:++count,text,icon,action,time}); return; }
 place(); stop(); stop=()=>{}; on.clear();
 show({toast:{id:++count,text,icon,action,from:opensPage?location.pathname:undefined,time},leaving:false});
}

// A toast's time runs from the first frame the page draws after it is put on the page, not from the call (#561): a page
// busy drawing what an answer brought back can go seconds without a frame, and a toast timed from the call would come and
// go in them unseen. A page in a tab out of sight draws no frame either, so the toast waits there until the person comes
// back. What a toast's action can undo is timed the same way (afterDrawn), so the action never outlives what it undoes.
export function afterDrawn(ms:number,run:()=>void):()=>void {
 let timer:ReturnType<typeof setTimeout>|undefined;
 const frame=requestAnimationFrame(()=>{ timer=setTimeout(run,ms); });
 return ()=>{ cancelAnimationFrame(frame); clearTimeout(timer); };
}
// A clock it replaces is stopped first: a toast's effect can run after the next toast was raised (or twice, in
// development), and a clock left running would bring the old toast back over the new one.
function startClock(current:Toast) {
 stop(); stop=()=>{};
 if(on.size) return;
 stop=afterDrawn(current.time??(current.action?toastTime.action:toastTime.plain),()=>{ stop=leave(140,()=>show({toast:current,leaving:true}),()=>show(null)); });
}

// Take the toast away now, as an action on it does once it has taken the person where they were going.
export function dismissToast() {
 stop();
 show(null);
}

/** Whether a toast waits for the pointer and the focus on it: one with an action, whose raiser gave it no time. */
const waitsFor=(current:Toast)=>!!current.action&&current.time===undefined;
/** Its button pressed, by the pointer or by Ctrl+Z: it has its whole time again. */
function press(current:Toast) { if(waitsFor(current)) { on.clear(); startClock(current); } current.action?.run(); }
const writing=(target:EventTarget|null)=>target instanceof HTMLElement&&(target.isContentEditable||target.matches('input,textarea'));
/** An open whiteboard, whose Ctrl+Z is the map's own (whiteboards/canvas/canvas.tsx). */
const onMap=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.wb-beside');

export function ToastHost() {
  const state=useSyncExternalStore(subscribe,()=>shown,()=>null);
 const pathname=usePathname();
 // Each toast's clock starts when the host has put it on the page, and one raised as its page opens another once the
 // page shown is no longer the one it was raised on.
 const arrived=state&&!state.leaving&&(state.toast.from===undefined||state.toast.from!==pathname)?state.toast:null;
 useEffect(()=>{ if(arrived) startClock(arrived); },[arrived]);
 useEffect(()=>{
  place();
  const dialogs=new MutationObserver(place);
  dialogs.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-modal']});
  return ()=>{ dialogs.disconnect(); stop(); queue.length=0; show(null); liveRegion().remove(); };
 },[]);
 // Ctrl+Z, or ⌘Z, takes back the last thing done. While a toast offers to undo it that is the toast's button, once, wherever the
 // focus is: a field with the cursor in it has the key only for what was written there since.
 const undoing=state&&!state.leaving&&state.toast.action?.undoes?state.toast:null;
 useEffect(()=>{
  if(!undoing) return;
  let wrote=false, undone=false;
  const write=()=>{ wrote=true; };
  const key=(event:KeyboardEvent)=>{
   if(undone||!isUndo(event)||event.repeat||event.isComposing||wrote&&writing(event.target)||onMap(event.target)) return;
   event.preventDefault(); event.stopPropagation(); undone=true; press(undoing);
  };
  document.addEventListener('input',write,true); document.addEventListener('keydown',key,true);
  return ()=>{ document.removeEventListener('input',write,true); document.removeEventListener('keydown',key,true); };
 },[undoing]);
 if(!state) return null;
 const {toast:current,leaving}=state;
 const waits=waitsFor(current)&&!leaving;
 const come=(what:'pointer'|'focus')=>{ on.add(what); stop(); stop=()=>{}; };
 const gone=(what:'pointer'|'focus')=>{ if(on.delete(what)) startClock(current); };
 return createPortal(<div key={current.id} className={`toast${leaving?' is-leaving':''}`}
  {...(waits?{onPointerEnter:()=>come('pointer'),onPointerLeave:()=>gone('pointer'),onFocus:()=>come('focus'),onBlur:()=>gone('focus')}:{})}>
  <ShellIcon name={current.icon}/><span>{isolate(current.text,false)}</span>
  {current.action&&<button type="button" className="toast__act" aria-keyshortcuts={current.action.undoes&&'Control+Z Meta+Z'} onClick={()=>press(current)}>{current.action.label}</button>}
 </div>,liveRegion());
}
