'use client';
import { useLayoutEffect } from 'react';
import { useI18n } from '@/lib/i18n-client';

// The Numbers page scrolls inside `.dash` (app/numbers.css), which the browser's own scroll restoration does not cover
// (#3384): the place the person reached is kept for the address and put back when the page is drawn again, as the
// Activity log keeps its own place, so a Task opened from the agents' week returns to the week and not the page head.
// The week and the figures arrive after the page is drawn, so the place is put back once the page is tall enough to
// hold it, for up to `placeWait`; until then a scroll the browser makes on its own keeps no place, and one the person
// makes ends the wait where they are.
const placeWait=8000;
export function DashPlace() {
 useLayoutEffect(()=>{
  const box=document.querySelector<HTMLElement>('.numbers-page .dash');
  if(!box) return;
  const key=`numbers-place:${location.pathname}${location.search}`;
  let saved=0;
  try { saved=Number(sessionStorage.getItem(key)); } catch { /* A storage the browser refuses keeps no place. */ }
  let waiting=Number.isFinite(saved)&&saved>0;
  const until=Date.now()+placeWait;
  let frame=0;
  const stop=()=>{ waiting=false; cancelAnimationFrame(frame); };
  const restore=()=>{
   if(!waiting) return;
   if(box.scrollHeight-box.clientHeight>=saved){ box.scrollTop=saved; stop(); return; }
   if(Date.now()>until){ stop(); return; }
   frame=requestAnimationFrame(restore);
  };
  restore();
  const keep=()=>{ if(waiting) return; try { sessionStorage.setItem(key,String(box.scrollTop)); } catch { /* Nothing is kept. */ } };
  const moved=['wheel','touchstart','keydown','pointerdown'] as const;
  for(const each of moved) box.addEventListener(each,stop,{passive:true});
  box.addEventListener('scroll',keep,{passive:true});
  // Nothing is kept as the page goes: by then the page being left may already have put its scroller back at the head.
  return ()=>{
   stop();
   for(const each of moved) box.removeEventListener(each,stop);
   box.removeEventListener('scroll',keep);
  };
 },[]);
 return null;
}

// The page while its figures load (#172), in the shape of what comes (app/results/numbers.tsx): the period's row, the
// figures and their chart beside what they say and the goals, then the channels.
export function NumbersPlaceholder() {
 const {t}=useI18n();
 const block=(height:number)=><div className="sk" style={{height,borderRadius:'var(--gw-r-lg)'}}/>;
 return <div className="gw rs sk-hold" aria-busy="true"><span className="sr-only">{t('numbersLoading')}</span>
  <div aria-hidden="true">{block(36)}</div>
  <div className="rs-top" aria-hidden="true">{block(600)}<div className="rs-side">{block(290)}{block(290)}</div></div>
  <div aria-hidden="true">{block(280)}</div>
 </div>;
}
