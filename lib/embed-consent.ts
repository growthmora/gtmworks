'use client';
import { useCallback, useSyncExternalStore } from 'react';

// The sites a person agreed to load embeds from (#1489, spec #1460 B17): kept in their own browser, never on the server,
// so it is about this browser alone, as a person's unsent draft is (ADR 0046 item 4). Agreeing for one embed loads every
// embed of that site, in every Conversation, from then on. A browser that keeps nothing (a private window, storage
// refused) remembers for as long as the page is open, and asks again the next time.
const key='gtmworks:embed-sites';
const listeners=new Set<()=>void>();
const unkept=new Set<string>();

function kept():string[] {
 try {
  const stored=JSON.parse(localStorage.getItem(key)||'[]');
  return Array.isArray(stored)?stored.filter((site):site is string=>typeof site==='string'):[];
 } catch { return []; }
}
const agreedTo=(site:string)=>unkept.has(site)||kept().includes(site);
function subscribe(listener:()=>void) {
 listeners.add(listener);
 // Another tab's answer is this one's too.
 const changed=(event:StorageEvent)=>{ if(event.key===key||event.key===null) listener(); };
 window.addEventListener('storage',changed);
 return ()=>{ listeners.delete(listener); window.removeEventListener('storage',changed); };
}

/** Whether the person agreed to load from `site`, and their agreement. */
export function useSiteConsent(site:string):[boolean,()=>void] {
 const agreed=useSyncExternalStore(subscribe,()=>!!site&&agreedTo(site),()=>false);
 const agree=useCallback(()=>{
  if(!site||agreedTo(site)) return;
  try { localStorage.setItem(key,JSON.stringify([...kept(),site])); } catch { /* not kept: remembered below */ }
  // A browser that refused to keep it remembers it for as long as the page is open.
  if(!kept().includes(site)) unkept.add(site);
  for(const listener of listeners) listener();
 },[site]);
 return [agreed,agree];
}
