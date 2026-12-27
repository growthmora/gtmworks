import type { PointerEvent as Press } from 'react';

// A press on a button, a link or a message of the thread that the thread slid from under the pointer (#5124). As a reply is
// stored its row comes and the working line goes, so what is pressed moves some pixels; the browser clicks only what the
// pointer is over as it comes up, and the press would do nothing, or a finger's tap would open the row of the message that
// came in its place. A press whose pointer stayed where it went down is done on what it went down on, and the browser's own
// click of it on anything else is let go. The browser makes a finger's click a moment after it lifted, so the thread can slide
// in between as well (#5347): that click is done on what was pressed too. One the browser still clicks, one dragged away and
// one the browser cancelled (a scroll) are left to it, as is one with a key held (a link asked for in a new tab).
const still=10;
// What a press does something on: a control, else the message whose row a phone's tap opens (reply-row.tsx `useOpenRow`).
const pressable='button,a[href],summary,.turn--agent.msg,.bubble--user,.msg-refs';
const middle=(element:Element)=>{ const box=element.getBoundingClientRect(); return {x:box.x+box.width/2,y:box.y+box.height/2}; };
const moved=(from:{x:number,y:number},to:{x:number,y:number})=>Math.hypot(to.x-from.x,to.y-from.y)>=1;
let over=new AbortController();
export function holdPress(down:Press<HTMLElement>) {
 // A press whose end never reached the page is over once another begins.
 over.abort();
 const plain=down.button===0&&!down.ctrlKey&&!down.metaKey&&!down.shiftKey&&!down.altKey;
 const pressed=plain&&down.target instanceof Element?down.target.closest<HTMLElement>(pressable):null;
 if(!pressed) return;
 const {pointerId,clientX,clientY}=down; const from=middle(pressed);
 const held=over=new AbortController();
 const up=(event:PointerEvent)=>{
  if(event.pointerId!==pointerId) return;
  held.abort();
  if(event.type!=='pointerup'||!pressed.isConnected||Math.hypot(event.clientX-clientX,event.clientY-clientY)>still) return;
  const to=middle(pressed);
  const stayed=pressed.contains(document.elementFromPoint(event.clientX,event.clientY));
  // Its middle, as a pressed button may shrink a little where it stands: one that stayed under something else is no slide.
  if(!stayed&&!moved(from,to)) return;
  if(!stayed) pressed.click();
  // The browser's click comes next, if at all: any press after this one ends the wait for it.
  const late=over=new AbortController();
  window.addEventListener('pointerdown',()=>late.abort(),{capture:true,signal:late.signal});
  window.addEventListener('click',click=>{
   if(!click.isTrusted||!click.detail) return;
   late.abort();
   // Another control of the same message may be under the finger by then.
   const slid=pressed.isConnected&&moved(to,middle(pressed))&&click.target instanceof Element&&click.target.closest(pressable)!==pressed;
   if(stayed&&!slid) return;
   click.preventDefault(); click.stopPropagation();
   if(stayed) pressed.click();
  },{capture:true,signal:late.signal});
 };
 for(const type of ['pointerup','pointercancel'] as const) window.addEventListener(type,up,{signal:held.signal});
}
