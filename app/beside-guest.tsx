'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { sizesToldLate } from '@/lib/client-errors';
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
 useLayoutEffect(()=>sizesToldLate(),[]);
 useLayoutEffect(()=>{ sideHost()?.is(window,own,open); },[own,open]);
 useEffect(()=>{
  const host=sideHost(); if(!host) return;
  const writes=countWrites();
  // The browser forgets what had the focus in a frame as a press goes to the window around it.
  let last:Element|null=null;
  host.ready(window,{box:linkBox,told:sidebarTold,
   // A frame inside goes first: a Plan board hands over what waits to be saved (its leaving.js), and Chromium never lets go of a window taken out with a frame still in it.
   leave(then) { for(const inner of document.querySelectorAll('iframe')) inner.remove(); return writes.saved(then); },
   go(address,asked) { if(asked) askComposerFocus(...asked); if(!boardGoes(address,true)) goes.current.push(address); },
   back() {
    window.focus(); if(document.activeElement!==document.body) return;
    const to=last?.isConnected?last:document.querySelector('iframe[name="gw-plan"]'); if(to instanceof HTMLElement) to.focus({preventScroll:true});
   }});
  const off=new AbortController(), all={capture:true,signal:off.signal};
  const used=(event:Event)=>{ if(event.type==='focusin'&&event.target instanceof Element) last=event.target; host.use(window); };
  document.addEventListener('pointerdown',used,all); document.addEventListener('focusin',used,all);
  window.addEventListener('blur',()=>host.look(),{signal:off.signal});
  document.addEventListener('keydown',pressTabKey,all);
  // What the page itself did not take: the search box's and Lead's dock's.
  window.addEventListener('keydown',event=>{ if(event.isTrusted&&!event.defaultPrevented&&host.key(event)) event.preventDefault(); },{signal:off.signal});
  return ()=>{ off.abort(); writes.stop(); };
 },[]);
 return null;
}

// What this page sends to be kept, a board's writes in a frame of its own included (addons/plan-board/public/page/shared.js `frame`): a
// request ends with the window that made it, so a side that is closed waits, out of sight, until the last is answered.
function countWrites() {
 const plain=window.fetch; let going=0; let quiet:ReturnType<typeof setTimeout>|undefined; const waits=new Set<()=>void>();
 // A board sends its writes one after another: the next leaves once the last has been read.
 const answered=()=>{ going--; clearTimeout(quiet); quiet=setTimeout(()=>{ if(going) return; for(const then of [...waits]) then(); waits.clear(); },1000); };
 const counted:typeof fetch=(input,init)=>{
  const answer=plain(input,init); const how=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
  if(how!=='GET'&&how!=='HEAD') { going++; void answer.then(answered,answered); }
  return answer;
 };
 window.fetch=counted;
 return {stop:()=>{ if(window.fetch===counted) window.fetch=plain; },saved:(then:()=>void)=>{ if(!going) return false; waits.add(then); return true; }};
}
