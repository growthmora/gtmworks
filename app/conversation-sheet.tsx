'use client';
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { MoreMenuItems, useMoreMenu, type MoreMenuItem } from '@/app/more-menu';

/**
 * A Conversation row's ⋯ on a phone (#4435; the approved drawing, prototype/chats-list): a sheet from the bottom with the
 * facts the card shows beside a computer's panel and every act of the row, Done first. It is one of the phone shell's
 * overlays (ADR 0075): the drawer gives way to it and comes back when it closes, by an act, Close, a press above it, Escape or
 * the phone's Back (`sheet`, `setSheet`: app/frame.tsx). A long press on the row opens the same sheet. An act runs once the drawer is back and ⋯ has the focus.
 */
export function RowSheet({sheet,setSheet,label,items,onOpen,facts}:{sheet:string|null,setSheet:(row:string|null)=>void,label:string,items:MoreMenuItem[],onOpen?:(open:boolean)=>void,facts:(id:string)=>ReactNode}) {
 const {t}=useI18n(); const id=useId(); const open=sheet===id;
 const {box,button,toggle}=useMoreMenu({area:'.thread-row',instead:()=>setSheet(id)});
 const dialog=useRef<HTMLDialogElement>(null); const picked=useRef<MoreMenuItem|null>(null);
 // Where the press now on it began: above it, which closes it, or in it. The lift of the long press that opened it began on the
 // row, and presses nothing here.
 const began=useRef<'above'|'in'|null>(null);
 // The list holds still under it, as under a row's menu.
 const tell=useRef(onOpen); useEffect(()=>{ tell.current=onOpen; });
 useLayoutEffect(()=>{
  if(!open) return;
  if(!dialog.current?.open) dialog.current?.showModal();
  dialog.current?.querySelector<HTMLElement>('.menu__item')?.focus({preventScroll:true});
 },[open]);
 useEffect(()=>{
  if(!open) return;
  const opener=button.current;
  tell.current?.(true);
  return ()=>{
   tell.current?.(false); setSheet(null);
   opener?.focus({preventScroll:true});
   const item=picked.current; picked.current=null; item?.run();
  };
 },[open,setSheet,button]);
 const close=()=>setSheet(null);
 const first=[...items.filter(item=>item.key==='done').map(item=>({...item,apart:false})),...items.filter(item=>item.key!=='done')];
 return <div ref={box} className="more-menu thread-menu">
  <button ref={button} type="button" className="thread-more" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}><ShellIcon name="dots"/></button>
  {open&&createPortal(<div className="gw" style={{display:'contents'}}><dialog ref={dialog} className="thread-sheet" aria-labelledby={`${id}-title`} onClose={close}
    onPointerDownCapture={event=>{ began.current=event.target===event.currentTarget&&event.clientY<event.currentTarget.getBoundingClientRect().top?'above':'in'; }}
    onClickCapture={event=>{ const from=began.current; began.current=null; if(!from&&event.detail) { event.preventDefault(); event.stopPropagation(); } else if(from==='above'&&event.target===event.currentTarget) close(); }}>
   <div className="thread-sheet__head">{facts(id)}<button type="button" className="ibtn" aria-label={t('close')} onClick={close}><ShellIcon name="x"/></button></div>
   <div className="thread-sheet__list"><MoreMenuItems plain items={first} close={close} choose={item=>{ picked.current=item; }}/></div>
  </dialog></div>,document.body)}
 </div>;
}
