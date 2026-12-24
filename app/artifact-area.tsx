'use client';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Card } from '@/lib/reply-embeds.mjs';
import type { MessageFile } from '@/lib/conversations';
import type { PreviewKind } from '@/app/reply-cards';

// What an Agent made, opened large (#4562): a page, a drawing, a diagram or code its reply holds, or a file it handed over.
// It opens beside the chat, in the place of the Agent's details, and over the whole screen where the chat is narrow
// (app/artifact-pane.tsx). Nothing opens by itself, and the pane's code and content are fetched when it is opened, never as the
// chat is.

export type MadeCard=Extract<Card,{kind:'artifact'|'diagram'}>;
/** What is open: a card of a reply, with its version in the chat (0 for one that has none), or a file. */
export type Made={card:MadeCard,version:number}|{file:MessageFile,kind:PreviewKind,href:string};
type Open=(what:Made,from:HTMLElement)=>void;
const Place=createContext<Open>(()=>{});
export const useOpenMade=()=>useContext(Place);

const MadePane=lazy(()=>import('@/app/artifact-pane'));

/** The replies of one chat, whose made things open here. `texts`: every reply's words, in order, whose artifacts are the
 * versions. `files`: every file of the chat as it was handed over or changed, so that an open one is read again. */
export function MadeArea({chat,texts,files,c,children}:{chat:string,texts:string[],files:MessageFile[],c:(key:string,...values:unknown[])=>string,children:ReactNode}) {
 const [open,setOpen]=useState<{chat:string,what:Made,at:number}|null>(null);
 const opener=useRef<HTMLElement|null>(null);
 // The same function for the page's life: a context that changed would draw every reply again.
 const press=useCallback<Open>((what,from)=>{ opener.current=from; setOpen(now=>({chat,what,at:(now?.at??0)+1})); },[chat]);
 const close=useCallback(()=>setOpen(null),[]);
 // Closed, the focus goes back to what opened it, once the pane is gone (a screen it covered takes no focus before), unless
 // the person has moved it on, as by asking for the details.
 const shown=open!==null;
 useEffect(()=>{ if(shown||!opener.current) return; if(document.activeElement===document.body&&opener.current.isConnected) opener.current.focus(); opener.current=null; },[shown]);
 return <Place value={press}>{children}
  {open?.chat===chat&&<Suspense fallback={null}><MadePane key={open.at} what={open.what} from={opener} texts={texts} files={files} close={close} c={c}/></Suspense>}
 </Place>;
}

// The pane beside a chat takes the place of the Agent's details (app/agent-details.tsx), which come back when it is closed or
// when their own button is pressed. It is kept here, since the two are drawn in different parts of the page.
let beside:(()=>void)|null=null; const watchers=new Set<()=>void>();
export function setMadeBeside(close:(()=>void)|null) { beside=close; watchers.forEach(watcher=>watcher()); }
const watch=(watcher:()=>void)=>{ watchers.add(watcher); return ()=>{ watchers.delete(watcher); }; };
/** Closes what is open beside the chat; null when nothing is. */
export const useMadeBeside=()=>useSyncExternalStore(watch,()=>beside,()=>null);
