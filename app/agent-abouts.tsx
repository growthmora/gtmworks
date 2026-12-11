'use client';
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { partUrl } from './settings-part-read';
import { settingsReads } from '@/lib/settings-part-queue.mjs';

// Every Agent's About is the Engine profile's description (#2104): one read for the screen, after it is drawn (ADR 0030),
// shared by the sidebar, a chat, an Agent's details and Settings. A read that fails leaves every About out: gtmworks keeps
// no copy to fall back to.
type Answer={state:'found',abouts:Record<string,string>}|{state:'unread',abouts:Record<string,string>};
const none:Record<string,string>={};
const Abouts=createContext<Record<string,string>>(none);

// A save or an Agent made on the page changes what the map should hold without changing the address: it is asked again.
let version=0;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
/** Asks every mounted screen for the Engine's Abouts again, after a save or an Agent was made. */
export function invalidateAgentAbouts() { version++; for(const listener of listeners) listener(); }

export function AgentAboutsProvider({company,children}:{company:string,children:ReactNode}) {
 const pathname=usePathname(); const search=useSearchParams().toString();
 const key=`${company}|${pathname}?${search}`;
 const asked=useSyncExternalStore(subscribe,()=>version,()=>0);
 // A read belongs to the screen it was asked for: a screen drawn again never shows the one before's.
 const [held,setHeld]=useState<{key:string,abouts:Record<string,string>}>({key:'',abouts:none});
 const abouts=held.key===key?held.abouts:none;
 useEffect(()=>{
  const askedFor=`${company}|${pathname}?${search}`;
  let live=true; const stop=new AbortController();
  void settingsReads(()=>fetch(partUrl(company,'abouts'),{cache:'no-store',signal:stop.signal})
   .then(async response=>response.ok?await response.json() as {data?:Answer}:null),stop.signal)
   .then(body=>{ if(live) setHeld({key:askedFor,abouts:body?.data?.state==='found'?body.data.abouts:none}); })
   .catch(()=>{ if(live) setHeld({key:askedFor,abouts:none}); });
  return ()=>{ live=false; stop.abort(); };
 },[company,pathname,search,asked]);
 return <AgentAboutsValue abouts={abouts}>{children}</AgentAboutsValue>;
}

/** The Abouts a screen holds, given as they are: the provider above puts what it read here, and a test the Engine's own descriptions. */
export function AgentAboutsValue({abouts,children}:{abouts:Record<string,string>,children:ReactNode}) { return <Abouts.Provider value={abouts}>{children}</Abouts.Provider>; }

/** Every Agent's About this screen read, by Agent id. */
export const useAgentAbouts=()=>useContext(Abouts);
/** One Agent's About, or nothing while the screen's read is on its way or after it failed. */
export function useAgentAbout(agent:string|undefined):string|undefined {
 const abouts=useContext(Abouts);
 return agent?abouts[agent]:undefined;
}
