'use client';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { menuPlace } from '@/lib/menu-place.mjs';

// `note`: one quiet line under the label; `off`: shown but not chosen, its note saying why; `apart`: a line before it
// (#1479; design-reference-conversation: the row's menu).
// `danger`: drawn in the danger colour, for an act that cannot be taken back (#2535).
export type MoreMenuItem={key:string,icon:ShellIconName,label:string,run:()=>void,note?:string,off?:boolean,apart?:boolean,danger?:boolean};

// Where each arrow key, Home and End move the focus, from item `index` of `count` (as the account menu's do). `across`
// adds the sideways arrows, for a menu with a row of swatches (a project's colours).
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};
const acrossMoves:typeof moves={...moves,ArrowRight:moves.ArrowDown,ArrowLeft:moves.ArrowUp};

type Box={top:number,bottom:number,left:number,right:number};
// How long a finger rests, and how far it may wander, for a long press (the half second of a phone's own menu).
const holdMs=500; const wander=10;
const itemSelector='[role^="menuitem"]';
const focusable='a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])';
// A text field takes the browser's menu (paste, spelling); a box, a radio or a button does not need it (#2535).
const fields='input:not([type="checkbox"],[type="radio"],[type="button"],[type="submit"],[type="reset"],[type="range"],[type="color"],[type="file"]),textarea,select,[contenteditable]:not([contenteditable="false"])';
const inField=(target:EventTarget|null)=>target instanceof Element&&!!target.closest(fields);

// The box a menu opens beside, for a point of the pointer: a menu below the point starts at it and a menu above it ends
// at it, as menuPlace's gap puts a menu under its button.
const pointBox=(x:number,y:number):Box=>({top:y+4,bottom:y-4,left:x,right:x});
const boxOf=(element:Element):Box=>{ const {top,bottom,left,right}=element.getBoundingClientRect(); return {top,bottom,left,right}; };

// Where the browser's own menu stays (#2532; ADR 0053): in a text field, and over text that is selected.
function keepsBrowserMenu(target:EventTarget|null,x:number,y:number) {
 if(inField(target)) return true;
 const selection=window.getSelection();
 if(!selection||selection.isCollapsed||!selection.rangeCount) return false;
 return [...selection.getRangeAt(0).getClientRects()].some(rect=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom);
}

/**
 * The one opener of a "More" menu (#2532; ADR 0053): a right-click menu is a second door to the ⋯ menu, never a door of
 * its own, so every menu of a row opens through here, with the same items, keys and focus as from its ⋯ button.
 *
 * `area` is the selector of the row (its nearest ancestor that matches, else the first match of the page) that answers a
 * right-click, a long press on a touch screen, and Shift+F10 or the menu key on the focus inside it. The menu then opens
 * at the pointer (at the row's start for a key), held inside the window and mirrored right to left. The browser's own
 * menu stays on selected text, in a text field, with Shift held, and on an empty spot, which no row answers. A second
 * right-click moves the menu; Escape and a press outside close it and give the focus back to the row.
 *
 * A screen with one menu for many rows (the Kanban board's Tasks, #2535) gives `row`: `area` is then the whole place, and
 * the row is the nearest ancestor of the spot that matches `row`, which `of` names while the menu is open; a spot on no
 * row keeps the browser's menu. `longPress: false` is for a row a finger already drags by: the finger's long press then
 * opens nothing, and the browser's own menu does not come over the drag either.
 */
export function useMoreMenu({area,across=false,row:rowSelector,longPress=true}:{area?:string,across?:boolean,row?:string,longPress?:boolean}={}) {
 const [open,setOpen]=useState(false); const [at,setAt]=useState<Box|null>(null); const [of,setOf]=useState<HTMLElement|null>(null);
 const box=useRef<HTMLDivElement>(null); const button=useRef<HTMLButtonElement>(null); const pop=useRef<HTMLDivElement>(null);
 const row=useRef<HTMLElement|null>(null); const back=useRef<HTMLElement|null>(null); const opened=useRef(false);
 const [opens,setOpens]=useState(0);
 useEffect(()=>{ opened.current=open; },[open]);
 // The row's own focus: the part of it that held the keyboard, else its first part that can.
 const giveBack=()=>{
  const was=back.current; const element=was?.isConnected?was:row.current?.querySelector<HTMLElement>('[data-more-focus]')??row.current?.querySelector<HTMLElement>(focusable);
  element?.focus();
 };
 useEffect(()=>{
  const element=area&&box.current?(box.current.closest<HTMLElement>(area)??document.querySelector<HTMLElement>(area)):null;
  if(!element) return;
  row.current=element;
  // The row a spot belongs to: the whole area, or with `row` the nearest one of them; none for a spot on no row.
  const rowOf=(target:EventTarget|null)=>{
   if(!rowSelector) return element;
   const found=target instanceof Element?target.closest<HTMLElement>(rowSelector):null;
   return found&&element.contains(found)?found:null;
  };
  let keyed=-Infinity; let touched=-Infinity; let timer:number|undefined; let from:{x:number,y:number}|null=null; let held=false;
  const inPop=(target:EventTarget|null)=>target instanceof Node&&!!pop.current?.contains(target);
  const show=(where:Box,target:EventTarget|null,found:HTMLElement)=>{
   row.current=found; setOf(found);
   back.current=target instanceof Element?target.closest<HTMLElement>(focusable):null;
   if(!back.current||!found.contains(back.current)) back.current=null;
   setAt(where); setOpens(was=>was+1); setOpen(true);
  };
  const stop=()=>{ window.clearTimeout(timer); timer=undefined; from=null; };
  const context=(event:MouseEvent)=>{
   // A key's own contextmenu event follows its keydown, which has already opened the menu.
   if(performance.now()-keyed<1000) { event.preventDefault(); return; }
   if(inPop(event.target)) { event.preventDefault(); return; }
   // A finger's long press makes the browser's own contextmenu (and ends the pointer's events): it is the long press, and the
   // word it selects is not a selection to keep.
   const finger=performance.now()-touched<1500;
   if(event.shiftKey&&!finger) return;
   if(!finger&&keepsBrowserMenu(event.target,event.clientX,event.clientY)) return;
   if(finger&&inField(event.target)) return;
   const found=rowOf(event.target); if(!found) return;
   event.preventDefault(); stop();
   // A finger's long press on a row it drags by is the drag's: no menu, and not the browser's over the drag.
   if(finger&&!longPress) return;
   show(pointBox(event.clientX,event.clientY),event.target,found);
  };
  const pressed=(event:globalThis.KeyboardEvent)=>{
   if(!(event.key==='ContextMenu'||(event.key==='F10'&&event.shiftKey))) return;
   if(inField(event.target)) return;
   const found=inPop(event.target)?element:rowOf(event.target); if(!found) return;
   held=false; event.preventDefault(); keyed=performance.now();
   if(inPop(event.target)) return;
   show(boxOf(found),event.target,found);
  };
  const press=(event:PointerEvent)=>{
   held=false; stop();
   if(event.pointerType==='mouse'||inPop(event.target)) return;
   if(inField(event.target)) return;
   touched=performance.now();
   const found=rowOf(event.target); if(!found||!longPress) return;
   from={x:event.clientX,y:event.clientY};
   const target=event.target;
   timer=window.setTimeout(()=>{ if(!from) return; held=true; show(pointBox(from.x,from.y),target,found); stop(); },holdMs);
  };
  const drift=(event:PointerEvent)=>{ if(from&&Math.hypot(event.clientX-from.x,event.clientY-from.y)>wander) stop(); };
  // The lift of a long press is not a press of the link under the finger.
  const lift=(event:MouseEvent)=>{ if(held) { held=false; event.preventDefault(); event.stopPropagation(); } };
  element.addEventListener('contextmenu',context); element.addEventListener('keydown',pressed);
  element.addEventListener('pointerdown',press); element.addEventListener('pointermove',drift);
  element.addEventListener('pointerup',stop); element.addEventListener('pointercancel',stop); element.addEventListener('click',lift,true);
  window.addEventListener('scroll',stop,true);
  return ()=>{
   stop();
   element.removeEventListener('contextmenu',context); element.removeEventListener('keydown',pressed);
   element.removeEventListener('pointerdown',press); element.removeEventListener('pointermove',drift);
   element.removeEventListener('pointerup',stop); element.removeEventListener('pointercancel',stop); element.removeEventListener('click',lift,true);
   window.removeEventListener('scroll',stop,true);
  };
 },[area,rowSelector,longPress]);
 useEffect(()=>{
  if(!open) return;
  pop.current?.querySelector<HTMLElement>(itemSelector)?.focus();
  const outside=(event:PointerEvent)=>{
   if(box.current?.contains(event.target as Node)) return;
   setOpen(false);
   // A press on nothing that takes the focus would leave it on the page: the row has it back, as after Escape.
   if(at) window.setTimeout(()=>{ if(!opened.current&&(!document.activeElement||document.activeElement===document.body)) giveBack(); });
  };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[open,opens]);
 // Opened at a point or at the row: held inside the window, as every popover (lib/menu-place.mjs), whatever it sits in.
 useLayoutEffect(()=>{
  const element=pop.current; if(!open||!element) return;
  // Moved from the pointer to the ⋯ button: the menu is the stylesheet's again, under its button.
  if(!at) { for(const name of ['position','inset','top','left','maxHeight','animation']) element.style.removeProperty(name.replace(/[A-Z]/g,letter=>`-${letter.toLowerCase()}`)); return; }
  const place=()=>{
   Object.assign(element.style,{position:'fixed',inset:'auto',maxHeight:'none',animation:'none'});
   const rtl=getComputedStyle(element).direction==='rtl';
   const size={width:element.offsetWidth,height:element.scrollHeight+element.offsetHeight-element.clientHeight};
   // The anchor is where the pointer was: a window made smaller since keeps it inside the window.
   const edge=8; const view={width:window.innerWidth,height:window.innerHeight};
   const within=(value:number,most:number)=>Math.max(edge,Math.min(value,most-edge));
   const anchor={top:within(at.top,view.height),bottom:within(at.bottom,view.height),left:within(at.left,view.width),right:within(at.right,view.width)};
   const placed=menuPlace(anchor,size,view,{rtl});
   Object.assign(element.style,{top:`${placed.top}px`,left:`${placed.left}px`,maxHeight:`${placed.height}px`});
   // Inside a transformed ancestor (a phone's sliding sidebar) fixed is not the window's: move by what it missed.
   const seen=element.getBoundingClientRect();
   Object.assign(element.style,{top:`${placed.top+placed.top-seen.top}px`,left:`${placed.left+placed.left-seen.left}px`,animation:''});
  };
  place();
  window.addEventListener('resize',place);
  return ()=>window.removeEventListener('resize',place);
 },[open,at,opens]);
 const close=()=>{ setOpen(false); if(at) giveBack(); else button.current?.focus(); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  const move=(across?acrossMoves:moves)[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>(itemSelector)];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 // The ⋯ button opens the menu under itself, or moves one opened at the pointer there.
 const toggle=()=>{ if(open&&!at) { setOpen(false); return; } setAt(null); setOpens(was=>was+1); setOpen(true); };
 const under=open&&!at;
 return {open,box,button,pop,close,keys,toggle,under,of};
}

/** The items of a "More" menu, as every menu of a row draws them: choosing one closes the menu, then runs it. */
export function MoreMenuItems({items,close}:{items:MoreMenuItem[],close:()=>void}) {
 return <>{items.map(item=><Fragment key={item.key}>{item.apart&&<div className="menu__sep" role="separator"/>}<button type="button" className={`menu__item${item.danger?' is-danger':''}`} role="menuitem" aria-disabled={item.off||undefined} onClick={()=>{ if(item.off) return; close(); item.run(); }}><ShellIcon name={item.icon}/><span className="menu__t">{item.note?<><span>{item.label}</span><span className="menu__d">{item.note}</span></>:item.label}</span></button></Fragment>)}</>;
}

// A "More" menu of a row or a sheet (design-reference-card: #cw-more, popHTML 'more'): the Card sheet's head (#670), a
// sidebar Conversation row and the chat head (#674) each have one, named by its `label`, with its button's `look`. The
// button opens the menu with the keyboard on the first item. Arrow Down and Up move through the items and wrap, Home and End go
// to the ends, Escape closes it back to the button without closing the Card, Tab closes it and moves on, and a press
// outside closes it. Choosing an item closes it, gives the button the keyboard back, then runs the item. `area` is the
// row's right-click, long press and key door to the same menu (useMoreMenu). `door` draws no ⋯ button: the row has none
// now (a selection's rows, #2533), and its menu opens only through `area`.
export function MoreMenu({items,label,look='circle-btn',className='more-menu',area,door=false}:{items:MoreMenuItem[],label:string,look?:string,className?:string,area?:string,door?:boolean}) {
 const id=useId(); const named=label;
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu({area});
 return <div ref={box} className={door?`${className} more-menu--door`:className}>
  {!door&&<button ref={button} type="button" className={look} aria-label={named} title={named} aria-haspopup="menu" aria-expanded={under} aria-controls={open?id:undefined} onClick={toggle}><ShellIcon name="dots"/></button>}
  {open&&<div ref={pop} className="menu more-menu__pop" id={id} role="menu" aria-label={named} onKeyDown={keys}>
   <MoreMenuItems items={items} close={close}/>
  </div>}
 </div>;
}
