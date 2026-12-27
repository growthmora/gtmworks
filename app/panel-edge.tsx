'use client';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useI18n } from '@/lib/i18n-client';
import { markHolder } from '@/app/holder-mark';
import { readStore } from '@/lib/hydrated';
import { ownWidths, panelParts, partNames, withinPart, type PanelPart, type PanelWidths } from '@/lib/panel-cookies';

// The widths a person dragged the panels to (#4436, #5146), one store for the frame: the frame lays them out (`useKeptWidths`),
// and the edge of each panel, wherever the page draws it, changes them. A store and not a context value, as the Shell's place is
// (app/shell-place): a value that changes while a page streams in would make React draw that page a second time (#172).
const widthStore=(kept:Partial<PanelWidths>)=>{
 const {get,set,subscribe}=readStore<PanelWidths>({...ownWidths,...kept});
 return {get,subscribe,set(part:PanelPart,width:number|null,keep:boolean) {
  if(get()[part]!==width) set({...get(),[part]:width});
  if(keep) document.cookie=`${panelParts[part].cookie}=${width??''}; path=/; max-age=${width===null?0:31536000}; samesite=lax`;
 }};
};
type WidthStore=ReturnType<typeof widthStore>;
const WidthsContext=createContext<WidthStore|null>(null);
/** The frame's store of widths, and the style that lays the panels out by them. */
export function useKeptWidths(kept:Partial<PanelWidths>={}) {
 const [store]=useState(()=>widthStore(kept)); const widths=useSyncExternalStore(store.subscribe,store.get,store.get);
 const style=Object.fromEntries(partNames.flatMap(part=>widths[part]===null?[]:[[panelParts[part].property,`${widths[part]}px`]])) as CSSProperties;
 return {store,style};
}
export const WidthsHold=({store,children}:{store:WidthStore,children:ReactNode})=><WidthsContext value={store}>{children}</WidthsContext>;

const names:Record<PanelPart,string>={side:'sbPanelWidth',details:'panelWidthDetails',beside:'panelWidthBeside',dock:'panelWidthDock'};

// A panel's edge (#4436; the approved drawing, prototype/chats-list), the last thing in the panel: dragged, or moved by the
// arrow keys (Shift for a longer step, Home and End for the ends), it sets how wide the panel is, and a double-click gives the
// panel its own width back. The side panel's edge is at its end; every other panel stands at the end of the page, its edge at
// its start, and grows as the edge goes left (#5146). The stylesheet may show the panel narrower than the width kept, so a small
// window leaves the page its room: the edge starts from, says and keeps the width shown, and a move that shows no other width
// leaves the one kept as it was. `controls`: the panel's id. A panel outside the frame, which lays it out, has no edge.
export function PanelEdge(props:{part:PanelPart,controls:string}) { const store=useContext(WidthsContext); return store&&<Edge {...props} store={store}/>; }

function Edge({part,controls,store}:{part:PanelPart,controls:string,store:WidthStore}) {
 const {t}=useI18n(); const edge=useRef<HTMLDivElement>(null);
 const {least,own}=panelParts[part]; const atStart=part!=='side', grows=atStart?-1:1;
 const [shown,setShown]=useState<number>(()=>store.get()[part]??own);
 const [most,setMost]=useState<number>(panelParts[part].most??own);
 const [dragging,setDragging]=useState(false);
 // A frame under the pointer is not told of it while an edge is dragged (app/shell/frame.css).
 useLayoutEffect(()=>dragging?markHolder(edge.current,'.app-layout','data-resizing'):undefined,[dragging]);
 const drag=useRef<{x:number,from:number,kept:number|null,to:number|null}|null>(null);
 const panelWidth=()=>edge.current?.parentElement?.offsetWidth??0;
 const set=(width:number|null,keep:boolean)=>store.set(part,width,keep);
 useEffect(()=>{
  const panel=edge.current?.parentElement; if(!panel) return;
  const around=panelParts[part].most===null?panel.parentElement:null;
  // No width is a panel that is not drawn (folded): the last one stands.
  const watch=new ResizeObserver(()=>{ if(panel.offsetWidth) setShown(panel.offsetWidth); if(around?.clientWidth) setMost(Math.max(least,around.clientWidth-least)); });
  watch.observe(panel); if(around) watch.observe(around); return ()=>watch.disconnect();
 },[part,least]);
 // A panel closed under the drag (Escape on the dock) hears no end of it: the width it had is put back, as its cookie still says.
 useEffect(()=>()=>{ const at=drag.current; drag.current=null; if(at&&at.to!==null) store.set(part,at.kept,false); },[store,part]);
 const settle=(to:number,from:number,was:number|null)=>{
  flushSync(()=>set(to,false));
  const now=panelWidth(); if(now===from) set(was,false); else set(now,true);
 };
 const start=(event:PointerEvent<HTMLDivElement>)=>{
  if(event.button) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.current={x:event.clientX,from:panelWidth(),kept:store.get()[part],to:null};
 };
 const move=(event:PointerEvent)=>{
  const at=drag.current; if(!at||at.to===null&&Math.abs(event.clientX-at.x)<2) return;
  at.to=withinPart(part,at.from+(event.clientX-at.x)*grows); setDragging(true); set(at.to,false);
 };
 const end=()=>{ const at=drag.current; drag.current=null; setDragging(false); if(at&&at.to!==null) settle(at.to,at.from,at.kept); };
 const key=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.altKey||event.ctrlKey||event.metaKey) return;
  const step=(event.shiftKey?32:8)*grows, now=panelWidth();
  const to=({ArrowLeft:now-step,ArrowRight:now+step,Home:least,End:most} as Record<string,number>)[event.key];
  if(to===undefined) return;
  event.preventDefault(); settle(withinPart(part,to),now,store.get()[part]);
 };
 return <div ref={edge} className={`panel-edge${atStart?' panel-edge--start':''}${dragging?' is-dragging':''}`} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t(names[part])} title={t('sbPanelWidthHint')}
  aria-controls={controls} aria-valuemin={least} aria-valuemax={most} aria-valuenow={shown}
  onPointerDown={start} onPointerMove={move} onLostPointerCapture={end} onDoubleClick={()=>set(null,true)} onKeyDown={key}/>;
}
