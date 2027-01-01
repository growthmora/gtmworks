import { useSyncExternalStore } from 'react';
import { bringsReleases } from '@/lib/new-release';
import { bringOver } from '@/lib/quiet-moment';

// A new release on this device (#5796, ADR 0115): its worker (device/worker.js) brings its files behind the screen, and only then does the
// page look for the quiet moment to take it (app/page-open.tsx). Until it finds one, a line offers it (app/reach-line.tsx).
const within=60_000;
let here=false;
const listeners=new Set<()=>void>();
/** Takes the release that is here; null while there is none. What could not be handed to the page to come would be lost by the load: the
 * browser then asks the person first, as it does of any page with unsaved work. */
const take=()=>{ if(!bringOver()) addEventListener('beforeunload',event=>event.preventDefault(),{once:true}); location.reload(); };
export const useRelease=()=>useSyncExternalStore(changed=>{ listeners.add(changed); return ()=>{ listeners.delete(changed); }; },()=>here?take:null);

/** The newest release's files, once they are on the device, or are found not to come. */
async function brought() {
 const registration=await navigator.serviceWorker?.getRegistration('/'); await registration?.update();
 const coming=registration?.installing??registration?.waiting; if(!coming) return;
 await new Promise<void>(resolve=>{ const seen=()=>{ if(coming.state==='activated'||coming.state==='redundant') resolve(); }; coming.addEventListener('statechange',seen); seen(); });
}
/** Keeps the app's files on the device from here on. A page that is not served over https has no worker: it opens from the install alone. */
export function keepFiles() {
 void navigator.serviceWorker?.register('/device/worker',{scope:'/',updateViaCache:'none'}).catch(()=>undefined);
 bringsReleases(async()=>{
  await Promise.race([brought().catch(()=>undefined),new Promise(resolve=>setTimeout(resolve,within))]);
  here=true; listeners.forEach(each=>each());
 });
}
