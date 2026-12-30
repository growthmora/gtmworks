'use client';
import { useEffect } from 'react';

// Whether a phone's keyboard is open, said on the page (`<html data-keyboard>`) and on the Plan board's in its frame, so
// what is fixed at the foot steps aside for what is written. A phone's keyboard makes the page shorter (lib/phone-viewport.mjs)
// while a field has the focus; it is open until the page is that much taller again or turned. It is never told by the focus:
// a press on Save takes the focus from the field before the press has landed, and what came back at that moment moved Save
// from under the finger. A computer's window made shorter is a keyboard to nobody: its pointer is a mouse's.
const least=120;
const written=(at:Document):boolean=>{
 const field=at.activeElement;
 if(field instanceof HTMLIFrameElement) { try { return !!field.contentDocument&&written(field.contentDocument); } catch { return false; } }
 // A field of the frame's page is no instance of this page's classes.
 return !!field?.matches('textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"], [type="file"])');
};
export function KeyboardOpen() {
 useEffect(()=>{
  let width=window.innerWidth, tall=window.innerHeight, open=false;
  const say=()=>{ for(const root of [document,...[...document.querySelectorAll('iframe')].map(frame=>{ try { return frame.contentDocument; } catch { return null; } })]) root?.documentElement.toggleAttribute('data-keyboard',open); };
  const sized=()=>{
   const {innerWidth,innerHeight}=window;
   if(innerWidth!==width) { width=innerWidth; tall=innerHeight; if(open) { open=false; say(); } return; }
   tall=Math.max(tall,innerHeight);
   const now=tall-innerHeight>least&&(open||window.matchMedia('(pointer: coarse)').matches&&written(document));
   if(now!==open) { open=now; say(); }
  };
  window.addEventListener('resize',sized);
  return ()=>{ window.removeEventListener('resize',sized); open=false; say(); };
 },[]);
 return null;
}
