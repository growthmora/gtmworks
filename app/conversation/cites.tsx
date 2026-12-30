'use client';
// Cites in the transcript (#5034), a private Conversation's and a Team chat's alike: the bar over words selected in an
// Agent's reply, the card of each cite over the message that carries it, and the way from a card back to its words, and to any message by its number (#5083, ./answers.tsx). The
// tile and its comment are the box's (./cite-tile.tsx); how a cite travels in a message is lib/cites.mjs.
import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { maxCited, type Cite } from '@/lib/cites.mjs';
import { prefersReducedMotion } from '@/lib/motion';
import { citedRanges, replyBubble, selectedIn, typedRanges, type Selected } from './cite-words';

type Outcome='there'|'gone'|'changed'|'unread'|'left';
type Transcript={box:RefObject<HTMLDivElement|null>,older:()=>Promise<boolean>,hasOlder:boolean,reading:boolean,follow?:(atEnd:boolean)=>void};
/** What a message is sought for (#5082): the words `typed`, lit where it says them; once it is no longer `wanted` nothing is gone to. */
type Sought={typed:string,wanted:()=>boolean};
const Go=createContext<{cite:(cite:Cite)=>Promise<Outcome>,message:(id:number,sought?:Sought)=>Promise<Outcome>}|null>(null);
/** The way to a message of the transcript by its number, an older page read at a time (#5083). */
export const useGoTo=()=>use(Go)?.message;

// How long the words stay lit, how often the transcript is looked at while an older page someone else asked for lands, and how long a
// message that was read is waited for until it is drawn.
const litFor=2400, lookEvery=100, drawnWithin=3000;
const drawn=()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));

let putOut:(()=>void)|undefined;
function light(bubble:HTMLElement,ranges:Range[]=[],whole=!ranges.length) {
 putOut?.();
 const marks=typeof Highlight==='undefined'||!ranges.length?undefined:CSS.highlights;
 if(marks) marks.set('gw-cited',new Highlight(...ranges));
 // The bubble says so too: the only sign where the browser cannot light words alone.
 bubble.dataset.cited=marks&&!whole?'words':'';
 const timer=setTimeout(()=>putOut?.(),litFor);
 putOut=()=>{ clearTimeout(timer); marks?.delete('gw-cited'); delete bubble.dataset.cited; putOut=undefined; };
}

/** Around a chat's transcript: `cite` puts the selected words in the person's box, absent for a reader who writes nothing here.
 * `older` reads the messages before the oldest (`hasOlder`; `reading`: one is on its way), as the transcript's own way up does;
 * `newest` those said since the page last read them, asked first for a message sought that is not drawn, and answers their numbers, or null when they could not be read. */
export function CitePlace({box,older,hasOlder,reading,follow,newest,cite,children}:Transcript&{newest?:()=>Promise<readonly number[]|null>,cite?:(cite:Selected)=>void,children:ReactNode}) {
 const latest=useRef<Transcript>({box,older,hasOlder,reading,follow});
 useLayoutEffect(()=>{ latest.current={box,older,hasOlder,reading,follow}; });
 const press=useRef(0);
 useEffect(()=>()=>{ press.current++; putOut?.(); },[]);
 // A message is looked for among those drawn, an older page read at a time while there is one. `show` lights it and gives what took
 // the light, or null when the message is there and what was asked of it is not.
 const go=async(find:(view:HTMLElement)=>HTMLElement|null,show:(view:HTMLElement,found:HTMLElement)=>HTMLElement|null,sought?:Sought&{id:number}):Promise<Outcome>=>{
  const mine=++press.current;
  let read:readonly number[]|null=[], until=0;
  if(sought&&newest&&box.current&&!find(box.current)) { read=await newest().catch(()=>null); until=Date.now()+drawnWithin; await drawn(); }
  const held=!!sought&&!!read?.includes(sought.id);
  for(;;) {
   const view=latest.current.box.current; if(!view||mine!==press.current||sought&&!sought.wanted()) return 'left';
   const found=find(view);
   if(found) {
    const lit=show(view,found);
    if(!lit) return 'changed';
    // The keyboard goes with it, until it leaves the message.
    lit.tabIndex=-1; lit.focus({preventScroll:true});
    lit.addEventListener('blur',()=>lit.removeAttribute('tabindex'),{once:true});
    return 'there';
   }
   if(latest.current.reading||held&&Date.now()<until) { await new Promise(done=>setTimeout(done,lookEvery)); continue; }
   if(!latest.current.hasOlder) return !read||held?'unread':'gone';
   if(!await latest.current.older()&&!latest.current.reading) return mine===press.current?'unread':'left';
   await drawn();
  }
 };
 const ways={
  cite:(cited:Cite)=>go(view=>replyBubble(view,cited.reply),(view,bubble)=>{
   const ranges=citedRanges(bubble,cited); if(!ranges) return null;
   latest.current.follow?.(false); scrollToQuote(view,ranges[0]); light(bubble,ranges);
   return bubble;
  }),
  message:(id:number,sought?:Sought)=>go(view=>view.querySelector<HTMLElement>(`li:is([data-prompt="${id}"],[data-reply="${id}"])`),(view,message)=>{
   const words=sought&&message.querySelector<HTMLElement>(':is(.bubble--user,.bubble--agent)'); const ranges=words?typedRanges(words,sought.typed):[];
   latest.current.follow?.(false);
   if(ranges[0]) scrollToQuote(view,ranges[0],true); else bringUp(view,message.getBoundingClientRect().top,!!sought);
   light(message,ranges,true);
   return message;
  },sought&&{...sought,id})};
 return <Go value={ways}>{children}{cite&&<CiteBar box={box} cite={cite}/>}</Go>;
}

// A quote is brought to the upper part of the transcript, under the head and the line that keeps a prompt in view; one drawn past
// the edge of a wide table or a line of code is brought into it.
// `atOnce` for a message come to from another page: a slow scroll from the chat's end is still at the end when the line that says it
// is looked for goes, and the place kept there takes the reader back (../c/[slug]/team/[agent]/team-place.ts).
function scrollToQuote(view:HTMLElement,range:Range,atOnce=false) {
 const inside=range.startContainer.parentElement?.closest<HTMLElement>('.table-wrap,pre');
 if(inside) { const at=range.getBoundingClientRect(), frame=inside.getBoundingClientRect(); if(at.left<frame.left||at.left>frame.right-24) inside.scrollLeft+=at.left-frame.left-24; }
 bringUp(view,range.getBoundingClientRect().top,atOnce);
}
function bringUp(view:HTMLElement,at:number,atOnce=false) {
 const top=view.scrollTop+at-view.getBoundingClientRect().top-Math.max(view.clientHeight*0.25,parseFloat(getComputedStyle(view).paddingTop)+48);
 view.scrollTo({top:Math.max(0,top),behavior:atOnce||prefersReducedMotion()?'auto':'smooth'});
}

// The bar by the words selected: over them for a mouse or the keyboard, under them where a finger's own menu is over them.
// It waits for the pointer to let go, follows the words as the chat scrolls, and goes with the selection or with Escape,
// which leaves the words selected.
function CiteBar({box,cite}:{box:RefObject<HTMLDivElement|null>,cite:(cite:Selected)=>void}) {
 const {t}=useI18n();
 const [shown,setShown]=useState<{cite:Selected,range:Range}|null>(null);
 const bar=useRef<HTMLDivElement>(null); const pressed=useRef(false);
 useEffect(()=>{
  let held=false, frame=0; let last:unknown[]=[];
  const read=()=>{
   frame=0; if(held||pressed.current) return;
   const selection=document.getSelection(); const view=box.current;
   const now=[selection?.anchorNode,selection?.anchorOffset,selection?.focusNode,selection?.focusOffset];
   // The same selection says nothing new: it was read already, or Escape closed its bar.
   if(now.every((each,at)=>each===last[at])) return;
   last=now; setShown(view?selectedIn(view,selection):null);
  };
  const soon=()=>{ if(!frame) frame=requestAnimationFrame(read); };
  const down=(event:PointerEvent)=>{ if(event.pointerType==='mouse'&&!bar.current?.contains(event.target as Node)) held=true; };
  const up=()=>{ held=false; soon(); };
  const key=(event:KeyboardEvent)=>{
   if(!bar.current) return;
   if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setShown(null); }
   // The bar is drawn over the page, so the keyboard is led to it.
   else if(event.key==='Tab'&&!event.shiftKey&&!bar.current.contains(document.activeElement)) { const button=bar.current.querySelector<HTMLButtonElement>('button:not(:disabled)'); if(button) { event.preventDefault(); button.focus(); } }
  };
  document.addEventListener('selectionchange',soon); document.addEventListener('pointerdown',down,true);
  document.addEventListener('pointerup',up,true); document.addEventListener('pointercancel',up,true);
  window.addEventListener('keydown',key,true);
  return ()=>{
   cancelAnimationFrame(frame);
   document.removeEventListener('selectionchange',soon); document.removeEventListener('pointerdown',down,true);
   document.removeEventListener('pointerup',up,true); document.removeEventListener('pointercancel',up,true);
   window.removeEventListener('keydown',key,true);
  };
 },[box]);
 useLayoutEffect(()=>{
  const own=bar.current, view=box.current; if(!shown||!own||!view) return;
  const place=()=>{
   const words=shown.range.getBoundingClientRect(), frame=view.getBoundingClientRect();
   const head=frame.top+(parseFloat(getComputedStyle(view).paddingTop)||0);
   const {width,height}=own.getBoundingClientRect(); const finger=matchMedia('(pointer: coarse)').matches; const gap=finger?28:8;
   const over=words.top-height-gap; const under=words.bottom+gap;
   const top=finger?(under+height<=frame.bottom?under:over):(over>=head-24?over:under);
   own.style.top=`${Math.min(Math.max(top,head-24),frame.bottom-height-8)}px`;
   own.style.left=`${Math.min(Math.max(words.left+words.width/2-width/2,frame.left+8),frame.right-width-8)}px`;
   own.style.visibility=!shown.range.startContainer.isConnected||words.bottom<frame.top||words.top>frame.bottom?'hidden':'';
  };
  place();
  view.addEventListener('scroll',place,{passive:true}); window.addEventListener('resize',place);
  return ()=>{ view.removeEventListener('scroll',place); window.removeEventListener('resize',place); };
 },[shown,box]);
 if(!shown) return null;
 const tooLong=shown.cite.quote.length>maxCited;
 // A press on the bar never lets go of the words before it is a press on the button.
 return createPortal(<div className="gw" style={{display:'contents'}}><div ref={bar} className="cite-bar" role="toolbar" aria-label={t('citeBar')}
  onPointerDown={()=>{ pressed.current=true; addEventListener('pointerup',()=>setTimeout(()=>{ pressed.current=false; }),{once:true}); }} onMouseDown={event=>event.preventDefault()}>
  <button type="button" className="cite-bar__b" disabled={tooLong} aria-describedby={tooLong?'cite-long':undefined} onClick={()=>{ setShown(null); document.getSelection()?.removeAllRanges(); cite(shown.cite); }}><ShellIcon name="quote"/>{t('cite')}</button>
  {tooLong&&<span id="cite-long" className="cite-bar__m" role="status">{t('citeTooLong',new Intl.NumberFormat('en').format(maxCited))}</span>}
 </div></div>,document.body);
}

/** The cites of a sent message, each a card over its words: the quote and the person's comment. Pressed, it goes to the words. */
export function CiteCards({cites}:{cites:readonly Cite[]}) {
 const {t}=useI18n();
 return cites.length?<ul className="cites" aria-label={t('citeList')}>{cites.map((cite,at)=><li key={at}><CiteCard cite={cite}/></li>)}</ul>:null;
}
const wentWords={gone:'citeGone',changed:'citeChanged',unread:'citeUnread'} as const;
function CiteCard({cite}:{cite:Cite}) {
 const {t}=useI18n(); const go=use(Go);
 const [busy,setBusy]=useState(false); const [went,setWent]=useState<keyof typeof wentWords|null>(null);
 const words=<><span className="cite__q"><ShellIcon name="quote"/><bdi className="cite__w" dir="auto">{cite.quote}</bdi></span>
  {cite.comment&&<bdi className="cite__c" dir="auto">{cite.comment}</bdi>}</>;
 if(!go) return <div className="cite">{words}</div>;
 const press=async()=>{
  if(busy) return;
  setBusy(true); setWent(null);
  const answer=await go.cite(cite).catch(()=>'unread' as const);
  setBusy(false); setWent(answer==='there'||answer==='left'?null:answer);
 };
 return <><button type="button" className="cite" title={t('citeGo')} aria-busy={busy||undefined} onClick={()=>void press()}>{words}<span className="sr-only">{t('citeGo')}</span></button>
  <p className="cite__m" role="status">{busy?t('citeLooking'):went&&t(wentWords[went])}</p></>;
}
