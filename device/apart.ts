import { use } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';

// With no connection the code waits for it, as the read does (lib/link.tsx), and the page on the screen stays (#5792).
const connected=()=>new Promise<void>(back=>addEventListener('online',()=>back(),{once:true}));

const codeOf=new Map<MovedScreen,()=>Promise<unknown>>();
/** Asks for the code of a screen that comes apart. */
export const bring=(screen:MovedScreen)=>codeOf.get(screen)?.();

/** The code of `screens`, which comes as their read is asked for (device/router.ts), so the app's first load goes without it: `bring` asks
 * for it, and again after it failed. The answer is a hook that gives the code to what is drawn of it, which waits for the one asked. Each
 * area's file in device/screens/ names its own. */
export function apart<Code>(screens:MovedScreen[],load:()=>Promise<Code>) {
 let coming:Promise<Code>|undefined, failed=false;
 const ask=()=>{
  if(!coming||failed) { failed=false; coming=navigator.onLine===false?connected().then(load):load(); coming.catch(()=>{ failed=true; }); }
  return coming;
 };
 for(const screen of screens) codeOf.set(screen,ask);
 return ()=>use(coming??ask());
}
