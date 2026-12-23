'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SettingsIcon } from './settings-icons';

// Whether a row is open (#4465), with the ref its body takes. An error that arrives in a closed row's body (a save still on
// its way when the person closed it) opens the row, so what went wrong is never out of sight.
export function useOpenRow<Body extends HTMLElement>(opened=false) {
 const [open,setOpen]=useState(opened); const body=useRef<Body>(null);
 useEffect(()=>{
  if(open||!body.current) return;
  const errors=new MutationObserver(changes=>{ if(changes.some(change=>[...change.addedNodes].some(node=>node instanceof Element&&(node.matches('[role="alert"]')||node.querySelector('[role="alert"]'))))) setOpen(true); });
  errors.observe(body.current,{childList:true,subtree:true});
  return ()=>errors.disconnect();
 },[open]);
 return {open,toggle:()=>setOpen(!open),show:()=>setOpen(true),body};
}

// The part of a list row that opens it in place (#4465): the row's name and its one grey line, with a chevron that says
// whether it is open. The row's own action (a switch, "Run now", "Give a key") stays beside it, and what waits one press
// away is drawn under it in the element `controls` names, kept in the page while hidden so what is typed or being saved
// there outlives a close. `id` names the title, which other controls of the row may point at.
export function RowOpener({id,title,line,open,onOpen,controls}:{id:string,title:ReactNode,line?:ReactNode,open:boolean,onOpen:()=>void,controls:string}) {
 return <button type="button" className="row-open" id={`${id}-more`} aria-expanded={open} aria-controls={controls} aria-labelledby={id} aria-describedby={line?`${id}-line`:undefined} onClick={onOpen}>
  <span className="panel-row__text"><span className="panel-row__t" id={id}>{title}</span>{line&&<span className="panel-row__d" id={`${id}-line`}>{line}</span>}</span>
  <RowChevron/>
 </button>;
}
export const RowChevron=()=><span className="row-open__chev" aria-hidden="true"><SettingsIcon name="down"/></span>;
