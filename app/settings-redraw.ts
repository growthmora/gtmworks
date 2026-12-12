'use client';
import { useCallback } from 'react';
import { useRouter } from 'next/navigation';

// Settings at their own address draw again from the server by moving to an address, never by router.refresh() (#3063).
// A move inside Settings at their address is drawn over the page (app/c/[slug]/@settings/(.)settings), and the frame
// under them stays at the address the page was loaded at; Next 16's refresh asks that frame again under the address the
// person moved to, the answer does not match, and Next loads the whole page again, cutting off whatever was clicked
// meanwhile. A replace reads Settings again with no reload: to the address the page already shows, Next reads its page
// afresh; to another one, a second replace reads afresh what the first may have drawn from the router's cache.
// With no address, the page draws the address it shows again where it is; with one, it moves there as a link does.
export function useSettingsRedraw() {
 const router=useRouter();
 return useCallback((href?:string)=>{
  const here=`${location.pathname}${location.search}${location.hash}`;
  const to=href??here;
  router.replace(to,{scroll:href!==undefined});
  if(to!==here) router.replace(to,{scroll:false});
 },[router]);
}
