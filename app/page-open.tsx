'use client';
import { useEffect } from 'react';
import { inDockFrame } from '@/lib/early-frame';
import { reopens } from '@/lib/install-reach';
import { bringOver, notePage, quiet } from '@/lib/quiet-moment';
import { releaseComes } from '@/lib/new-release';

// An open page's one socket to the web process of the build that drew it (#4495, lib/page-open.mjs): while it is open that
// build keeps running, so a page from before a new version goes on working. The browser says nothing on it. One that drops
// is opened again by the page's one rule (lib/install-reach.ts).
//
// What comes on it is the build that serves for good now, told to a page of another (#5814): the page loads itself, at the
// address it is at, at its first quiet moment (lib/quiet-moment.ts), so it does not hold the next version. It waits a random
// part of a minute first, as every open page is told in the same second. Two looks in a row find the moment quiet, so what
// one act hands to the next (a message sent, then its reply) is no moment between them. Only while its socket is open: the
// server is there to load from. Once for a version: a page that comes back of the old build all the same stays as it is.
const spread=60_000, looks=1000, inARow=2;
const loadedFor='gtmworks:loaded-for';
/** Notes that the page loads itself for this version; false when it already did, or cannot note it. */
function firstFor(serves:string) {
 try { if(sessionStorage.getItem(loadedFor)===serves) return false; sessionStorage.setItem(loadedFor,serves); return true; } catch { return false; }
}
const reload=()=>location.reload();
/** `build`: the one that drew this page (lib/build-identity.mjs), as Next tells the page's own code: it takes the attribute it
 * wrote off the document as it starts. A development server has none. */
export default function PageOpen({build=process.env.NEXT_DEPLOYMENT_ID,load=reload}:{build?:string,load?:()=>void}) {
 useEffect(()=>{
  if(!build) return;
  notePage();
  let socket:WebSocket|null=null, over=false;
  let looking:ReturnType<typeof setInterval>|undefined, told='';
  const rest=()=>{ clearInterval(looking); told=''; };
  const newer=(serves:string)=>{
   // The page in Lead's dock is loaded with the one around it, which is told too.
   if(serves===build||serves===told||inDockFrame()) return;
   rest(); told=serves; const from=Date.now()+Math.random()*spread; let row=0;
   // The Device app brings the release to the device first, and offers it (#5796, device/release.ts).
   let here=false; void releaseComes(serves).then(()=>{ here=true; });
   looking=setInterval(()=>{
    if(!here||Date.now()<from) return;
    row=quiet()?row+1:0; if(row<inARow) return;
    rest(); if(firstFor(serves)&&bringOver()) load();
   },looks);
  };
  const open=()=>{
   socket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/api/page-open?dpl=${encodeURIComponent(build)}`);
   socket.addEventListener('open',again.opened);
   socket.addEventListener('message',event=>newer(String(event.data)));
   socket.addEventListener('close',()=>{ rest(); if(!over) again.closed(); });
  };
  const again=reopens(open);
  open();
  return ()=>{ over=true; again.end(); rest(); socket?.close(); };
 },[build,load]);
 return null;
}
