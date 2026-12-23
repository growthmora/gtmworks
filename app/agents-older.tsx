'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';

// The one line for a capability that needs a newer version of the Company's Agents than they run (#4491): the app may be
// updated while Agents work, and each Company's Agents when they have finished. It stands where the capability would be, in
// place of an error or an empty part, and is no fault, so it is no alert. While it is drawn and the page is looked at, the page
// asks whether the Agents were updated, and then `onUpdated` is called once: a part reads again, a refused write's line is
// taken away. A line still drawn after that goes on asking.
export const agentsOlder='agentsOlder';
/** How long between two asks (ms). */
const askEvery=15000;
const firstPause=3000;

// One ask for every line of a Company drawn now, however many parts of a page wait for the same update.
const watches=new Map<string,{waiting:Set<()=>void>,stop:()=>void}>();
function whenUpdated(company:string,told:()=>void) {
 const watch=watches.get(company)??startWatch(company);
 watch.waiting.add(told);
 return ()=>{ watch.waiting.delete(told); if(!watch.waiting.size) watch.stop(); };
}
function startWatch(company:string) {
 const waiting=new Set<()=>void>(); const left=new AbortController(); let first:string|null=null; let asks=0;
 const ask=async()=>{
  if(document.visibilityState!=='visible') return;
  const runs=await fetch(`/api/agents-older?company=${encodeURIComponent(company)}`,{cache:'no-store',signal:left.signal})
   .then(answer=>answer.ok?answer.json() as Promise<{older:boolean|null,version:string|null}>:null).catch(()=>null);
  if(left.signal.aborted||!runs||runs.older===null) return;
  asks++;
  // Another version than at first is an update too, also when the app was updated again meanwhile.
  first??=runs.version;
  if(runs.older&&runs.version===first) return;
  stop();
  // Already updated at the first ask: the answer that drew the line may be a kept one, so it is not read again in a tight loop.
  if(asks===1) await new Promise(resolve=>setTimeout(resolve,firstPause));
  for(const told of [...waiting]) told();
 };
 const every=setInterval(ask,askEvery); document.addEventListener('visibilitychange',ask);
 const stop=()=>{ left.abort(); clearInterval(every); document.removeEventListener('visibilitychange',ask); if(watches.get(company)===watch) watches.delete(company); };
 const watch={waiting,stop}; watches.set(company,watch); void ask();
 return watch;
}

export function AgentsOlder({company,onUpdated}:{company:string,onUpdated:()=>void}) {
 const {t}=useI18n(); const updated=useRef(onUpdated);
 useEffect(()=>{ updated.current=onUpdated; });
 useEffect(()=>{
  // Told of an update, it waits for the next one: a line still drawn after that has something to wait for.
  let leave=()=>{}; const wait=()=>{ leave=whenUpdated(company,()=>{ updated.current(); wait(); }); };
  wait(); return ()=>leave();
 },[company]);
 return <span role="status" data-agents-older="">{t(agentsOlder)}</span>;
}

/** The line in a part the server drew, which draws the page again once the Agents are updated. */
export function AgentsOlderPage({company}:{company:string}) {
 const router=useRouter();
 return <AgentsOlder company={company} onUpdated={()=>router.refresh()}/>;
}
