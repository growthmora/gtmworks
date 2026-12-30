'use client';
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { useLeave } from '@/lib/motion';

// The one dialog a file opens large in (#195; design-reference: openPreview, the #preview close handler, closeDlg): a
// centred modal over the page with the file's name in its head beside its close cross, a body that scrolls between the
// head and an optional foot. A Library file (app/agent-file-preview) and an image chosen in the composer (#1327) both open
// in it. It opens modal, so the page behind is inert, with the keyboard on `focus` when given. Closing — the cross,
// Escape or a press on the backdrop — runs the reference's 190 ms leave and then `onClosed`, which gives the keyboard back
// to whatever opened it.
// Where the file is one of several that stand together (a reply's pictures, the Library's list, a Task's files), `steps` puts the one
// before and the one after a press away, and Left and Right go to them (#5393). The dialog stays: only what is in it changes.
export type Steps={at:number,of:number,go:(by:1|-1)=>void};
/** The steps from the file at `at` of `list` to those beside it; none where it stands alone. */
export const stepsIn=<File,>(list:readonly File[],at:number,show:(file:File)=>void):Steps|undefined=>
 list.length>1&&at>=0?{at,of:list.length,go:by=>{ const next=list[at+by]; if(next) show(next); }}:undefined;
/** A press meant for this page: with a key held or another button, a link's file still opens as the browser opens it. */
export const pressedHere=(event:MouseEvent)=>event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;
export function PreviewDialog({title,thumb,sub,foot,focus,steps,onClosed,children}:{title:ReactNode,thumb?:ReactNode,sub?:ReactNode,foot?:ReactNode,focus?:RefObject<HTMLElement|null>,steps?:Steps,onClosed:()=>void,children:ReactNode}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const leaving=useLeave();
 const titleId=useId(); const next=useRef<HTMLButtonElement>(null); const at=steps?.at;
 useLayoutEffect(()=>{
  if(box.current&&!box.current.open) box.current.showModal();
  focus?.current?.focus();
 },[]); // eslint-disable-line react-hooks/exhaustive-deps -- opens once, with the keyboard where it starts
 // A step that took away what the keyboard was on (the file before had a Copy) leaves it in the dialog, or its keys would stop.
 useLayoutEffect(()=>{ if(at!==undefined&&!box.current?.contains(document.activeElement)) next.current?.focus(); },[at]);
 const turn=(event:KeyboardEvent)=>{
  if(!steps||event.key!=='ArrowRight'&&event.key!=='ArrowLeft'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey) return;
  // A table wider than the dialog scrolls sideways by the same keys once the keyboard is on it.
  if((event.target as HTMLElement).closest('.table-wrap')) return;
  event.preventDefault(); steps.go(event.key==='ArrowRight'?1:-1);
 };
 const step=(by:1|-1,label:string,ref?:RefObject<HTMLButtonElement|null>)=>steps&&<button ref={ref} type="button" className="circle-btn" aria-label={label} title={label}
  aria-disabled={steps.at+by<0||steps.at+by>=steps.of||undefined} onClick={()=>steps.go(by)}><ShellIcon name={by<0?'forward':'back'}/></button>;
 const close=()=>leaving.close(()=>box.current?.close());
 return <dialog ref={box} className={`pv${leaving.closing?' is-closing':''}`} aria-labelledby={titleId}
  // Escape belongs to this dialog first: it must not reach a React listener of what is behind it (a dialog that holds
  // the composer), which would close that too. A listener on the document itself, as the details panel's (DetailsShell),
  // is not stopped by this and stands aside for an Escape inside an open dialog on its own (#1607).
  // Its cancel and close are its own too: React hands them on to a dialog that holds this one (a Card's window, #2984),
  // whose own handlers would close it as well.
  onKeyDown={event=>{ if(event.key==='Escape') event.stopPropagation(); else turn(event); }}
  onCancel={event=>{ event.stopPropagation(); if(event.cancelable) { event.preventDefault(); close(); } }} onClose={event=>{ event.stopPropagation(); onClosed(); }}
  onClick={event=>{ if(event.target===event.currentTarget) close(); }}>
  <div className="pv__inner">
   <header className="modal__head">
    {thumb}
    <div className="modal__titles">
     <h2 className="modal__title pv-title" id={titleId}>{title}</h2>
     {sub}
    </div>
    {steps&&<span className="pv-steps" role="group" aria-label={t('fileStepAt',steps.at+1,steps.of)}>{step(-1,t('fileStepBefore'))}<span className="num" role="status">{steps.at+1} / {steps.of}</span>{step(1,t('fileStepNext'),next)}</span>}
    <button type="button" className="circle-btn" aria-label={t('sheetClose')} onClick={close}><ShellIcon name="x"/></button>
   </header>
   <div key={at} className="pv__body">{children}</div>
   {foot}
  </div>
 </dialog>;
}
