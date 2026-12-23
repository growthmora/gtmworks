'use client';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { prefersReducedMotion } from '@/lib/motion';
import { opensHere } from '@/lib/opens-here';
import { countAt, formatNumber, type FigureName } from '@/lib/numbers.mjs';

type Period='7'|'30';
// The period a person just picked. The page is drawn again for it, switch included, so its new switch takes the focus
// the old one had when it went away, unless the person has moved the focus elsewhere meanwhile.
let chosen:Period|null=null;
// The period a person just picked, for the figures it draws, and the figures the page last drew (#134): the figures of a
// period just picked count from what was shown, and figures the page opens with count from zero.
let picked:Period|null=null;
const drawn=new Map<string,number>();

// The Numbers page scrolls inside `.dash` (app/numbers.css), which the browser's own scroll restoration does not cover
// (#3384): the place the person reached is kept for the address and put back when the page is drawn again, as the
// Activity log keeps its own place, so a Task opened from the agents' week returns to the week and not the page head.
// The week, the figures and their charts arrive after the page is drawn and change its height above the place (#4201), so
// the place is a part of the page, the one across the screen's middle, and how far down the screen it stood. It is put back
// once the page is tall enough to hold it, and held there until nothing on the page is being read, for up to `placeWait`;
// until then a scroll the browser makes on its own keeps no place, and one the person makes ends the wait where they are.
const placeWait=8000;
type Place={part:string,down:number};
const partName=(part:Element)=>part.getAttribute('data-figure')??part.querySelector('h2')?.textContent??'';
const parts=(box:Element)=>[...box.querySelectorAll('.kpi[data-figure],.panel')];
const down=(box:Element,part:Element)=>part.getBoundingClientRect().top-box.getBoundingClientRect().top;
const placeIn=(box:Element):Place|null=>{ const part=parts(box).findLast(one=>down(box,one)<=box.clientHeight/2); return part&&box.scrollTop>0?{part:partName(part),down:down(box,part)}:null; };
export function DashPlace() {
 useLayoutEffect(()=>{
  const box=document.querySelector<HTMLElement>('.numbers-page .dash');
  if(!box) return;
  const key=`numbers-place:${location.pathname}${location.search}`;
  let saved:Place|null=null;
  try { saved=JSON.parse(sessionStorage.getItem(key)??'null'); } catch { /* A storage the browser refuses keeps no place. */ }
  let waiting=typeof saved?.part==='string'&&Number.isFinite(saved.down);
  const until=Date.now()+placeWait;
  let frame=0;
  const stop=()=>{ waiting=false; cancelAnimationFrame(frame); };
  const restore=()=>{
   if(!waiting||!saved) return;
   const part=parts(box).find(one=>partName(one)===saved.part);
   if(part) {
    const off=down(box,part)-saved.down;
    if(Math.abs(off)>=1) box.scrollTop+=off;
    if(Math.abs(down(box,part)-saved.down)<1&&!box.querySelector('[aria-busy="true"]')) { stop(); return; }
   }
   if(Date.now()>until){ stop(); return; }
   frame=requestAnimationFrame(restore);
  };
  restore();
  const keep=()=>{ if(waiting) return; try { sessionStorage.setItem(key,JSON.stringify(placeIn(box))); } catch { /* Nothing is kept. */ } };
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

// The Numbers page's "Last 7 days / Last 30 days" (design-reference: renderDashboard's segmented). After a change the
// focus stays on the period chosen (design-reference: the period's click and loadDashboard).
export function PeriodSwitch({slug,period}:{slug:string,period:Period}) {
 const {t}=useI18n(); const group=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  if(chosen!==period) return;
  chosen=null;
  const focused=document.activeElement;
  if(focused&&focused!==document.body&&!group.current?.contains(focused)) return;
  group.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
 },[period]);
 return <div className="segmented" role="group" aria-label={t('numbersPeriod')} ref={group}>
  {(['7','30'] as const).map(value=><Link key={value} href={`/c/${slug}/numbers${value==='7'?'':'?period=30'}`} aria-current={period===value?'true':undefined}
   onClick={event=>{ if(value!==period&&opensHere(event,event.currentTarget)) { chosen=value; picked=value; } }}>{t(value==='7'?'numbersLast7':'numbersLast30')}</Link>)}
 </div>;
}

// The figures while they load (#172; design-reference: renderDashboard's loading branch): the tiles, then the charts by day
// and by channel (#4201), then the Agents' work (#3369), then the agents' week beside the waiting list.
export function NumbersPlaceholder() {
 const {t}=useI18n();
 const block=(height:number,key?:number,span?:number)=><div key={key} className="sk" style={{height,borderRadius:'var(--gw-r-lg)','--span':span} as CSSProperties}/>;
 return <div className="dash__inner sk-hold" aria-busy="true"><span className="sr-only">{t('numbersLoading')}</span>
  <div className="kpis" aria-hidden="true">{[0,1,2,3,4,5].map(index=>block(118,index,index>3?6:3))}</div>
  <div aria-hidden="true">{block(340)}</div>
  <div aria-hidden="true">{block(280)}</div>
  <div aria-hidden="true">{block(150)}</div>
  <div className="dash-row" aria-hidden="true">{block(280)}{block(220)}</div>
 </div>;
}

// The figures (figures.tsx) and the panels between them, in one grid. Each count keeps in `drawn` the number it shows, frame by frame, so the next period's counts
// start from what the eye saw, even mid-count. Once the tiles have read it, the row forgets the period just picked, so a
// later opening of the page counts from zero again; a figure that turns out unavailable is forgotten by its tile. A child's
// state is made before its parent's effect runs, so every tile has read both by then.
export function FigureRow({period,children}:{period:Period,children:ReactNode}) {
 useLayoutEffect(()=>{ picked=null; },[period]);
 return <div className="kpis">{children}</div>;
}
export const forgetFigure=(name:FigureName)=>{ drawn.delete(name); };

// One figure's number counting to its value (#134; design-reference: countUp, dashEnter): 650ms on a curve that slows at
// the end, from 0 when the page opens, from the figure shown before when the period changes, not at all when the value
// is the one shown. It is written as the tile writes it at every step, its decimals included, and ends on the exact
// value. A screen reader is given the value itself from the first frame; with reduced motion the value is drawn at once,
// by the stylesheet before the page runs (app/numbers.css) and by the count after.
// A figure is read after the row is drawn (#4198), so it takes where it counts from as its tile is made (`figureStart`),
// before the row forgets the period just picked.
export const figureStart=(name:FigureName,period:Period)=>picked===period?drawn.get(name)??0:0;
export function FigureCount({name,value,digits,locale,from}:{name:FigureName,value:number,digits:number,locale:string,from:number}) {
 const [shown,setShown]=useState(from);
 // Where the count stands, so a count cut short (the figure drawn again) goes on from there.
 const at=useRef(from);
 useLayoutEffect(()=>{
  const from=at.current;
  const show=(now:number)=>{ at.current=now; drawn.set(name,now); setShown(now); };
  if(from===value||prefersReducedMotion()) { show(value); return; }
  const start=performance.now(); let frame=0;
  const step=()=>{ const now=countAt(from,value,performance.now()-start); show(now); if(now!==value) frame=requestAnimationFrame(step); };
  show(from); frame=requestAnimationFrame(step);
  // Drawn again with another value mid-count, it counts on from where it stands.
  return ()=>cancelAnimationFrame(frame);
 },[name,value]);
 return <><span className="kpi__count" aria-hidden="true">{formatNumber(shown,digits,locale)}</span><span className="kpi__final">{formatNumber(value,digits,locale)}</span></>;
}
