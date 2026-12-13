'use client';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';

// How a part draws again from the server after a change (#3063, #3035). Off Settings' address, and on it while a page of the
// Company is under them, router.refresh() reads the page and every layout again (the sidebar's Company name and Agents).
// Settings reached at their own address are drawn over the Company's frame (app/c/[slug]/[[...section]] at `settings`, which
// carries `data-settings-frame`), and a move inside them is drawn over that frame by app/c/[slug]/@settings/(.)settings.
// Next 16 cannot read that address afresh again: a refresh, or a replace to it once its kept copy is stale, asks the frame again at the Settings address, the
// answer is the Settings drawn over a page, the trees differ, and Next loads the whole page again, losing an open form and
// cutting off a click made meanwhile. A replace to the same address with nothing stale reads nothing at all: the router keeps
// what it read for 5 minutes (next.config.ts staleTimes) by the page's search parameters, so a change would not show.
// There, the page is read afresh at its address with a one-off `redrawn` parameter, which no page reads and the router has
// never kept, and once the address shows it the parameter is taken off again (history.replaceState, which Next 16 follows
// without a request), so the address stays the one the person can share. A layout is not read by a replace: a change the
// sidebar shows is read with router.refresh() once the address has left Settings, where nothing is drawn over the frame.
// Next drops a replace that a newer one overtakes, so a move and its fresh read are never sent together, and a person who
// moves on meanwhile is never pulled back: a read waiting for the address is given up after `settle`.
const settle=10000;
export const redrawMark='redrawn';
const here=()=>`${location.pathname}${location.search}${location.hash}`;
const settingsAddress=/^\/c\/[^/]+\/settings$/;
export const atSettings=()=>settingsAddress.test(location.pathname);
// Settings drawn over their own frame rather than over a page of the Company.
const overFrame=()=>atSettings()&&document.querySelector('[data-settings-frame]')!==null;
let drawn=0;
const withMark=(href:string,mark:string|null)=>{
 const url=new URL(href,location.href);
 if(mark) url.searchParams.set(redrawMark,mark); else url.searchParams.delete(redrawMark);
 return `${url.pathname}${url.search}${url.hash}`;
};
// Looked at each frame until the address passes `ready`, for `settle` at most.
function once(ready:(at:string)=>boolean,then:(at:string)=>void) {
 const until=Date.now()+settle;
 const look=()=>{ const at=here(); if(ready(at)) then(at); else if(Date.now()<until) requestAnimationFrame(look); };
 look();
}
// One wait for the address to leave Settings, however many changes asked for it.
let layoutBehind:ReturnType<typeof setInterval>|null=null;

type Router=ReturnType<typeof useRouter>;
export type Redraw={layout?:boolean};
function redrawsOf(router:Router) {
 const readLayoutOnceLeft=()=>{
  if(layoutBehind) return;
  layoutBehind=setInterval(()=>{ if(atSettings()) return; clearInterval(layoutBehind!); layoutBehind=null; router.refresh(); },250);
 };
 // Over the frame: the page at `href` is read afresh under a one-off address, then the address is given back without it.
 const fresh=(href:string,{layout}:Redraw)=>{
  const mark=`${Date.now().toString(36)}${(drawn++).toString(36)}`;
  router.replace(withMark(href,mark),{scroll:false});
  once(at=>new URL(at,location.href).searchParams.get(redrawMark)===mark,at=>{ history.replaceState(null,'',withMark(at,null)); });
  if(layout) readLayoutOnceLeft();
 };
 const inPlace=(redraw:Redraw={})=>{ if(overFrame()) fresh(here(),redraw); else router.refresh(); };
 return {
  // The page draws the address it shows again, where it is; `layout` when the sidebar or another layout shows the change.
  inPlace,
  // The page moves to `href` as a link does, and reads it afresh there.
  to:(href:string,redraw:Redraw={})=>{
   if(overFrame()) { fresh(href,redraw); return; }
   if(href===here()) { router.refresh(); return; }
   router.replace(href,{scroll:false}); once(at=>at===href,()=>router.refresh());
  },
  // A part left as the person moves away: the page they reach is read again once the address is no longer this one.
  left:()=>{ const from=here(); once(at=>at!==from,()=>inPlace()); },
 };
}

// The same redraws for as long as the router is the same, so an effect may depend on them.
export function useSettingsRedraw() { const router=useRouter(); return useMemo(()=>redrawsOf(router),[router]); }
