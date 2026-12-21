'use client';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';

// How a part draws again from the server after a change (#3063, #3035). Settings are a page of the Company's frame
// (#3812), drawn at their one address like any other page, so router.refresh() reads the page and every layout over it
// (the rail's and the context panel's Company name and Agents) again, keeping what the person has open and typed.
// A redraw waiting for the address it moved to is given up after `settle`, so a person who moves on meanwhile is never
// pulled back.
const settle=10000;
const here=()=>`${location.pathname}${location.search}${location.hash}`;
// Looked at each frame until the address passes `ready`, for `settle` at most.
function whenAddress(ready:(at:string)=>boolean,then:(at:string)=>void) {
 const until=Date.now()+settle;
 const look=()=>{ const at=here(); if(ready(at)) then(at); else if(Date.now()<until) requestAnimationFrame(look); };
 look();
}

type Router=ReturnType<typeof useRouter>;
function redrawsOf(router:Router) {
 const inPlace=()=>router.refresh();
 return {
  // The page draws the address it shows again, where it is, and every layout over it (the rail and the context panel).
  inPlace,
  // The page moves to `href` as a link does, and reads it afresh there. A phone section opened from the list pushes it so
  // the browser's Back returns to the list (#3950); every other move replaces the one before it.
  to:(href:string,replace=true)=>{
   if(href===here()) { router.refresh(); return; }
   if(replace) router.replace(href,{scroll:false}); else router.push(href,{scroll:false});
   whenAddress(at=>at===href,()=>router.refresh());
  },
  // A part left as the person moves away: the page they reach is read again once the address is no longer this one.
  left:()=>{ const from=here(); whenAddress(at=>at!==from,inPlace); },
 };
}

// The same redraws for as long as the router is the same, so an effect may depend on them.
export function useSettingsRedraw() { const router=useRouter(); return useMemo(()=>redrawsOf(router),[router]); }

type Save<A extends unknown[]>=(...args:A)=>Promise<string>;
// A save that answers '' once kept, or what went wrong, whose kept change the page draws in place (#3121): the person's
// look and voice, saved by server actions that revalidate nothing.
export function useRedrawnSave<A extends unknown[]>(save:Save<A>):Save<A> {
 const {inPlace}=useSettingsRedraw();
 return async(...args:A)=>{ const failure=await save(...args); if(!failure) inPlace(); return failure; };
}
