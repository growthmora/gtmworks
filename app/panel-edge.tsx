'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { useI18n } from '@/lib/i18n-client';
import { panelWidths, withinPanel } from '@/lib/panel-cookies';

// The side panel's edge (#4436; the approved drawing, prototype/chats-list): dragged, or moved by the arrow keys (Shift for a
// longer step, Home and End for the ends), it sets how wide the panel is, and a double-click gives the panel its own width
// back. `set` draws a width (null: the panel's own) and, with `keep`, keeps it on this device. The frame may show the panel
// narrower than the width kept, so a small window leaves the page its room: the edge starts from, says and keeps the width
// shown, and a move that shows no other width leaves the one kept as it was.
export function PanelEdge({kept,set}:{kept:number|null,set:(width:number|null,keep:boolean)=>void}) {
 const {t}=useI18n(); const edge=useRef<HTMLDivElement>(null);
 const [shown,setShown]=useState<number>(kept??panelWidths.wide);
 const [dragging,setDragging]=useState(false);
 const drag=useRef<{x:number,from:number,kept:number|null,to:number|null}|null>(null);
 const panelWidth=()=>edge.current?.parentElement?.offsetWidth??0;
 useEffect(()=>{
  const panel=edge.current?.parentElement; if(!panel) return;
  // No width is a panel that is not drawn (folded): the last one stands.
  const watch=new ResizeObserver(()=>{ if(panel.offsetWidth) setShown(panel.offsetWidth); });
  watch.observe(panel); return ()=>watch.disconnect();
 },[]);
 const settle=(to:number,from:number,was:number|null)=>{
  flushSync(()=>set(to,false));
  const now=panelWidth(); if(now===from) set(was,false); else set(now,true);
 };
 const start=(event:PointerEvent<HTMLDivElement>)=>{
  if(event.button) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.current={x:event.clientX,from:panelWidth(),kept,to:null};
 };
 const move=(event:PointerEvent<HTMLDivElement>)=>{
  const at=drag.current; if(!at||at.to===null&&Math.abs(event.clientX-at.x)<2) return;
  at.to=withinPanel(at.from+event.clientX-at.x); setDragging(true); set(at.to,false);
 };
 const end=()=>{ const at=drag.current; drag.current=null; setDragging(false); if(at&&at.to!==null) settle(at.to,at.from,at.kept); };
 const key=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.altKey||event.ctrlKey||event.metaKey) return;
  const step=event.shiftKey?32:8, now=panelWidth();
  const to=({ArrowLeft:now-step,ArrowRight:now+step,Home:panelWidths.least,End:panelWidths.most} as Record<string,number>)[event.key];
  if(to===undefined) return;
  event.preventDefault(); settle(withinPanel(to),now,kept);
 };
 return <div ref={edge} className={`panel-edge${dragging?' is-dragging':''}`} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('sbPanelWidth')} title={t('sbPanelWidthHint')}
  aria-controls="sidebar" aria-valuemin={panelWidths.least} aria-valuemax={panelWidths.most} aria-valuenow={shown}
  onPointerDown={start} onPointerMove={move} onLostPointerCapture={end} onDoubleClick={()=>set(null,true)} onKeyDown={key}/>;
}
