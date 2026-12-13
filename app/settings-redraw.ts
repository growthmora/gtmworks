'use client';
import { useEffect, useMemo, useState } from 'react';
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
// without a request), so the address stays the one the person can share.
// A fresh read refreshes only that address: every other copy the router keeps (another section, the layouts) is from before
// the change, and the router would show it as it was. So once one is made, each later move inside Settings is read afresh
// at the address reached, and once the address leaves Settings, where nothing is drawn over the frame, router.refresh()
// reads the page and the sidebar (a Company's new name) and drops every copy kept from before.
// Next drops a replace that a newer one overtakes, so a move and its fresh read are never sent together, and a person who
// moves on meanwhile is never pulled back: a read waiting for the address is given up after `settle`.
const settle=10000;
export const redrawMark='redrawn';
const here=()=>`${location.pathname}${location.search}${location.hash}`;
const settingsAddress=/^\/c\/[^/]+\/settings$/;
const atSettings=()=>settingsAddress.test(location.pathname);
// Settings drawn over their own frame rather than over a page of the Company.
const overFrame=()=>atSettings()&&document.querySelector('[data-settings-frame]')!==null;
const marked=(at:string)=>new URL(at,location.href).searchParams.has(redrawMark);
let marksMade=0;
const withMark=(href:string,mark:string|null)=>{
 const url=new URL(href,location.href);
 if(mark) url.searchParams.set(redrawMark,mark); else url.searchParams.delete(redrawMark);
 return `${url.pathname}${url.search}${url.hash}`;
};
// Looked at each frame until the address passes `ready`, for `settle` at most.
function whenAddress(ready:(at:string)=>boolean,then:(at:string)=>void,gaveUp=()=>{}) {
 const until=Date.now()+settle;
 const look=()=>{ const at=here(); if(ready(at)) then(at); else if(Date.now()<until) requestAnimationFrame(look); else gaveUp(); };
 look();
}

type Router=ReturnType<typeof useRouter>;
// The copies the router keeps, behind since a fresh read over the frame (one per page): the address last read afresh, and
// until its mark shows, that read's mark and the address it was asked at, which is the router's, not a move of the person's.
let behind:{router:Router,read:string,mark:string|null,from:string|null}|null=null;
// Over the frame: the page at `href` is read afresh under a one-off address, then the address is given back without it.
function fresh(router:Router,href:string) {
 const mark=`${Date.now().toString(36)}${(marksMade++).toString(36)}`;
 const following=behind!==null;
 behind={router,read:withMark(href,null),mark,from:withMark(here(),null)};
 router.replace(withMark(href,mark),{scroll:false});
 const done=()=>{ if(behind?.mark===mark) { behind.mark=null; behind.from=null; } };
 whenAddress(at=>new URL(at,location.href).searchParams.get(redrawMark)===mark,at=>{ history.replaceState(null,'',withMark(at,null)); done(); },done);
 if(!following) requestAnimationFrame(followMoves);
}
// Each frame while the router's copies are behind: a move to an address not read since is read afresh there, inside
// Settings, and refreshed once out of them.
function followMoves() {
 if(!behind) return;
 const at=here();
 if(!marked(at)&&at!==behind.read&&at!==behind.from) {
  if(!overFrame()) { const {router}=behind; behind=null; router.refresh(); return; }
  fresh(behind.router,at);
 }
 requestAnimationFrame(followMoves);
}

function redrawsOf(router:Router) {
 const inPlace=()=>{ if(overFrame()) fresh(router,here()); else router.refresh(); };
 return {
  // The page draws the address it shows again, where it is, and every layout over it (the sidebar).
  inPlace,
  // The page moves to `href` as a link does, and reads it afresh there.
  to:(href:string)=>{
   if(overFrame()) { fresh(router,href); return; }
   if(href===here()) { router.refresh(); return; }
   router.replace(href,{scroll:false}); whenAddress(at=>at===href,()=>router.refresh());
  },
  // A part left as the person moves away: the page they reach is read again once the address is no longer this one, unless
  // every move is already read afresh.
  left:()=>{ const from=here(); whenAddress(at=>at!==from,()=>{ if(!behind) inPlace(); }); },
 };
}

// A part's own state kept through a fresh read over the frame (#3143). That read draws Settings under a new address, and
// Next keys a page by its search parameters, so it draws the whole page anew: every part's state starts again, and a
// Provider the Owner had open would be closed under their hand. A value held here is the one the part last drew, and a part
// drawn while that read is in flight takes it back; one drawn at any other time (Settings opened later) starts as it would.
const keptThrough=new Map<string,unknown>();
const reading=()=>behind?.mark!=null;
export function useKeptThroughRedraw<T>(key:string,initial:T):[T,(value:T)=>void] {
 const [value,setValue]=useState<T>(()=>reading()&&keptThrough.has(key)?keptThrough.get(key) as T:initial);
 useEffect(()=>{ keptThrough.set(key,value); },[key,value]);
 return [value,setValue];
}

// The same redraws for as long as the router is the same, so an effect may depend on them.
export function useSettingsRedraw() { const router=useRouter(); return useMemo(()=>redrawsOf(router),[router]); }
