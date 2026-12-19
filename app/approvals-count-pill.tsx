'use client';
import { useEffect, useRef, useState } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { waitingLabel } from '@/lib/sidebar.mjs';

import { useShellPlace } from './shell-place';
import { useSidebarApprovals } from './sidebar-live';
import { useWaitingCards } from './board-read';

// The pill's name: Approvals while its count is on its way, then how many things wait.
const label=(t:(key:string,...values:unknown[])=>string,count?:number)=>{ const [key,...values]=count===undefined?['approvals']:waitingLabel(count); return t(key,...values); };

// The sidebar's count of what waits on the reader (app/approvals-count.tsx). When it is drawn again during a visit with a
// higher count than before, it pops once (#131; design-reference: syncWaitMarks, .sb-count.is-pop); a page load, a count
// that falls or stays, and a count still on its way do not. The pill is drawn once per Company (keyed by its address),
// so another Company's count is never read as a rise. A second rise takes the class off for a frame, so the pop plays
// again on the same link and the keyboard keeps its place on it.
//
// The count is the rows of the reader's list (app/approvals-count.tsx) and the Cards of every board of the Company's
// Engine that wait on them (#841, #3338), worked out from the read of every board in this browser, after the page has
// drawn and live with each board's stream: it waits, empty, for the first read, and while the Engine does not answer it
// keeps the Cards of the last good read. The board this browser chose plays no part. Outside a Company (`company` empty)
// only the rows count.
/**
 * What waits on the reader, as the rail's Inbox and the pill count it: the rows of their list, as the Shell drew them until
 * the sidebar's poll answers (#789), and the Cards of every board of the Company's Engine that wait on them (#841).
 */
export function useWaitingCount(company:string,drawnCount?:number) {
 const polled=useSidebarApprovals(); const rows=polled??drawnCount;
 const cards=useWaitingCards(company)?.length;
 return rows===undefined||cards===undefined?undefined:rows+cards;
}

/** Whether a count drawn again during a visit is higher than before, so its mark pops once (#131): the pill's and the
 * rail's Inbox badge's (#3701). The first count, one that falls or stays, and one still on its way do not pop; a second
 * rise takes the pop off for a frame so it plays again on the same element. */
export function useRisePop(count:number|undefined) {
 const seen=useRef<number|undefined>(undefined);
 const [pop,setPop]=useState(false);
 useEffect(()=>{
  if(count===undefined) return;
  const before=seen.current; seen.current=count;
  if(before===undefined) return;
  if(count<=before) { setPop(false); return; }
  setPop(false);
  const frame=requestAnimationFrame(()=>setPop(true));
  return ()=>cancelAnimationFrame(frame);
 },[count]);
 return pop;
}

export function CountPill({href,company='',current:drawn,count:drawnCount}:{href:string,company?:string,current?:boolean,count?:number}) {
 const {t}=useI18n();
 // Current while Waiting on you is the page shown (app/shell-place).
 const place=useShellPlace(); const current=drawn??place.section==='approvals';
 const count=useWaitingCount(company,drawnCount);
 const pop=useRisePop(count);
 return <Link className={`sb-count${count?'':' sb-count--none'}${pop?' is-pop':''}`} href={href} aria-current={current?'page':undefined} aria-label={label(t,count)}><span className="sb-count__n">{count}</span></Link>;
}
