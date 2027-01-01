'use client';
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { handsOn } from '@/lib/quiet-moment';
import { unclaimed } from '@/lib/composer-focus';
import { messageBox } from '@/lib/message-letters';
import { prefersReducedMotion } from '@/lib/motion';

// The page that opens has the keyboard, as a document does that a browser opens (#5373). Here it does not by itself: a page scrolls
// in a box of its own, and the focus stays on the link that was pressed, or on nothing, where PageDown, Space and the arrows move
// nothing and Tab begins again at the app's menu. So the first such key goes to the page: its box takes the focus as the key goes
// down, and the browser itself does the rest.
const scrolling=['PageDown','PageUp','Home','End','ArrowDown','ArrowUp',' '];
const contentOf=()=>[...document.querySelectorAll<HTMLElement>('.app-content')].find(one=>one.clientHeight&&!one.closest('[inert]'));
/** The box around it that scrolls up and down now, which the browser's own keys then move. */
function scrollerOf(from:Element|null):HTMLElement|null {
 for(let one=from as HTMLElement|null;one;one=one.parentElement) if(one.scrollHeight>one.clientHeight+1&&/auto|scroll/.test(getComputedStyle(one).overflowY)) return one;
 return null;
}
/** The box the page scrolls in: the one its middle is in, wide enough to be the page and no list on it. */
function boxOf(content:HTMLElement) {
 const {left,top,width,height}=content.getBoundingClientRect(); const box=scrollerOf(document.elementFromPoint(left+width/2,top+height/2));
 return box&&content.contains(box)&&box.clientWidth*2>=content.clientWidth?box:null;
}
/** Focuses what is no control, for as long as the focus stays there. */
function giveKeys(box:HTMLElement) {
 if(!box.hasAttribute('tabindex')) { box.tabIndex=-1; box.addEventListener('blur',()=>box.removeAttribute('tabindex'),{once:true}); }
 box.dataset.hasKeys=''; box.addEventListener('blur',()=>{ delete box.dataset.hasKeys; },{once:true});
 box.focus({preventScroll:true});
}

// In a chat the message box has the cursor, and what is read stands above it: PageUp and PageDown turn it while the words
// written fit the box, where they have no page to turn themselves.
const turned=0.875, glides=400;
let aim:{view:HTMLElement,top:number,at:number}|null=null;
function turnChat(event:KeyboardEvent) {
 const field=event.target as HTMLTextAreaElement, view=field.closest('.chat')?.querySelector<HTMLElement>('.transcript');
 if(!view||field.scrollHeight>field.clientHeight+1) return;
 event.preventDefault();
 // A second press before the first has come to rest goes on from where that one was going.
 const now=performance.now(), from=aim&&aim.view===view&&now-aim.at<glides?aim.top:view.scrollTop;
 const top=Math.min(view.scrollHeight-view.clientHeight,Math.max(0,from+(event.key==='PageUp'?-1:1)*view.clientHeight*turned));
 aim={view,top,at:now}; view.scrollTo({top,behavior:prefersReducedMotion()?'auto':'smooth'});
}

const byLink=!!handsOn('keys',()=>true);
export function PageKeys() {
 const pathname=usePathname();
 // `opened`: the page has opened since the person last pressed or tabbed anywhere; `pressed`: where they last did press. A page
 // loaded from its address begins at the top of the app, as the browser has it, but for one a link of the page before opened in a document of its own (lib/quiet-moment.ts handsOn).
 const opened=useRef(false), loaded=useRef(byLink), pressed=useRef<Element|null>(null);
 useEffect(()=>{ opened.current=loaded.current; loaded.current=true; },[pathname]);
 useEffect(()=>{
  const press=(event:PointerEvent)=>{ opened.current=false; pressed.current=event.target as Element; };
  const key=(event:KeyboardEvent)=>{
   if(event.ctrlKey||event.metaKey||event.altKey) return;
   if(/^Page(Up|Down)$/.test(event.key)&&!event.shiftKey&&!event.defaultPrevented&&(event.target as Element).matches?.(messageBox)) { turnChat(event); return; }
   const tab=event.key==='Tab', first=opened.current, last=pressed.current; if(tab) { opened.current=false; pressed.current=null; }
   if(tab?event.shiftKey||!first:!scrolling.includes(event.key)) return;
   if(!unclaimed(event)) return;
   const at=document.activeElement===document.body?null:document.activeElement, content=contentOf(); if(!content) return;
   // Whether a key brought the focus where it is. `:focus-visible` cannot say: from this very key on it is so of what was clicked.
   const byKeys=!!at&&!at.contains(last), along=byKeys&&!!at.closest('#sidebar');
   if(tab) {
    // A row of the side panel opened by its key is gone on from along the list.
    if(!along&&!content.contains(at)) giveKeys(content);
    return;
   }
   // Space presses a button, and what stands in a box that scrolls moves that one, unless its page has just been opened from it.
   if(event.key===' '&&at&&!(at instanceof HTMLAnchorElement)||along||byKeys&&!first) return;
   if((!first||content.contains(at))&&scrollerOf(at??last)) return;
   const box=boxOf(content); if(box) giveKeys(box);
  };
  document.addEventListener('pointerdown',press,{capture:true,passive:true}); window.addEventListener('keydown',key);
  return ()=>{ document.removeEventListener('pointerdown',press,{capture:true}); window.removeEventListener('keydown',key); };
 },[]);
 return null;
}
