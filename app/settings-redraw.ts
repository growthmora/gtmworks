'use client';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';

// How a part draws again from the server after a change (#3063, #3035). Off Settings' address, and on it while a page of the
// Company is under them, router.refresh() reads the page and every layout again (the sidebar's Company name and Agents).
// Settings reached at their own address are drawn over the Company's frame (app/c/[slug]/[[...section]] at `settings`, which
// carries `data-settings-frame`), and a refresh there is read as any. A move inside them is drawn over that frame by
// app/c/[slug]/@settings/(.)settings (which carries `data-settings-moved`), and from then on Next 16 cannot read the address
// afresh again: a refresh, or a replace to it once its kept copy is stale, asks the frame again at the Settings address, the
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
// The fresh read gives the page a new address to key it by, so React mounts every part drawn under the frame afresh: what a
// part held is gone, the focus with it (#3142). A part that moves the focus after its change names where it goes
// (`focus`, an element's id), and once the fresh read is drawn the redraw puts it there, unless the person has put it
// on a control since; a container of it holding the focus (the page, or the Settings dialog drawn again) is no control. Off
// the frame the part stays mounted and moves the focus itself.
// Next drops a replace that a newer one overtakes, so a move and its fresh read are never sent together, and a person who
// moves on meanwhile is never pulled back: a read waiting for the address is given up after `settle`.
const settle=10000;
export const redrawMark='redrawn';
const here=()=>`${location.pathname}${location.search}${location.hash}`;
const settingsAddress=/^\/c\/[^/]+\/settings$/;
const atSettings=()=>settingsAddress.test(location.pathname);
// Settings moved inside over their own frame, rather than over a page of the Company or as first drawn at their address:
// where router.refresh() would load the whole page again.
const overFrame=()=>atSettings()&&document.querySelector('[data-settings-frame]')!==null;
const refreshReloads=()=>overFrame()&&document.querySelector('[data-settings-moved]')!==null;
const marked=(at:string)=>new URL(at,location.href).searchParams.has(redrawMark);
let marksMade=0;
const withMark=(href:string,mark:string|null)=>{
 const url=new URL(href,location.href);
 if(mark) url.searchParams.set(redrawMark,mark); else url.searchParams.delete(redrawMark);
 return `${url.pathname}${url.search}${url.hash}`;
};
// Looked at each frame until `ready` passes (the address, or the page drawn), for `settle` at most.
function whenReady(ready:(at:string)=>boolean,then:(at:string)=>void,gaveUp=()=>{}) {
 const until=Date.now()+settle;
 const look=()=>{ const at=here(); if(ready(at)) then(at); else if(Date.now()<until) requestAnimationFrame(look); else gaveUp(); };
 look();
}

// The focus put on `id` once it is drawn, if what holds it is only a container of it: the control that had it left with
// the part drawn before.
function focusOnceDrawn(id:string) {
 let target:HTMLElement|null=null;
 whenReady(()=>(target=document.getElementById(id))!==null,()=>{
  const active=document.activeElement;
  if(target&&(!active||(active!==target&&active.contains(target)))) target.focus({preventScroll:true});
 });
}

type Router=ReturnType<typeof useRouter>;
type RedrawOptions={focus?:string};
// The copies the router keeps, behind since a fresh read over the frame (one per page): the address last read afresh, and
// until its mark shows, that read's mark and the address it was asked at, which is the router's, not a move of the person's.
let behind:{router:Router,read:string,mark:string|null,from:string|null}|null=null;
// Over the frame: the page at `href` is read afresh under a one-off address, then the address is given back without it.
function fresh(router:Router,href:string,{focus}:RedrawOptions={}) {
 const mark=`${Date.now().toString(36)}${(marksMade++).toString(36)}`;
 const following=behind!==null;
 behind={router,read:withMark(href,null),mark,from:withMark(here(),null)};
 router.replace(withMark(href,mark),{scroll:false});
 // A read given up is no read: its address is read afresh when it is reached.
 const done=(read:boolean)=>{ if(behind?.mark===mark) { behind.mark=null; behind.from=null; if(!read) behind.read=''; } };
 whenReady(at=>new URL(at,location.href).searchParams.get(redrawMark)===mark,at=>{ history.replaceState(null,'',withMark(at,null)); done(true); if(focus) focusOnceDrawn(focus); },()=>done(false));
 if(!following) requestAnimationFrame(followMoves);
}
// Each frame while the router's copies are behind: a move to an address not read since is read afresh there, inside
// Settings, and refreshed once out of them.
// The layouts alone, behind with nothing read afresh: read once Settings are left (a fresh read at the address reads no
// layout, and the sidebar is under Settings meanwhile).
function layoutsOnceLeft(router:Router) {
 if(behind) return;
 behind={router,read:withMark(here(),null),mark:null,from:null};
 requestAnimationFrame(followMoves);
}
function followMoves() {
 if(!behind) return;
 const at=here();
 // A read given up whose address the router shows after all: the address is given back without its mark.
 if(marked(at)&&new URL(at,location.href).searchParams.get(redrawMark)!==behind.mark) history.replaceState(null,'',withMark(at,null));
 else if(!marked(at)&&at!==behind.read&&at!==behind.from) {
  if(!refreshReloads()) { const {router}=behind; behind=null; router.refresh(); return; }
  fresh(behind.router,at);
 }
 requestAnimationFrame(followMoves);
}

function redrawsOf(router:Router) {
 const inPlace=(options?:RedrawOptions)=>{ if(refreshReloads()) fresh(router,here(),options); else router.refresh(); };
 return {
  // The page draws the address it shows again, where it is, and every layout over it (the sidebar); over the frame, the
  // focus goes to `options.focus` once drawn.
  inPlace,
  // The page moves to `href` as a link does, and reads it afresh there. A move from Settings' own frame is drawn over it
  // (moved inside), where a refresh after it would reload, so it is one fresh read, before any move as after.
  to:(href:string)=>{
   if(overFrame()) { fresh(router,href); return; }
   if(href===here()) { router.refresh(); return; }
   router.replace(href,{scroll:false}); whenReady(at=>at===href,()=>router.refresh());
  },
  // The layouts over the page (the sidebar's Agents) read again: at once, or once Settings are left where a refresh
  // would load the whole page again.
  layouts:()=>{ if(refreshReloads()) layoutsOnceLeft(router); else router.refresh(); },
  // A part left as the person moves away: the page they reach is read again once the address is no longer this one, unless
  // every move is already read afresh.
  left:()=>{ const from=here(); whenReady(at=>at!==from,()=>{ if(!behind) inPlace(); }); },
 };
}

// The same redraws for as long as the router is the same, so an effect may depend on them.
export function useSettingsRedraw() { const router=useRouter(); return useMemo(()=>redrawsOf(router),[router]); }
