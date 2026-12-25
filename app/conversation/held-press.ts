import type { PointerEvent as Press } from 'react';

// A press on a button or a link of the thread that the thread slid from under the pointer (#5124). As a reply is stored its
// row comes and the working line goes, so what is pressed moves some pixels; the browser clicks only what the pointer is
// still over as it comes up, and the press would do nothing. A press whose pointer stayed where it went down is done on what
// it went down on. One the browser still clicks, one dragged away and one the browser cancelled (a scroll) are left to it,
// as is one with a key held (a link asked for in a new tab).
const still=10;
const middle=(element:Element)=>{ const box=element.getBoundingClientRect(); return {x:box.x+box.width/2,y:box.y+box.height/2}; };
let over=new AbortController();
export function holdPress(down:Press<HTMLElement>) {
 // A press whose end never reached the page is over once another begins.
 over.abort();
 const plain=down.button===0&&!down.ctrlKey&&!down.metaKey&&!down.shiftKey&&!down.altKey;
 const pressed=plain&&down.target instanceof Element?down.target.closest<HTMLElement>('button,a[href]'):null;
 if(!pressed) return;
 const {pointerId,clientX,clientY}=down; const from=middle(pressed);
 const held=over=new AbortController();
 const up=(event:PointerEvent)=>{
  if(event.pointerId!==pointerId) return;
  held.abort();
  if(event.type!=='pointerup'||!pressed.isConnected||Math.hypot(event.clientX-clientX,event.clientY-clientY)>still) return;
  const to=middle(pressed);
  // Its middle, as a pressed button may shrink a little where it stands.
  if(Math.hypot(to.x-from.x,to.y-from.y)<1||pressed.contains(document.elementFromPoint(event.clientX,event.clientY))) return;
  pressed.click();
 };
 for(const type of ['pointerup','pointercancel'] as const) window.addEventListener(type,up,{signal:held.signal});
}
