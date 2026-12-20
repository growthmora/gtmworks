'use client';
import { createContext, use, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { boxPlaceKey, floatWidth, keptPlace, liftedPlace, menuRoom, nearDock, nudged, placeWithin, type BoxPlace } from '@/lib/box-place.mjs';

// The box of a private Conversation leaves its dock and floats over the thread (#1507, A20), as Omar approved it (#1472:
// design-reference-conversation/9-projects-floating-box.html). Docked, a small grip at the top centre of the box shows on
// hover and focus: dragged, the box lifts off and follows the hand while the place it left is a dashed target ("Drop
// here to dock"); pressed, the box floats at the thread's end side. Floating, its bar keeps the grip and Dock; the arrow
// keys move it from the grip (Shift for bigger steps), and Esc in the box, Dock, or a drop on the dashed place docks it.
// It is kept inside the Conversation. Where it was left is kept for this person in this browser (lib/box-place.mjs) and
// is where it floats when the page opens again. At phone width there is no grip and no floating: it stays docked.
// The grip and the bar are drawn inside the box (MessageBox reads `useBoxFloat`), so the box is the same element
// throughout and keeps what is typed in it.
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

/** What the box draws inside itself: its class while it floats or is dragged, and its grip or its bar; `attach` takes the box's own element. */
export type BoxFloat={className:string,head:ReactNode,attach:(node:HTMLElement|null)=>void};
const BoxFloatContext=createContext<BoxFloat|null>(null);
export const useBoxFloat=()=>use(BoxFloatContext);

type Drag={id:number,sx:number,sy:number,from:'dock'|'float',on:boolean,ox:number,oy:number,w:number,h:number};

export function FloatingBox({person,className,children}:{person:string,className:string,children:ReactNode}) {
 const {t}=useI18n();
 const area=useRef<HTMLDivElement>(null); const dockGrip=useRef<HTMLButtonElement>(null); const moveGrip=useRef<HTMLButtonElement>(null);
 const target=useRef<HTMLDivElement>(null);
 const phone=useSyncExternalStore(subscribePhone,()=>window.matchMedia(phoneQuery).matches,()=>false);
 // The server's page and the browser's first draw agree: docked, until the browser reads its kept place.
 const key=boxPlaceKey(person);
 const raw=useSyncExternalStore(subscribePlace,()=>storedRaw(key),()=>null);
 const place=useMemo(()=>keptPlace(raw),[raw]);
 const [dragging,setDragging]=useState<{height:number,near:boolean}|null>(null);
 const [said,setSaid]=useState(''); const tip=useId();
 // The box's own element, handed over by MessageBox: live voice replaces it with its panel and draws a new one after.
 const [node,attach]=useState<HTMLElement|null>(null);
 const floating=!!place&&!phone;
 const mode=dragging?'drag':floating?'float':'dock';
 const put=(next:BoxPlace|null)=>keep(key,next);
 const chatOf=()=>area.current?.closest<HTMLElement>('.chat')??null;
 const boxOf=()=>node;
 const rtl=()=>{ const chat=chatOf(); return !!chat&&getComputedStyle(chat).direction==='rtl'; };
 const sizeOf=(element:HTMLElement|null)=>({width:element?.clientWidth??0,height:element?.clientHeight??0});
 const inChat=(next:BoxPlace)=>{ const box=boxOf(); return placeWithin(next,sizeOf(chatOf()),{width:box?.offsetWidth??0,height:box?.offsetHeight??0}); };
 // Its menus (+, / and @) open to whichever side of it has more room in the Conversation, no taller than that room.
 const show=(at:BoxPlace)=>{
  const box=boxOf(); if(!box) return;
  const {above,below,room}=menuRoom(at,sizeOf(chatOf()),box.offsetHeight);
  box.style.setProperty('--fx',`${at.x}px`); box.style.setProperty('--fy',`${at.y}px`); box.style.setProperty('--room',`${room}px`);
  box.dataset.menus=below>above?'below':'above';
 };
 // Drawn where it is kept, held inside the Conversation at the box's own size; a Conversation made smaller keeps it
 // inside, and the kept place is not changed by that.
 const draw=()=>{
  if(dragging) return;
  const box=boxOf(); if(!box) return;
  if(!floating||!place) { for(const name of ['--fx','--fy','--room']) box.style.removeProperty(name); delete box.dataset.menus; return; }
  show(inChat(place));
 };
 useLayoutEffect(draw);
 const drawNow=useRef(draw);
 useLayoutEffect(()=>{ drawNow.current=draw; });
 // The Conversation made smaller, or the box made taller (a longer message, an attachment), draws it again inside.
 useEffect(()=>{
  const chat=chatOf(); if(!floating||!chat) return;
  const watch=new ResizeObserver(()=>drawNow.current()); watch.observe(chat); if(node) watch.observe(node);
  return ()=>watch.disconnect();
 },[floating,node]);
 const focusLater=(grip:{current:HTMLButtonElement|null})=>requestAnimationFrame(()=>grip.current?.focus());
 // Pressed, it floats at the floating box's own width (the docked box is wider), so the place kept is the one drawn.
 const float=()=>{ const chat=sizeOf(chatOf()); put(placeWithin(liftedPlace(chat),chat,{width:floatWidth(chat),height:node?.offsetHeight??0})); setSaid(t('boxFloatsSaid')); focusLater(moveGrip); };
 // A drag starts once the hand has moved 5 pixels from where it pressed, so a press alone floats the box (or does
 // nothing on the floating grip); the click that follows a drag is not a press. One pointer owns a drag; docking, the
 // box going away, or a lost pointer ends it and lets go of what it set on the page.
 const drag=useRef<Drag|null>(null); const skipClick=useRef(false); const release=useRef<(()=>void)|null>(null);
 const letGo=()=>{ release.current?.(); };
 useEffect(()=>letGo,[]);
 const dock=()=>{ letGo(); put(null); setSaid(t('boxDockedSaid')); focusLater(dockGrip); };
 const down=(event:ReactPointerEvent<HTMLButtonElement>,from:'dock'|'float')=>{
  const box=boxOf(); if(event.button>0||phone||!box||drag.current) return;
  const at=box.getBoundingClientRect();
  drag.current={id:event.pointerId,sx:event.clientX,sy:event.clientY,from,on:false,ox:event.clientX-at.left,oy:event.clientY-at.top,w:at.width,h:at.height};
  event.preventDefault();
  const moved=(each:PointerEvent)=>{
   const held=drag.current; if(!held||each.pointerId!==held.id) return;
   if(!held.on) {
    if(Math.hypot(each.clientX-held.sx,each.clientY-held.sy)<5) return;
    held.on=true;
    if(held.from==='dock') { held.ox*=floatWidth(sizeOf(chatOf()))/held.w; held.oy=16; }
    setDragging({height:Math.round(held.h),near:false}); setSaid(t('boxMovingSaid'));
    document.documentElement.classList.add('is-grabbing');
   }
   const chat=chatOf(), box_=boxOf(); if(!chat||!box_) return;
   const room=chat.getBoundingClientRect(), left=each.clientX-held.ox, top=each.clientY-held.oy;
   show(inChat({x:rtl()?room.right-(left+box_.offsetWidth):left-room.left,y:top-room.top}));
   const dashed=target.current?.getBoundingClientRect();
   const near=!!dashed&&nearDock({x:each.clientX,y:each.clientY},dashed);
   setDragging(was=>was&&was.near!==near?{...was,near}:was);
  };
  const stop=()=>{
   drag.current=null; release.current=null;
   document.removeEventListener('pointermove',moved); document.removeEventListener('pointerup',ended); document.removeEventListener('pointercancel',ended);
   document.documentElement.classList.remove('is-grabbing');
   setDragging(null);
  };
  const ended=(each:PointerEvent)=>{
   const held=drag.current; if(!held||each.pointerId!==held.id) return;
   stop();
   if(!held.on) return;
   skipClick.current=true; setTimeout(()=>{ skipClick.current=false; },0);
   // A drag the browser took away changes nothing kept: the box goes back to where it was, docked or floating.
   if(each.type==='pointercancel') return;
   const dashed=target.current?.getBoundingClientRect();
   const near=!!dashed&&nearDock({x:each.clientX,y:each.clientY},dashed);
   if(near) { dock(); return; }
   // Where the hand let go, as the drag drew it: the box itself is still scaled up for the drag here.
   const box_=boxOf(), chat=chatOf();
   if(box_&&chat) {
    const room=chat.getBoundingClientRect(), left=each.clientX-held.ox, top=each.clientY-held.oy;
    put(inChat({x:rtl()?room.right-(left+box_.offsetWidth):left-room.left,y:top-room.top}));
   }
   setSaid(t('boxFloatsHereSaid')); focusLater(moveGrip);
  };
  release.current=stop;
  document.addEventListener('pointermove',moved); document.addEventListener('pointerup',ended); document.addEventListener('pointercancel',ended);
 };
 const nudge=(event:KeyboardEvent<HTMLButtonElement>)=>{
  if(!floating||!place||!boxOf()||!chatOf()) return;
  // From the place it is kept and drawn at, held inside the Conversation, not from its drawn box: that box can sit a
  // fraction of a pixel off the whole-pixel place, and a rounded read of it moved the box 63 or 65 pixels, not 64.
  const next=nudged(inChat(place),event.key,event.shiftKey,rtl());
  if(!next) return;
  event.preventDefault(); put(inChat(next));
 };
 // Esc in the floating box docks it, unless something inside it (a list, a menu) took the key first.
 const escape=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key!=='Escape'||event.defaultPrevented||!floating||!(event.target instanceof Element)||!event.target.closest('.composer')) return;
  event.preventDefault(); dock();
 };
 const near=!!dragging?.near;
 const head=phone?null:mode==='dock'
  ?<button ref={dockGrip} type="button" className="fgrip" aria-label={t('boxFloat')} aria-describedby={tip} title={t('boxFloatTitle')}
    onPointerDown={event=>down(event,'dock')} onClick={()=>{ if(skipClick.current) { skipClick.current=false; return; } float(); }}><span className="fgrip__bar" aria-hidden="true"/></button>
  :<div className="fbar">
    <button ref={moveGrip} type="button" className="fbar__grip" aria-label={t('boxMove')} aria-describedby={tip} title={t('boxMoveTitle')} onPointerDown={event=>down(event,'float')} onKeyDown={nudge}><ShellIcon name="grip"/></button>
    <span className="fbar__t">{mode==='drag'?t(near?'boxReleaseToDock':'boxMoving'):t('boxFloating')}</span>
    <button type="button" className="link-btn fbar__dock" onClick={dock}><ShellIcon name="dock"/>{t('boxDock')}</button>
   </div>;
 const value:BoxFloat={className:mode==='dock'?'':` is-float${mode==='drag'?' is-drag':''}${near?' is-near':''}`,head,attach};
 return <div ref={area} className={`${className}${mode!=='dock'?' is-float':''}`} data-box={mode==='dock'?'docked':mode==='drag'?'dragging':'floating'} onKeyDown={escape}>
  {dragging&&<div ref={target} className={`dock-target${near?' is-near':''}`} style={{'--dh':`${dragging.height}px`} as CSSProperties} aria-hidden="true"><ShellIcon name="dock"/><span>{t(near?'boxReleaseToDock':'boxDropToDock')}</span></div>}
  <BoxFloatContext value={value}>{children}</BoxFloatContext>
  <span className="sr-only" id={tip}>{t(floating?'boxMoveHint':'boxFloatHint')}</span>
  <p className="sr-only" role="status" aria-live="polite">{said}</p>
 </div>;
}
