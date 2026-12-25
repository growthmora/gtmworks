'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { askComposerFocus } from '@/lib/composer-focus';
import { boardGoes } from '@/lib/plan-board-open';
import { sideHost } from '@/lib/side-frame';
import { linkBox } from './beside-carry';
import { pressTabKey } from './chat-tabs-store';
import { useShellPlace } from './shell-place';
import { sidebarTold } from './sidebar-live';

// The page beside (#5172, app/beside.tsx), inside its own frame: it tells the window which page it is and when it is used, opens what the
// window asks of it, and hands on the keys that are the window's.
export function BesideGuest({own}:{own:string|null}) {
 const router=useRouter(); const {agent,chat,section}=useShellPlace(); const goes=useRef(router); useEffect(()=>{ goes.current=router; },[router]);
 const open=chat||section==='team'?agent??null:null;
 useLayoutEffect(()=>{ sideHost()?.is(window,own,open); },[own,open]);
 useEffect(()=>{
  const host=sideHost(); if(!host) return;
  host.ready(window,{box:linkBox,told:sidebarTold,
   go(address,asked) { if(asked) askComposerFocus(...asked); if(!boardGoes(address,true)) goes.current.push(address); },
   back() { window.focus(); const board=document.querySelector<HTMLIFrameElement>('iframe[name="gw-plan"]'); if(board&&document.activeElement===document.body) board.focus(); }});
  const off=new AbortController(), all={capture:true,signal:off.signal};
  const used=()=>host.use(window);
  document.addEventListener('pointerdown',used,all); document.addEventListener('focusin',used,all);
  window.addEventListener('blur',()=>host.look(),{signal:off.signal});
  document.addEventListener('keydown',pressTabKey,all);
  // What the page itself did not take: the search box's and Lead's dock's.
  window.addEventListener('keydown',event=>{ if(event.isTrusted&&!event.defaultPrevented&&host.key(event)) event.preventDefault(); },{signal:off.signal});
  return ()=>off.abort();
 },[]);
 return null;
}
