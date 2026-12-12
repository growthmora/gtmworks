'use client';
import { useRouter } from 'next/navigation';

// Settings at their own address draw again from the server by a replace to an address, never by router.refresh() (#3063).
// A move inside Settings at their address is drawn over the page (app/c/[slug]/@settings/(.)settings), and the frame
// under them stays at the address the page was loaded at; Next 16's refresh asks that frame again under the address the
// person moved to, the answer does not match, and Next loads the whole page again, cutting off whatever was clicked
// meanwhile. A replace to the address the page already shows reads its page afresh with no reload.
// Next drops a replace that a newer one overtakes, so a move and its fresh read are never sent together: the move goes
// first, and once the address shows it, the page there is replaced in place, read afresh rather than from the router's
// cache. A person who moves on meanwhile is never pulled back: the read is given up after `settle`.
const settle=10000;
const here=()=>`${location.pathname}${location.search}${location.hash}`;

type Router=ReturnType<typeof useRouter>;
function redrawsOf(router:Router) {
  const inPlace=()=>router.replace(here(),{scroll:false});
  // The page is read again once the address passes `ready`, looked at each frame until then.
  const once=(ready:(at:string)=>boolean)=>{
   const until=Date.now()+settle;
   const look=()=>{ if(ready(here())) inPlace(); else if(Date.now()<until) requestAnimationFrame(look); };
   look();
  };
  return {
   // The page draws the address it shows again, where it is.
   inPlace,
   // The page moves to `href` as a link does, and reads it afresh there.
   to:(href:string)=>{ const moving=href!==here(); router.replace(href); if(moving) once(at=>at===href); },
   // A part left as the person moves away: the page they reach is read again once the address is no longer this one.
   left:()=>{ const from=here(); once(at=>at!==from); },
  };
}

export function useSettingsRedraw() { return redrawsOf(useRouter()); }
