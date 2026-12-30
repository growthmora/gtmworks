import { useEffect, useRef } from 'react';

// Escape lets the board's chosen Tasks go (#4908; Hermes Desktop's board), and only once nothing nearer has it: an open menu,
// window or carried Task takes the key for itself, and a field being typed in is left first. What is open is read before anyone
// answers the key, as the part that takes it is gone from the page by the time the board hears it.
const nearer='dialog[open],:popover-open,[role="menu"],[role="listbox"],[role="dialog"]:not(#sidebar),[role="alertdialog"],.kcard--ghost';
const fields='input:not([type="checkbox"],[type="radio"]),textarea,select,[contenteditable]:not([contenteditable="false"])';
export function useEscapeClears(on:boolean,clear:()=>void) {
 const run=useRef(clear); useEffect(()=>{ run.current=clear; });
 useEffect(()=>{
  if(!on) return;
  let taken=false;
  const before=(event:KeyboardEvent)=>{ if(event.key==='Escape') taken=event.isComposing||!!document.querySelector(nearer); };
  const after=(event:KeyboardEvent)=>{
   if(event.key!=='Escape'||taken||event.defaultPrevented) return;
   const field=event.target instanceof HTMLElement?event.target.closest<HTMLElement>(fields):null;
   if(field) { if(!(field instanceof HTMLInputElement&&field.type==='search'&&field.value)) field.blur(); return; }
   event.preventDefault(); run.current();
  };
  window.addEventListener('keydown',before,true); window.addEventListener('keydown',after);
  return ()=>{ window.removeEventListener('keydown',before,true); window.removeEventListener('keydown',after); };
 },[on]);
}
