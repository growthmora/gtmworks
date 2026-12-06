'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { boxPlaceKey, keptPlace, nudged, placeWithin, type BoxPlace } from '@/lib/box-place.mjs';

// The box of a private Conversation leaves its dock and floats (#1507, A20, as Hermes Desktop's composer does): "Float
// the message box" lifts it over where it was docked, its grip drags it (or the arrow keys move it, by more with Shift),
// and "Dock the message box" puts it back. Where it was left is kept for this person in this browser (lib/box-place.mjs)
// and is where it floats when the page opens again. At phone width it stays docked and shows neither control: the box is
// the screen's bottom there, and a kept place waits for a wider window.
const phoneQuery='(max-width: 767px)';
const subscribePhone=(notify:()=>void)=>{ const media=window.matchMedia(phoneQuery); media.addEventListener('change',notify); return ()=>media.removeEventListener('change',notify); };

// The kept place, read from the browser's storage as an outside store: another tab's change reaches this one, and a
// browser that refuses storage keeps the place for this page only.
const listeners=new Set<()=>void>();
const unstored=new Map<string,string|null>();
const subscribePlace=(notify:()=>void)=>{ listeners.add(notify); window.addEventListener('storage',notify); return ()=>{ listeners.delete(notify); window.removeEventListener('storage',notify); }; };
function storedRaw(key:string) {
 if(unstored.has(key)) return unstored.get(key)??null;
 try { return localStorage.getItem(key); } catch { return null; }
}
function keep(key:string,place:BoxPlace|null) {
 try { if(place) localStorage.setItem(key,JSON.stringify(place)); else localStorage.removeItem(key); unstored.delete(key); }
 catch { unstored.set(key,place?JSON.stringify(place):null); }
 listeners.forEach(listener=>listener());
}

export function FloatingBox({person,className,children}:{person:string,className:string,children:ReactNode}) {
 const {t}=useI18n();
 const area=useRef<HTMLDivElement>(null); const grip=useRef<HTMLButtonElement>(null); const lifter=useRef<HTMLButtonElement>(null);
 const phone=useSyncExternalStore(subscribePhone,()=>window.matchMedia(phoneQuery).matches,()=>false);
 // The server's page and the browser's first draw agree: docked, until the browser reads its kept place.
 const key=boxPlaceKey(person);
 const raw=useSyncExternalStore(subscribePlace,()=>storedRaw(key),()=>null);
 const place=useMemo(()=>keptPlace(raw),[raw]);
 const floating=!!place&&!phone;
 const put=(next:BoxPlace|null)=>keep(key,next);
 // The place held inside the window at the box's own size, as it is drawn now.
 const inWindow=(next:BoxPlace)=>{ const box=area.current?.getBoundingClientRect(); return placeWithin(next,{width:window.innerWidth,height:window.innerHeight},{width:box?.width??0,height:box?.height??0}); };
 const drawnAt=():BoxPlace|null=>{ const box=area.current?.getBoundingClientRect(); return box?{x:Math.round(box.left),y:Math.round(box.top)}:null; };
 // Drawn where it is kept, held inside the window once it floats at its own size: a window made smaller keeps it inside,
 // and the kept place is not changed by that. Lifted, it floats with its bottom and centre where the docked box's were.
 const liftFrom=useRef<DOMRect|null>(null);
 const draw=()=>{
  const element=area.current; if(!element) return;
  if(!floating||!place) { element.style.removeProperty('left'); element.style.removeProperty('top'); return; }
  const from=liftFrom.current;
  if(from) {
   liftFrom.current=null;
   const box=element.getBoundingClientRect();
   put(inWindow({x:from.left+from.width/2-box.width/2,y:from.bottom-box.height}));
   return;
  }
  const shown=inWindow(place);
  element.style.left=`${shown.x}px`; element.style.top=`${shown.y}px`;
 };
 useLayoutEffect(draw);
 // The resize listener is added once while it floats, and draws with this render's place.
 const drawNow=useRef(draw);
 useLayoutEffect(()=>{ drawNow.current=draw; });
 useEffect(()=>{ if(!floating) return; const resized=()=>drawNow.current(); window.addEventListener('resize',resized); return ()=>window.removeEventListener('resize',resized); },[floating]);
 // Lifting floats it at once at the window's corner, and the first draw after (liftFrom set) moves it over its dock.
 const lift=()=>{ liftFrom.current=area.current?.getBoundingClientRect()??null; put({x:0,y:0}); requestAnimationFrame(()=>grip.current?.focus()); };
 const dock=()=>{ put(null); requestAnimationFrame(()=>lifter.current?.focus()); };
 const dragging=useRef<{dx:number,dy:number}|null>(null);
 const down=(event:PointerEvent<HTMLButtonElement>)=>{
  const at=drawnAt(); if(!floating||!at||event.button!==0) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  dragging.current={dx:event.clientX-at.x,dy:event.clientY-at.y};
 };
 const move=(event:PointerEvent<HTMLButtonElement>)=>{
  const from=dragging.current, element=area.current; if(!from||!element) return;
  const next=inWindow({x:event.clientX-from.dx,y:event.clientY-from.dy});
  element.style.left=`${next.x}px`; element.style.top=`${next.y}px`;
 };
 const up=(event:PointerEvent<HTMLButtonElement>)=>{ const from=dragging.current; if(!from) return; dragging.current=null; put(inWindow({x:event.clientX-from.dx,y:event.clientY-from.dy})); };
 const nudge=(event:KeyboardEvent<HTMLButtonElement>)=>{ const at=drawnAt(); if(!floating||!at) return; const next=nudged(at,event.key,event.shiftKey); if(!next) return; event.preventDefault(); put(inWindow(next)); };
 return <div ref={area} className={`${className}${floating?' is-floating':''}`} data-box={floating?'floating':'docked'}>
  {!phone&&<div className="box-dock">{floating
   ?<><button ref={grip} type="button" className="box-dock__grip" aria-label={t('boxMove')} title={t('boxMoveHint')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={nudge}><ShellIcon name="grip"/></button>
    <button type="button" className="box-dock__btn" aria-label={t('boxDock')} title={t('boxDock')} onClick={dock}><ShellIcon name="dock"/></button></>
   :<button ref={lifter} type="button" className="box-dock__btn" aria-label={t('boxFloat')} title={t('boxFloat')} onClick={lift}><ShellIcon name="float"/></button>}</div>}
  {children}
 </div>;
}
