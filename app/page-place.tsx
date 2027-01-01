'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { broughtOver, goesOver, leaveBehind } from '@/lib/quiet-moment';

// Back and Forward bring a page back as far down as it was left (#5363), as a browser does for a page that scrolls by itself:
// these scroll inside a box of their own, which the browser's keeping does not cover. A page opened by a link stands at its
// top. What keeps its own place is not here: a chat (app/conversation/left-at.ts), the boards (app/board-place.ts), All
// conversations and Numbers. In this page's memory only, by address. A page that loads itself for a new version (#5814) brings them
// all along, and comes back as Back does; All conversations, whose place no storage of the tab keeps, is then brought to its own here
// too.
const boxes=['.sov-main','.ag-page','.lib-page','.wbl','.lgp','.app-content'];
// What a page holds may arrive after it is drawn, and move as it does: it is brought to its place, and held there until nothing on
// it is being read and it has stood there for a moment.
const placeWait=8000, stands=300;
const boxesOfOwn=['.cvp'], boxesAtLoad=[...boxes,...boxesOfOwn];
type Left={box:string,top:number};
// An address with nothing beside it was opened by a link: said as this page goes, over the place an earlier one left of it.
const mark='place:', left=new Map<string,Left|undefined>(broughtOver<Left>(mark));
const scrolledBox=(names:string[]):Left|undefined=>{
 for(const box of names) { const top=document.querySelector(box)?.scrollTop; if(top) return {box,top}; }
};
const here=()=>`${location.pathname}${location.search}`;
// The address Back or Forward is on its way to. Heard of from the start, so before the page's router hears: the Device app holds what a
// page is drawn from, and has it on screen again before the next one is told (#5792).
let coming=left.size?here():null;
if(typeof window!=='undefined') window.addEventListener('popstate',()=>{ coming=here(); });

export function PagePlace() {
 const pathname=usePathname(), search=useSearchParams().toString();
 // `shown`: the address drawn, whose place is noted; `putting`: it is being brought to its place, so a scroll the browser makes
 // meanwhile says nothing. `own`: the last place of a box that keeps its own.
 const shown=useRef(''), putting=useRef(false), own=useRef<Left&{at:string}>(null);
 useEffect(()=>{
  const note=({target:box}:Event)=>{
   // Nor does a page out of sight, or under the frame of the one on its way.
   if(!(box instanceof HTMLElement)||putting.current||!box.clientHeight||box.closest('[data-page-opening]')) return;
   const name=boxesAtLoad.find(each=>box.matches(each)); if(!name) return;
   // One that keeps its own place is noted beside, but where an earlier page's was brought along: that one goes on being used.
   if(boxes.includes(name)||left.get(shown.current)) left.set(shown.current,{box:name,top:box.scrollTop}); else own.current={at:shown.current,box:name,top:box.scrollTop};
  };
  const loads=goesOver(over=>{
   for(const [at,place] of left) over[mark+at]=place;
   // Under the frame of the page on its way, a box says it stands at its top: the last place seen of it is the one it was left at.
   const now=scrolledBox(boxesAtLoad), {at:of,...place}=own.current??{};
   if(now) over[mark+shown.current]=now; else if(of===shown.current) over[mark+of]=place;
   // One at its top says so, over what an earlier page left of the same address.
   else over[mark+shown.current]??=undefined;
  });
  // A page of the Device app and one of the server's load each other (#5793): Back finds these there too.
  const leaves=()=>leaveBehind([mark,'list-reach:']);
  window.addEventListener('pagehide',leaves);
  document.addEventListener('scroll',note,{capture:true,passive:true});
  return ()=>{ loads(); window.removeEventListener('pagehide',leaves); document.removeEventListener('scroll',note,{capture:true}); };
 },[]);
 useLayoutEffect(()=>{
  const at=here(), back=coming===at; shown.current=at; coming=null;
  // Opened by a link, it stands where it does now, and no longer where an earlier visit left it: a box at its top tells no scroll. One
  // whose address alone changed may be down the page still.
  if(!back) { const kept=scrolledBox(boxesOfOwn); left.set(at,scrolledBox(boxes)); own.current=kept?{at,...kept}:null; return; }
  const place=left.get(at);
  if(!place?.top) return;
  const until=performance.now()+placeWait; let frame=0, since=0; putting.current=true;
  const acts=['wheel','touchstart','keydown','pointerdown'] as const;
  const stop=()=>{ putting.current=false; cancelAnimationFrame(frame); for(const act of acts) window.removeEventListener(act,stop,{capture:true}); };
  const put=()=>{
   const box=document.querySelector<HTMLElement>(place.box), now=performance.now();
   if(box&&box.scrollTop!==place.top) box.scrollTop=place.top;
   if(!box||Math.abs(box.scrollTop-place.top)>=2||box.querySelector('[aria-busy="true"]')) since=0; else since||=now;
   // A list still read as far as it reached says so itself, however long that takes.
   if(since&&now-since>=stands||now>until&&!box?.matches('[aria-busy="true"]')) stop(); else frame=requestAnimationFrame(put);
  };
  for(const act of acts) window.addEventListener(act,stop,{capture:true,passive:true});
  put();
  return stop;
 },[pathname,search]);
 return null;
}
