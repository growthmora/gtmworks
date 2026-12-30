'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { walkMenu } from '@/lib/menu-keys';

/** A menu under or over its button, whether it is open, and the keys it is read with: the focus goes to its checked item as it
 * opens, arrows walk it, and Escape and a press outside close it. */
export function useMenu() {
 const [open,setOpen]=useState(false); const buttonRef=useRef<HTMLButtonElement>(null); const menuRef=useRef<HTMLDivElement>(null); const id=useId();
 useEffect(()=>{
  if(!open) return;
  focusMenu(menuRef.current);
  const outside=(event:PointerEvent)=>{ if(!menuRef.current?.contains(event.target as Node)&&!buttonRef.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); buttonRef.current?.focus(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  walkMenu(event,'[role^="menuitem"]');
 };
 const close=()=>{ setOpen(false); buttonRef.current?.focus(); };
 return {open,setOpen,buttonRef,menuRef,id,keys,close};
}
/** The focus on the menu's checked item, else its first. */
export function focusMenu(menu:HTMLElement|null) {
 (menu?.querySelector<HTMLElement>('[aria-checked="true"]:not([aria-disabled="true"])')??menu?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])'))?.focus();
}
