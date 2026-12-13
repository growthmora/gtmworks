'use client';
import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { useLeave } from '@/lib/motion';

// The one dialog a file opens large in (#195; design-reference: openPreview, the #preview close handler, closeDlg): a
// centred modal over the page with the file's name in its head beside its close cross, a body that scrolls between the
// head and an optional foot. A Library file (app/agent-file-preview) and an image chosen in the composer (#1327) both open
// in it. It opens modal, so the page behind is inert, with the keyboard on `focus` when given. Closing — the cross,
// Escape or a press on the backdrop — runs the reference's 190 ms leave and then `onClosed`, which gives the keyboard back
// to whatever opened it.
export function PreviewDialog({title,thumb,sub,foot,focus,onClosed,children}:{title:ReactNode,thumb?:ReactNode,sub?:ReactNode,foot?:ReactNode,focus?:RefObject<HTMLElement|null>,onClosed:()=>void,children:ReactNode}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const leaving=useLeave();
 const titleId=useId();
 useLayoutEffect(()=>{
  if(box.current&&!box.current.open) box.current.showModal();
  focus?.current?.focus();
 },[]); // eslint-disable-line react-hooks/exhaustive-deps -- opens once, with the keyboard where it starts
 const close=()=>leaving.close(()=>box.current?.close());
 return <dialog ref={box} className={`pv${leaving.closing?' is-closing':''}`} aria-labelledby={titleId}
  // Escape belongs to this dialog first: it must not reach a React listener of what is behind it (a dialog that holds
  // the composer), which would close that too. A listener on the document itself, as the details panel's (DetailsShell),
  // is not stopped by this and stands aside for an Escape inside an open dialog on its own (#1607).
  // Its cancel and close are its own too: React hands them on to a dialog that holds this one (a Card's window, #2984),
  // whose own handlers would close it as well.
  onKeyDown={event=>{ if(event.key==='Escape') event.stopPropagation(); }}
  onCancel={event=>{ event.stopPropagation(); if(event.cancelable) { event.preventDefault(); close(); } }} onClose={event=>{ event.stopPropagation(); onClosed(); }}
  onClick={event=>{ if(event.target===event.currentTarget) close(); }}>
  <div className="pv__inner">
   <header className="modal__head">
    {thumb}
    <div className="modal__titles">
     <h2 className="modal__title pv-title" id={titleId}>{title}</h2>
     {sub}
    </div>
    <button type="button" className="circle-btn" aria-label={t('sheetClose')} onClick={close}><ShellIcon name="x"/></button>
   </header>
   <div className="pv__body">{children}</div>
   {foot}
  </div>
 </dialog>;
}
