'use client';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';

// `note`: one quiet line under the label; `off`: shown but not chosen, its note saying why; `apart`: a line before it
// (#1479; design-reference-conversation: the row's menu).
export type MoreMenuItem={key:string,icon:ShellIconName,label:string,run:()=>void,note?:string,off?:boolean,apart?:boolean};

// Where each arrow key, Home and End move the focus, from item `index` of `count` (as the account menu's do).
const moves:Record<string,(index:number,count:number)=>number>={ArrowDown:(i,n)=>(i+1)%n,ArrowUp:(i,n)=>(i-1+n)%n,Home:()=>0,End:(_,n)=>n-1};

// A "More" menu of a row or a sheet (design-reference-card: #cw-more, popHTML 'more'): the Card sheet's head (#670), a
// sidebar Conversation row and the chat head (#674) each have one, named by its `label`, with its button's `look`. The
// button opens the menu with the keyboard on the first item. Arrow Down and Up move through the items and wrap, Home and End go
// to the ends, Escape closes it back to the button without closing the Card, Tab closes it and moves on, and a press
// outside closes it. Choosing an item closes it, gives the button the keyboard back, then runs the item.
export function MoreMenu({items,label,look='circle-btn',className='more-menu'}:{items:MoreMenuItem[],label:string,look?:string,className?:string}) {
 const [open,setOpen]=useState(false); const id=useId(); const named=label;
 const box=useRef<HTMLDivElement>(null); const button=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open) return;
  box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  const outside=(event:PointerEvent)=>{ if(!box.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const close=()=>{ setOpen(false); button.current?.focus(); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  const move=moves[event.key]; if(!move) return;
  event.preventDefault();
  const list=[...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  list[move(list.indexOf(event.target as HTMLElement),list.length)]?.focus();
 };
 return <div ref={box} className={className}>
  <button ref={button} type="button" className={look} aria-label={named} title={named} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)}><ShellIcon name="dots"/></button>
  {open&&<div className="menu more-menu__pop" id={id} role="menu" aria-label={named} onKeyDown={keys}>
   {items.map(item=><Fragment key={item.key}>{item.apart&&<div className="menu__sep" role="separator"/>}<button type="button" className="menu__item" role="menuitem" aria-disabled={item.off||undefined} onClick={()=>{ if(item.off) return; close(); item.run(); }}><ShellIcon name={item.icon}/><span className="menu__t">{item.note?<><span>{item.label}</span><span className="menu__d">{item.note}</span></>:item.label}</span></button></Fragment>)}
  </div>}
 </div>;
}
