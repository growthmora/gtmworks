import { use } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';

/** Code that comes as a screen's read is asked for (device/router.ts), so the app's first load goes without it. `bring` asks for it,
 * and again after it failed; what is drawn of it waits for the one asked. */
function apart<Code>(load:()=>Promise<Code>) {
 let coming:Promise<Code>|undefined, failed=false;
 const bring=()=>{
  if(!coming||failed) { failed=false; coming=load(); coming.catch(()=>{ failed=true; }); }
  return coming;
 };
 return {bring,useCode:()=>use(coming??bring())};
}
export const agents=apart(()=>import('@/app/c/[slug]/agents/[[...rest]]/screen'));
export const conversation=apart(()=>import('@/app/c/[slug]/conversations/[id]/screen'));
export const library=apart(()=>import('@/app/c/[slug]/[[...section]]/library-screen'));
export const newChat=apart(()=>import('@/app/c/[slug]/chat/[[...agent]]/screen'));
export const settings=apart(()=>import('@/app/c/[slug]/settings/screen'));
export const skills=apart(()=>import('@/app/c/[slug]/[[...section]]/skills-screen'));
export const teamChat=apart(()=>import('@/app/c/[slug]/team/[agent]/screen'));

const codeOf:{[screen in MovedScreen]?:()=>Promise<unknown>}={agent:agents.bring,agents:agents.bring,conversation:conversation.bring,library:library.bring,'new-chat':newChat.bring,
 'settings-section':settings.bring,skills:skills.bring,'team-chat':teamChat.bring};
/** Asks for the code of a screen that comes apart. */
export const bring=(screen:MovedScreen)=>codeOf[screen]?.();
