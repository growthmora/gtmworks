'use client';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { menuPlace } from '@/lib/menu-place.mjs';

// `note`: one quiet line under the label; `off`: shown but not chosen, its note saying why; `apart`: a line before it
// (#1479; design-reference-conversation: the row's menu).
// `danger`: drawn in the danger colour, for an act that cannot be taken back (#2535).
// `icon`: one of the shell's by its name, or a screen's own drawing; `keys`: the keys that do the same, shown at the end (#5148).
export type MoreMenuItem={key:string,icon:ShellIconName|ReactElement,keys?:string,label:string,run:()=>void,note?:string,off?:boolean,apart?:boolean,danger?:boolean};

// Where each arrow key, Home and End move the focus, from item `index` of `count` (as the account menu's do). `across`
// adds the sideways arrows, for a menu with a row of swatches (a project's colours).
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};
const acrossMoves:typeof moves={...moves,ArrowRight:moves.ArrowDown,ArrowLeft:moves.ArrowUp};

/** The items of an open menu, in order. */
export const menuItems=(menu:HTMLElement)=>[...menu.querySelectorAll<HTMLElement>(itemSelector)];
/** The keys of an open menu: `back` closes it and gives the focus back (Escape), `shut` closes it alone (Tab moves on). */
export function menuKeys(event:KeyboardEvent<HTMLElement>,{shut,back,across=false}:{shut:()=>void,back:()=>void,across?:boolean}) {
 if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); back(); return; }
 if(event.key==='Tab') { shut(); return; }
 const move=(across?acrossMoves:moves)[event.key]; if(!move) return;
 event.preventDefault();
 const list=menuItems(event.currentTarget);
 list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
}

export type Box={top:number,bottom:number,left:number,right:number};
/** A spot a menu is asked for at: `point` is the pointer's or the finger's, null for a key. */
export type Spot={target:Element,point:{x:number,y:number}|null,finger:boolean};
// How long a finger rests, and how far it may wander, for a long press (the half second of a phone's own menu).
const holdMs=500; const wander=10;
const itemSelector='[role^="menuitem"]';
const focusable='a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])';
// A text field takes the browser's menu (paste, spelling); a box, a radio or a button does not need it (#2535).
const fields='input:not([type="checkbox"],[type="radio"],[type="button"],[type="submit"],[type="reset"],[type="range"],[type="color"],[type="file"]),textarea,select,[contenteditable]:not([contenteditable="false"])';
const inField=(target:EventTarget|null)=>target instanceof Element&&!!target.closest(fields);

// The box a menu opens beside, for a point of the pointer: a menu below the point starts at it and a menu above it ends
// at it, as menuPlace's gap puts a menu under its button.
export const pointBox=(x:number,y:number):Box=>({top:y+4,bottom:y-4,left:x,right:x});
const inWindow=(value:number,most:number)=>Math.max(0,Math.min(value,most));
// Whether any of a menu is out of sight where the stylesheet put it: past the window, or cut by a part around it that
// clips what it holds (the side panel's scrolling list), #4072.
function isCut(element:Element) {
 let top=0, left=0, right=window.innerWidth, bottom=window.innerHeight;
 // A menu fixed to the window (the rail's More) is clipped by nothing around it.
 for(let up=getComputedStyle(element).position==='fixed'?null:element.parentElement;up;up=up.parentElement) {
  if(getComputedStyle(up).overflow==='visible') continue;
  const box=up.getBoundingClientRect();
  top=Math.max(top,box.top); left=Math.max(left,box.left); right=Math.min(right,box.right); bottom=Math.min(bottom,box.bottom);
 }
 const own=element.getBoundingClientRect();
 return own.top<top-1||own.left<left-1||own.right>right+1||own.bottom>bottom+1;
}
// The row's box for a key, the part of it the window shows: a message taller than the window opens its menu inside it.
const boxOf=(element:Element):Box=>{
 const {top,bottom,left,right}=element.getBoundingClientRect();
 return {top:inWindow(top,window.innerHeight),bottom:inWindow(bottom,window.innerHeight),left:inWindow(left,window.innerWidth),right:inWindow(right,window.innerWidth)};
};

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
 * at the pointer (at the part of the row with the focus for a key), held inside the window and mirrored right to left. The
 * browser's own menu stays on selected text, in a text field, with Shift held, on an empty spot, which no row answers, and on
 * a part the row names as `keep` (a link or an image in a reply's words, which have no ⋯ item for their own acts). A second
 * right-click moves the menu; Escape and a press outside close it and give the focus back to the row.
 *
 * A screen with one menu for many rows (the Kanban board's Tasks, #2535) gives `row`: `area` is then the whole place, and
 * the row is the nearest ancestor of the spot that matches `row`, which `of` names while the menu is open; a spot on no
 * row keeps the browser's menu. `longPress: false` is for a row a finger already drags by: the finger's long press then
 * opens nothing, and the browser's own menu does not come over the drag either.
 *
 * `instead`: a row that shows its items another way (a phone's sheet, app/conversation-sheet.tsx): every door calls it, and no
 * menu opens here.
 *
 * `spot`: a screen whose things are not rows of the page (an open whiteboard, #5148) says itself what a spot is, chooses it, and
 * answers the box its menu opens beside, or null to leave the browser's menu. The focus then goes back to `[data-more-focus]`.
 */
export function useMoreMenu({area,across=false,row:rowSelector,longPress=true,keep,instead,spot}:{area?:string,across?:boolean,row?:string,longPress?:boolean,keep?:string,instead?:()=>void,spot?:(at:Spot)=>Box|null}={}) {
 const says=useRef(spot); useEffect(()=>{ says.current=spot; });
 const other=useRef(instead); useEffect(()=>{ other.current=instead; });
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
  // A dialog the row holds (a reply's ⋯ sheet on a phone) is its own presentation of the menu: no second menu opens over it.
  const inDialog=(target:EventTarget|null)=>{ const dialog=target instanceof Element?target.closest('dialog'):null; return !!dialog&&element.contains(dialog); };
  // A key opens the menu at the part of the row that has the focus, else at the row: a reply taller than the window leaves no room around the row.
  const keyBox=(target:EventTarget|null,found:HTMLElement)=>{
   const part=target instanceof Element?target.closest<HTMLElement>(focusable):null;
   return boxOf(part&&part!==found&&found.contains(part)?part:found);
  };
  // `keep` is a part of the row that has its own menu in the browser (a link or an image in a reply's words): the row has no ⋯ item for its acts.
  const inKept=(target:EventTarget|null)=>!!keep&&target instanceof Element&&!!target.closest(keep)&&element.contains(target.closest(keep));
  const show=(where:Box,target:EventTarget|null,found:HTMLElement)=>{
   if(other.current) { other.current(); return; }
   row.current=found; setOf(found);
   back.current=target instanceof Element?target.closest<HTMLElement>(focusable):null;
   if(says.current||!back.current||!found.contains(back.current)) back.current=null;
   setAt(where); setOpens(was=>was+1); setOpen(true);
  };
  const boxAt=(target:EventTarget|null,point:Spot['point'],finger:boolean,found:HTMLElement)=>{
   if(says.current) return target instanceof Element?says.current({target,point,finger}):null;
   return point?pointBox(point.x,point.y):keyBox(target,found);
  };
  const stop=()=>{ window.clearTimeout(timer); timer=undefined; from=null; };
  const context=(event:MouseEvent)=>{
   // A key's own contextmenu event follows its keydown, which has already opened the menu.
   if(performance.now()-keyed<1000) { event.preventDefault(); return; }
   if(inPop(event.target)) { event.preventDefault(); return; }
   if(inDialog(event.target)) return;
   // A finger's long press makes the browser's own contextmenu (and ends the pointer's events): it is the long press, and the
   // word it selects is not a selection to keep.
   const finger=performance.now()-touched<1500;
   if(event.shiftKey&&!finger) return;
   if(!finger&&keepsBrowserMenu(event.target,event.clientX,event.clientY)) return;
   if(finger&&inField(event.target)) return;
   if(inKept(event.target)) return;
   const found=rowOf(event.target); if(!found) return;
   // A finger's long press on a row it drags by is the drag's: no menu, and not the browser's over the drag.
   if(finger&&!longPress) { event.preventDefault(); stop(); return; }
   const where=boxAt(event.target,{x:event.clientX,y:event.clientY},finger,found); if(!where) return;
   event.preventDefault(); stop();
   show(where,event.target,found);
  };
  const pressed=(event:globalThis.KeyboardEvent)=>{
   if(!(event.key==='ContextMenu'||(event.key==='F10'&&event.shiftKey))) return;
   if(inField(event.target)||inDialog(event.target)) return;
   const found=inPop(event.target)?element:rowOf(event.target); if(!found) return;
   const where=inPop(event.target)?null:boxAt(event.target,null,false,found); if(!where&&!inPop(event.target)) return;
   held=false; event.preventDefault(); keyed=performance.now();
   if(where) show(where,event.target,found);
  };
  const press=(event:PointerEvent)=>{
   // A pointer's press is no key's: the right-click that follows it is the person's own, however soon after a key it comes.
   held=false; keyed=-Infinity; stop();
   // A second finger is a pinch, never a long press.
   if(event.pointerType==='mouse'||!event.isPrimary||inPop(event.target)||inDialog(event.target)) return;
   if(inField(event.target)||inKept(event.target)) return;
   touched=performance.now();
   const found=rowOf(event.target); if(!found||!longPress) return;
   from={x:event.clientX,y:event.clientY};
   const target=event.target;
   timer=window.setTimeout(()=>{ if(!from) return; const where=boxAt(target,from,true,found); stop(); if(!where) return; held=true; show(where,target,found); },holdMs);
  };
  const drift=(event:PointerEvent)=>{ if(from&&Math.hypot(event.clientX-from.x,event.clientY-from.y)>wander) stop(); };
  // The lift of a long press is not a press of the link under the finger.
  const lift=(event:MouseEvent)=>{ if(held) { held=false; event.preventDefault(); event.stopPropagation(); } };
  // The finger that opened the menu no longer drags what is under it; where the screen says what a spot is, one that only
  // trembles while it rests does not either.
  const still=(event:TouchEvent)=>{ if(held||from&&says.current) event.stopPropagation(); };
  element.addEventListener('touchmove',still,{capture:true,passive:true});
  element.addEventListener('contextmenu',context); element.addEventListener('keydown',pressed);
  element.addEventListener('pointerdown',press); element.addEventListener('pointermove',drift);
  element.addEventListener('pointerup',stop); element.addEventListener('pointercancel',stop); element.addEventListener('click',lift,true);
  window.addEventListener('scroll',stop,true);
  return ()=>{
   stop();
   element.removeEventListener('touchmove',still,true);
   element.removeEventListener('contextmenu',context); element.removeEventListener('keydown',pressed);
   element.removeEventListener('pointerdown',press); element.removeEventListener('pointermove',drift);
   element.removeEventListener('pointerup',stop); element.removeEventListener('pointercancel',stop); element.removeEventListener('click',lift,true);
   window.removeEventListener('scroll',stop,true);
  };
 },[area,rowSelector,longPress,keep]);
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
 // Opened there it is also in the page's top layer (the Popover API), so no ancestor's mask, clip or stacking hides or covers
 // it (the transcript's fading edge and the box under it, #2534); opened under its ⋯ button it is the stylesheet's own, unless
 // that leaves part of it out of sight: then it is placed beside its button the same way, from the side the stylesheet chose.
 useLayoutEffect(()=>{
  const element=pop.current; if(!open||!element) return;
  let from=at, atEnd=false;
  if(!from) {
   // Moved from the pointer to the ⋯ button: the menu is the stylesheet's again, under its button.
   for(const name of ['position','inset','top','left','margin','maxHeight','animation']) element.style.removeProperty(name.replace(/[A-Z]/g,letter=>`-${letter.toLowerCase()}`));
   const opener=button.current; if(!opener) return;
   element.style.animation='none';
   const cut=isCut(element), own=element.getBoundingClientRect();
   element.style.animation='';
   if(!cut) return;
   from=boxOf(opener); atEnd=Math.abs(own.right-from.right)<Math.abs(own.left-from.left);
  }
  const beside=from;
  const layered=typeof element.showPopover==='function';
  if(layered) { element.setAttribute('popover','manual'); element.style.margin='0'; try { element.showPopover(); } catch { /* not shown in a layer: it stays in the page */ } }
  const place=()=>{
   Object.assign(element.style,{position:'fixed',inset:'auto',maxHeight:'none',animation:'none'});
   const rtl=getComputedStyle(element).direction==='rtl';
   const size={width:element.offsetWidth,height:element.scrollHeight+element.offsetHeight-element.clientHeight};
   // The anchor is where the pointer was: a window made smaller since keeps it inside the window.
   const edge=8; const view={width:window.innerWidth,height:window.innerHeight};
   const within=(value:number,most:number)=>Math.max(edge,Math.min(value,most-edge));
   const anchor={top:within(beside.top,view.height),bottom:within(beside.bottom,view.height),left:within(beside.left,view.width),right:within(beside.right,view.width)};
   const placed=menuPlace(anchor,size,view,{atEnd,rtl});
   Object.assign(element.style,{top:`${placed.top}px`,left:`${placed.left}px`,maxHeight:`${placed.height}px`});
   // Inside a transformed ancestor (a phone's sliding sidebar) fixed is not the window's: move by what it missed.
   const seen=element.getBoundingClientRect();
   Object.assign(element.style,{top:`${placed.top+placed.top-seen.top}px`,left:`${placed.left+placed.left-seen.left}px`,animation:''});
  };
  place();
  window.addEventListener('resize',place);
  return ()=>{
   window.removeEventListener('resize',place);
   if(!layered) return;
   try { if(element.matches(':popover-open')) element.hidePopover(); } catch { /* already gone with its row */ }
   element.removeAttribute('popover');
  };
 },[open,at,opens]);
 // A list sorted again moves the row in the page, and the browser then closes what hangs in it and drops its focus (#4138):
 // the menu is shown again where it was, with the keyboard on the item that had it.
 const item=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  const element=pop.current; if(!open||!element) return;
  const held=document.activeElement; item.current=element.contains(held)?held as HTMLElement:null;
  const take=(event:FocusEvent)=>{ item.current=event.target as HTMLElement; };
  element.addEventListener('focusin',take); return ()=>{ element.removeEventListener('focusin',take); item.current=null; };
 },[open]);
 useLayoutEffect(()=>{
  const element=pop.current; if(!open||!element) return;
  if(element.hasAttribute('popover')&&!element.matches(':popover-open')) element.showPopover();
  if(document.activeElement===document.body) item.current?.focus();
 });
 const close=()=>{ setOpen(false); if(at) giveBack(); else button.current?.focus(); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>menuKeys(event,{shut:()=>setOpen(false),back:close,across});
 // The ⋯ button opens the menu under itself, or moves one opened at the pointer there.
 const toggle=()=>{ if(other.current) { other.current(); return; } if(open&&!at) { setOpen(false); return; } setAt(null); setOpens(was=>was+1); setOpen(true); };
 const under=open&&!at;
 return {open,box,button,pop,close,keys,toggle,under,of};
}

/** The items of a "More" menu, as every menu of a row draws them: choosing one closes the menu, then runs it. `plain`: in a
 * sheet they are buttons of its dialog, not a menu's items; `choose` takes the chosen one in place of running it. */
export function MoreMenuItems({items,close,plain=false,choose=item=>item.run()}:{items:MoreMenuItem[],close:()=>void,plain?:boolean,choose?:(item:MoreMenuItem)=>void}) {
 return <>{items.map(item=><Fragment key={item.key}>{item.apart&&<div className="menu__sep" role="separator"/>}<button type="button" className={`menu__item${item.danger?' is-danger':''}`} role={plain?undefined:'menuitem'} aria-disabled={item.off||undefined} aria-keyshortcuts={item.keys?.replaceAll(' ','+').replace('Ctrl','Control')} onClick={()=>{ if(item.off) return; close(); choose(item); }}>{typeof item.icon==='string'?<ShellIcon name={item.icon}/>:item.icon}<span className="menu__t">{item.note?<><span>{item.label}</span><span className="menu__d">{item.note}</span></>:item.label}</span>{item.keys&&<kbd className="menu__keys" aria-hidden="true">{item.keys}</kbd>}</button></Fragment>)}</>;
}

// A "More" menu of a row or a sheet (design-reference-card: #cw-more, popHTML 'more'): the Card sheet's head (#670), a
// sidebar Conversation row and the chat head (#674) each have one, named by its `label`, with its button's `look`. The
// button opens the menu with the keyboard on the first item. Arrow Down and Up move through the items and wrap, Home and End go
// to the ends, Escape closes it back to the button without closing the Card, Tab closes it and moves on, and a press
// outside closes it. Choosing an item closes it, gives the button the keyboard back, then runs the item. `area` is the
// row's right-click, long press and key door to the same menu (useMoreMenu). `door` draws no ⋯ button: the row has none
// now (a selection's rows, #2533), and its menu opens only through `area`. `menuLabel` names the menu itself where it
// has a name of its own, apart from its button's (a queued message's), and `popClass` is a class of the menu.
export function MoreMenu({items,label,menuLabel=label,look='circle-btn',className='more-menu',popClass,area,door=false,onOpen}:{items:MoreMenuItem[],label:string,menuLabel?:string,look?:string,className?:string,popClass?:string,area?:string,door?:boolean,onOpen?:(open:boolean)=>void}) {
 const id=useId(); const named=label;
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu({area});
 // A list told that a menu of it is open holds still until it closes (app/recent-chats.tsx).
 const tell=useRef(onOpen); useEffect(()=>{ tell.current=onOpen; });
 useEffect(()=>{ if(!open) return; tell.current?.(true); return ()=>tell.current?.(false); },[open]);
 return <div ref={box} className={door?`${className} more-menu--door`:className}>
  {!door&&<button ref={button} type="button" className={look} aria-label={named} title={named} aria-haspopup="menu" aria-expanded={under} aria-controls={open?id:undefined} onClick={toggle}><ShellIcon name="dots"/></button>}
  {open&&<div ref={pop} className={`menu more-menu__pop${popClass?` ${popClass}`:''}`} id={id} role="menu" aria-label={menuLabel} onKeyDown={keys}>
   <MoreMenuItems items={items} close={close}/>
  </div>}
 </div>;
}
