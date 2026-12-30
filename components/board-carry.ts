'use client';
import { prefersReducedMotion } from '@/lib/motion';
import { inEdgeBand, scrollAxes } from '@/lib/board-columns.mjs';
import type { Copy, Id } from './board-carry-store';

// The board carries a Task itself (#5415): the press, the threshold, the move, the frame, the drop and the cancel. Nothing
// is drawn by React while the hand moves: the copy is moved and leaned by its own `transform`, written by one frame step
// that reads first (what is under the pointer, what scrolls) and writes after. A resting hand asks for no frame.

type Point={x:number,y:number};
/** What is under the pointer: the place a carried Card would land, the Trash zone (#2161), and whether it is over the board's columns at all. */
export type Under={column:string|null,before:Id|null,trash:boolean,inside:boolean};
export type Box={left:number,top:number,width:number,height:number};
/** What the board does with what the hand does. */
export type Board={
 /** The Card a drawn Card's data-card-id names (#837). */ idOf:(raw:unknown)=>Id|null,
 pick:(id:Id,box:Box)=>void, read:(under:Under,at:Point)=>void,
 drop:(id:Id,under:Under,from:{left:number,top:number})=>void, cancel:(id:Id)=>void,
};

/** The board's columns, in their order. */
export const columnsOf=(scroller:HTMLElement)=>[...scroller.querySelectorAll<HTMLElement>(':scope > .col')];

// Within this many pixels of either edge of the board, a carried Card scrolls the columns (design-reference: dragMove), by
// 12px a sixtieth of a second, so a screen that draws twice as often does not scroll twice as fast. A late frame takes no
// longer step, so the board does not leap past where the hand is waiting for it.
const edge=72, sideways=12, sixtieth=1000/60;
// A column or the page scrolls within a fifth of its own edge, faster the nearer the pointer is to it and past it: up to
// this many pixels a millisecond at the edge itself (the speed the board has asked for since #247).
const share=0.2, fastest=2;

/** A part's box as laid out, without the lift or the press its own transform gives it. */
function boxOf(node:Element):Box {
 const drawn=node.getBoundingClientRect(), by=new DOMMatrix(getComputedStyle(node).transform);
 const width=drawn.width/by.a, height=drawn.height/by.d;
 return {left:drawn.left+(drawn.width-width)/2-by.e,top:drawn.top+(drawn.height-height)/2-by.f,width,height};
}

// The column a point on the board's own floor belongs to: the one it is under.
// On a board that snaps and scrolls, held at its edge until it has come to its end, the hand is past the last column, over
// the board's own padding: it is over that column, as at the start (#5474). Where the columns all fit, nothing moved under
// the hand, and beside them is no column.
function columnBeside(board:HTMLElement,{x,y}:Point,pastEnds:boolean) {
 const columns=columnsOf(board);
 const under=columns.find(each=>{ const box=each.getBoundingClientRect(); return x>=box.left&&x<=box.right&&y>box.bottom; });
 if(under||!pastEnds) return under;
 const first=columns[0], last=columns.at(-1);
 if(first&&x<first.getBoundingClientRect().left) return first;
 return last&&x>last.getBoundingClientRect().right?last:undefined;
}

// The place under a point: the column there, and the first Card whose middle is below it (null at the column's end). A column
// is as tall as its Cards: the board's floor under it is its end too (#5329). One hit test answers for the Trash zone too.
function underAt(board:HTMLElement,{x,y}:Point,carried:Id,idOf:Board['idOf'],snaps:boolean):Under&{over:HTMLElement|null} {
 const on=document.elementFromPoint(x,y) as HTMLElement|null;
 const inside=!!on&&board.contains(on);
 const column=on===board?columnBeside(board,{x,y},snaps&&board.scrollWidth>board.clientWidth):inside?on?.closest<HTMLElement>('.col'):undefined;
 const trash=!!on?.closest('[data-board-trash]');
 if(!column) return {column:null,before:null,trash,inside,over:null};
 const own=String(carried);
 const next=[...column.querySelectorAll<HTMLElement>('.kcard[data-card-id]')].find(card=>{ if(card.dataset.cardId===own) return false; const box=card.getBoundingClientRect(); return box.top+box.height/2>y; });
 return {column:column.getAttribute('data-column'),before:next?idOf(next.dataset.cardId):null,trash,inside,over:column};
}

// What scrolls around the board, the page first: where a part above the columns has room, the hand near its edge scrolls it.
function scrollersAround(board:HTMLElement):Element[] {
 const found:Element[]=[];
 for(let part=board.parentElement;part&&part!==document.scrollingElement;part=part.parentElement) {
  const style=getComputedStyle(part);
  if(/(auto|scroll|overlay)/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) found.unshift(part);
  if(style.position==='fixed') return found;
 }
 return document.scrollingElement?[document.scrollingElement,...found]:found;
}

// How fast a part scrolls on one axis, in pixels a millisecond: nothing without room that way, outside its edge band, or
// before the hand has moved that way, so a Task picked up beside an edge does not set it off.
function speed(at:number,low:number,high:number,here:number,room:number,went:{back:boolean,on:boolean}) {
 const band=(high-low)*share;
 if(here<room-0.5&&at>=high-band) return went.on?fastest*(at-(high-band))/band:0;
 if(here>0.5&&at<=low+band) return went.back?-fastest*(low+band-at)/band:0;
 return 0;
}

type Roll={part:Element,x:number,y:number};
// The first of them the hand is at the edge of, and how fast it goes. A box scrolls by itself only while the pointer is in
// its own edge bands, measured now, on the axis it has the most room to scroll: the board runs sideways even when a runner
// lays it a pixel shorter than its columns, and that spill must not hand a held Card the board's other axis (#249).
function rollOf(parts:Element[],at:Point,went:Went):Roll|null {
 for(const part of parts) {
  const page=part===document.scrollingElement;
  const box=page?{left:0,top:0,right:part.clientWidth,bottom:part.clientHeight,width:part.clientWidth,height:part.clientHeight}:part.getBoundingClientRect();
  const room={x:part.scrollWidth-part.clientWidth,y:part.scrollHeight-part.clientHeight};
  if(!inEdgeBand(box,at,scrollAxes(room))) continue;
  const x=speed(at.x,box.left,box.right,part.scrollLeft,room.x,went.x), y=speed(at.y,box.top,box.bottom,part.scrollTop,room.y,went.y);
  if(x||y) return {part,x,y};
 }
 return null;
}

type Went={x:{back:boolean,on:boolean},y:{back:boolean,on:boolean}};
const point=(event:MouseEvent|TouchEvent):Point=>{ const one='touches' in event?event.touches[0]:event; return {x:one.clientX,y:one.clientY}; };
const stopIt=(event:Event)=>event.preventDefault();
const stopClick=(event:Event)=>event.stopPropagation();
const unselect=()=>document.getSelection()?.removeAllRanges();

export function carrier() {
 let board:Board, columns:HTMLElement|null=null;
 // The press under way (null between them), the copy's element, and whether the board may have changed under the pointer.
 let hand:{stop:()=>void,changed:()=>void,shows:()=>void,up:boolean}|null=null, ghost:HTMLElement|null=null;
 // Whether a column refuses each Card, by the Card's own latest rule.
 const rules=new Map<Id,((to:string)=>boolean)|undefined>();
 // After a drag, the release must not open the Card (design-reference: MOT.swallow): a click on a Card within 60ms of the
 // hand's release is swallowed. The hand's own times are compared, not when the page got to them: on a slow laptop the
 // click of a release was heard later than that, and the browser followed the Card's link and loaded the app again.
 let released=-Infinity;
 const letGo=(event:Event)=>{ released=event.timeStamp; };
 // A Card given back with Escape is still under a hand that is down: its release, whenever it comes, opens nothing either.
 const stillDown={add:()=>{ for(const up of ['mouseup','touchend']) window.addEventListener(up,letGo,{capture:true,once:true}); for(const down of ['mousedown','touchstart']) window.addEventListener(down,stillDown.drop,{capture:true,once:true}); },
  drop:()=>{ for(const up of ['mouseup','touchend']) window.removeEventListener(up,letGo,true); for(const down of ['mousedown','touchstart']) window.removeEventListener(down,stillDown.drop,true); }};
 const cardOf=(id:Id)=>columns?.querySelector(`.kcard[data-card-id="${CSS.escape(String(id))}"]`)??null;

 // A mouse drags after 5px. A finger must rest on the card for a moment first: a quicker swipe belongs to the browser and
 // scrolls the board (a pointer event starts on touch too, and the browser then cancels it at about 24px).
 const press=(event:MouseEvent|TouchEvent,node:Element,id:Id)=>{
  const touch='touches' in event;
  if(hand||!columns||event.defaultPrevented||(touch?event.touches.length>1:event.button!==0)) return;
  const scroller=columns;
  // A finger's moves go to the element it came down on, even once a refresh has drawn that element away.
  const source:EventTarget=touch?event.target!:document;
  const from=point(event); let at=from;
  const went:Went={x:{back:false,on:false},y:{back:false,on:false}};
  let wait:number|undefined, frame=0, time=0, fresh=true, tilt=0, lastX=0, written='', box:Box={left:0,top:0,width:0,height:0};
  // Whether the board snapped to its columns when the Task was picked up, so the end gives that back: below 768px it does
  // (app/kanban-look.css).
  let snaps=false;
  // What scrolls, and the parts of a pixel not scrolled yet: of the board sideways, and of the column or page.
  const spare={side:0,x:0,y:0}; let around:Element[]=[]; let rolling:Element|null=null;

  const heading=(was:Point,now:Point)=>{ for(const axis of ['x','y'] as const) { if(now[axis]<was[axis]) went[axis].back=true; if(now[axis]>was[axis]) went[axis].on=true; } };
  // The copy follows the pointer and leans with its speed (#131; design-reference: dragMove); less motion, no lean.
  const shows=()=>{ if(!ghost) return;
   const next=`translate3d(${at.x-from.x}px, ${at.y-from.y}px, 0px)${prefersReducedMotion()?'':` rotate(${(2+tilt).toFixed(2)}deg) scale(1.03)`}`;
   if(next!==written) ghost.style.transform=written=next;
  };
  // What is under the pointer now: the Cards move under a resting hand when the board or a column scrolls, and the line and
  // the drop follow them.
  const read=()=>{ const under=underAt(scroller,at,id,board.idOf,snaps); board.read(under,at); return under; };
  let over:HTMLElement|null=null;
  const step=(now:number)=>{
   frame=0;
   const passed=time?Math.min(now-time,100):sixtieth;
   // Every read of the page first.
   if(fresh) { fresh=false; over=read().over; }
   const frameBox=scroller.getBoundingClientRect();
   const side=at.y<frameBox.top||at.y>frameBox.bottom?0:at.x<frameBox.left+edge?-1:at.x>frameBox.right-edge?1:0;
   const by=side&&(side<0?scroller.scrollLeft>0.5:scroller.scrollLeft<scroller.scrollWidth-scroller.clientWidth-0.5)?side*sideways*Math.min(passed/sixtieth,1):0;
   const body=over?.querySelector(':scope > .col__body');
   const roll=rollOf(body?[...around,body]:around,at,went);
   tilt=prefersReducedMotion()?0:Math.max(-6,Math.min(6,tilt*0.6+(at.x-lastX)*0.45)); lastX=at.x;
   if(Math.abs(tilt)<0.01) tilt=0;
   // Then every write. A part scrolled by less than a pixel keeps the rest for the next frame.
   shows();
   if(by) { spare.side+=by; const whole=Math.round(spare.side); spare.side-=whole; if(whole) scroller.scrollLeft+=whole; }
   if(roll) {
    if(roll.part!==rolling) { rolling=roll.part; spare.x=spare.y=0; }
    spare.x+=roll.x*passed; spare.y+=roll.y*passed;
    const left=Math.round(spare.x), top=Math.round(spare.y); spare.x-=left; spare.y-=top;
    if(left||top) roll.part.scrollBy({left,top,behavior:'instant'});
   } else rolling=null;
   if(tilt||by||roll) { time=now; wake(); } else time=0;
  };
  const wake=()=>{ frame||=requestAnimationFrame(step); };

  const begin=()=>{
   // A refresh may have drawn the Card anew, or away, since the press: it is picked up where it stands now.
   const source=node.isConnected?node:cardOf(id);
   if(!source) return end(null);
   clearTimeout(wait); hand!.up=true; box=boxOf(source); around=scrollersAround(scroller); lastX=at.x; heading(from,at);
   // The click that ends a drag reaches nothing, and no text is selected while it lasts.
   document.addEventListener('click',stopClick,true); unselect(); document.addEventListener('selectionchange',unselect);
   // A snapping board pulls each small step of the carry back to the column it left: it does not snap while a Task is held (#5474).
   snaps=getComputedStyle(scroller).scrollSnapType!=='none';
   if(snaps) scroller.style.scrollSnapType='none';
   board.pick(id,box); wake();
  };
  const move=(moved:Event)=>{
   const next=point(moved as MouseEvent|TouchEvent);
   if(!hand?.up) {
    at=next; const far=Math.hypot(at.x-from.x,at.y-from.y);
    if(touch) { if(far>8) end(null); } else if(far>5) begin();
    return;
   }
   if(moved.cancelable) moved.preventDefault();
   heading(at,next); at=next; fresh=true; wake();
  };
  // The end of the press, however it ends: 'drop' where it was let go, 'cancel' back to its place, null for no more.
  const end=(how:'drop'|'cancel'|null,by?:Event)=>{
   const up=hand?.up; hand=null;
   clearTimeout(wait); cancelAnimationFrame(frame);
   source.removeEventListener('touchmove',move); source.removeEventListener('mousemove',move); source.removeEventListener('touchend',drop); source.removeEventListener('mouseup',drop); source.removeEventListener('touchcancel',cancel);
   window.removeEventListener('resize',cancel); window.removeEventListener('visibilitychange',cancel); window.removeEventListener('dragstart',stopIt); window.removeEventListener('contextmenu',stopIt);
   document.removeEventListener('keydown',key);
   if(!up) return;
   // The click of this release comes after it, so the guards of it go a moment later.
   setTimeout(()=>{ if(hand?.up) return; document.removeEventListener('click',stopClick,true); document.removeEventListener('selectionchange',unselect); },50);
   // Where the Card is let go is read now, not taken from the last frame: a column or the board may have scrolled since (#4979).
   const under=how==='drop'?read():null;
   // Every end of a carry gives the board its snapping back, after that reading, as snapping moves it. Let go over a column,
   // the board rests on that one: the nearest may be its neighbour, with the Task just put down out of sight (#5474).
   if(snaps) {
    scroller.style.scrollSnapType='';
    if(under?.over) scroller.scrollLeft+=under.over.getBoundingClientRect().left-scroller.getBoundingClientRect().left;
   }
   if(!how) return;
   if(by&&how==='drop') letGo(by); else stillDown.add();
   if(under) board.drop(id,under,{left:box.left+at.x-from.x,top:box.top+at.y-from.y});
   else board.cancel(id);
  };
  const drop=(event:Event)=>end('drop',event);
  const cancel=()=>end('cancel');
  const key=(pressed:KeyboardEvent)=>{ if(pressed.code==='Escape') cancel(); };

  hand={up:false,shows,changed:()=>{ if(!hand?.up) return; fresh=true; wake(); },stop:()=>{ end(null); document.removeEventListener('click',stopClick,true); document.removeEventListener('selectionchange',unselect); }};
  if(touch) { source.addEventListener('touchmove',move,{passive:false}); source.addEventListener('touchend',drop); source.addEventListener('touchcancel',cancel); wait=window.setTimeout(begin,250); }
  else { source.addEventListener('mousemove',move,{passive:false}); source.addEventListener('mouseup',drop); }
  window.addEventListener('resize',cancel); window.addEventListener('visibilitychange',cancel); window.addEventListener('dragstart',stopIt); window.addEventListener('contextmenu',stopIt);
  document.addEventListener('keydown',key);
 };

 return {
  press,
  rule:(id:Id,rule?:(to:string)=>boolean)=>{ rules.set(id,rule); },
  refuses:(id:Id,column:string)=>!!rules.get(id)?.(column),
  // The board as now drawn: a refresh may have moved the Cards under a resting pointer.
  draws:(next:Board)=>{ board=next; hand?.changed(); },
  holds:(element:HTMLElement|null)=>{ ghost=element; hand?.shows(); },
  /** Listens for the board in this element, until what it answers is called: then nothing of a drag is left. */
  mount(scroller:HTMLElement) {
   columns=scroller;
   const swallow=(event:MouseEvent)=>{ if(event.timeStamp>released+60||!(event.target as Element|null)?.closest?.('.kcard')) return; released=-Infinity; event.preventDefault(); event.stopPropagation(); };
   // A listener on the window that may stop the scroll, there from the start: Safari on iOS heeds the one a press adds only then.
   const noop=()=>{};
   const scrolled=()=>hand?.changed();
   window.addEventListener('click',swallow,true); window.addEventListener('touchmove',noop,{passive:false}); window.addEventListener('scroll',scrolled,{capture:true,passive:true});
   return ()=>{ hand?.stop(); stillDown.drop(); window.removeEventListener('click',swallow,true); window.removeEventListener('touchmove',noop); window.removeEventListener('scroll',scrolled,true); };
  },
  // The copy flies back to its Card over 220ms (design-reference: dragEnd) and `done` when it has arrived; at once where the
  // Card is drawn no more. A Card out of the window is scrolled into it first; a Card that moved has no flight at all, so
  // nothing drags the board back to where it was (#556).
  home(copy:Copy,done:()=>void):(()=>void)|undefined {
   const card=cardOf(copy.id);
   if(!card||!ghost) { done(); return; }
   const seen=card.getBoundingClientRect();
   if(seen.bottom<=0||seen.right<=0||seen.top>=innerHeight||seen.left>=innerWidth) card.scrollIntoView({block:'center',inline:'center'});
   const to=boxOf(card);
   ghost.style.transition='transform 220ms var(--gw-ease-out)';
   ghost.style.transform=`translate3d(${to.left-copy.left}px, ${to.top-copy.top}px, 0px) rotate(0deg) scale(1)`;
   const timer=window.setTimeout(done,230);
   return ()=>clearTimeout(timer);
  },
 };
}
export type Carrier=ReturnType<typeof carrier>;
