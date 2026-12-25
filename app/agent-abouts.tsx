'use client';
import { readOrder } from '@/lib/read-order';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { noChange, readStore } from '@/lib/hydrated';
import { usePathname, useSearchParams } from 'next/navigation';
import { partUrl } from './settings-part-read';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { withinLimit } from '@/lib/within-limit';

// Every Agent's About is the Engine profile's description (#2104): one read for the screen, after it is drawn (ADR 0030),
// shared by the sidebar, a chat, an Agent's details and Settings. A read that fails leaves every About out: gtmworks keeps
// no copy to fall back to.
type Answer={state:'found',abouts:Record<string,string>}|{state:'unread',abouts:Record<string,string>};
const none:Record<string,string>={};
// The context holds a store, never the map itself (#2564): the store stays the same object while its map changes, so a
// read that lands re-draws only the readers already drawn. A context value that changed would reach every part of the page
// still waiting to be revealed (a Suspense boundary React has not hydrated yet), and React would draw each of those again
// in the browser while the server's copy still waits, hidden, beside it: Settings → Models held every section twice.
type Store={get:()=>Record<string,string>,server:()=>Record<string,string>,subscribe:(listener:()=>void)=>()=>void};
const given=(abouts:Record<string,string>):Store=>({get:()=>abouts,server:()=>abouts,subscribe:noChange});
const Abouts=createContext<Store>(given(none));

// A save or an Agent made on the page changes what the map should hold without changing the address: it is asked again.
let version=0;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
/** Asks every mounted screen for the Engine's Abouts again, after a save or an Agent was made. */
export function invalidateAgentAbouts() { version++; for(const listener of listeners) listener(); }

// How long a good read stands for the pages opened after it, as a Settings part's own (app/settings-part-read.tsx): the
// Engine reads every Agent's profile for this one line, and it was asked on every press, page and query alike. An About
// changed here is read at once (`invalidateAgentAbouts`); one changed elsewhere shows on the first page opened after this.
const freshFor=60_000;

/** `person`: whom the page was drawn for. The Engine answers each reader the Agents they see, so a read is one person's. */
export function AgentAboutsProvider({company,person='',children}:{company:string,person?:string,children:ReactNode}) {
 const pathname=usePathname(); const search=useSearchParams().toString();
 const asked=useSyncExternalStore(subscribe,()=>version,()=>0);
 // Another screen of the same Company keeps the Abouts it has while its own read is under way (#4074): a tab's change used
 // to take every About off the page and put it back, moving what stands under it. Its read's answer replaces them, an
 // answer that could not be read takes them away, and another Company, or another person signed in, starts with none.
 const reader=`${person}\n${company}`;
 const [held,setHeld]=useState<{reader:string,abouts:Record<string,string>}>({reader:'',abouts:none});
 const abouts=held.reader===reader?held.abouts:none;
 // The page was drawn with none (the server reads no About); what this screen read is put in the store before it paints.
 const [store]=useState(()=>({...readStore<Record<string,string>>(none),server:()=>none}));
 useLayoutEffect(()=>{ store.set(abouts); },[store,abouts]);
 // The last read asked, which a page opened while it is on its way waits for: whose, after which save, and when it was
 // answered well (0 while it is on its way, null once it failed: the next page asks again).
 const last=useRef<{of:string,at:number|null}|null>(null); const [reads]=useState(readOrder);
 useEffect(()=>{
  const of=`${reader}\n${asked}`;
  if(last.current?.of===of&&last.current.at!==null&&(last.current.at===0||Date.now()-last.current.at<freshFor)) return;
  reads.fence();
  const mine={of,at:0 as number|null}; last.current=mine;
  const land=(abouts:Record<string,string>|null)=>{ mine.at=abouts?Date.now():null; setHeld({reader,abouts:abouts??none}); };
  // Its limit is counted from when the queue sends it, and frees its place there (#5031).
  reads.ask(asked=>settingsReads(()=>withinLimit(asked,signal=>readRoute(partUrl(company,'abouts'),{signal})
   .then(async response=>response.ok?await response.json() as {data?:Answer}:null)),asked),
   body=>land(body.data?.state==='found'?body.data.abouts:null),{failed:()=>land(null)});
 },[company,reader,pathname,search,asked,reads]);
 useEffect(()=>()=>{ reads.fence(); last.current=null; },[reads]);
 return <Abouts.Provider value={store}>{children}</Abouts.Provider>;
}

/** The Abouts a screen holds, given as they are: the provider above puts what it read here, and a test the Engine's own descriptions. */
export function AgentAboutsValue({abouts,children}:{abouts:Record<string,string>,children:ReactNode}) {
 const store=useMemo(()=>given(abouts),[abouts]);
 return <Abouts.Provider value={store}>{children}</Abouts.Provider>;
}

/** Every Agent's About this screen read, by Agent id. */
export function useAgentAbouts() {
 const store=useContext(Abouts);
 return useSyncExternalStore(store.subscribe,store.get,store.server);
}
/** Whether the screen's read has answered, so a part that keeps an About's room can let it go when there is none. */
export function useAboutsRead() { return useAgentAbouts()!==none; }
/** One Agent's About, or nothing while the screen's read is on its way or after it failed. */
export function useAgentAbout(agent:string|undefined):string|undefined {
 const abouts=useAgentAbouts();
 return agent?abouts[agent]:undefined;
}
