'use client';
import { useEffect, useSyncExternalStore } from 'react';

// What the browser's tab calls the page (#5418): the page, and each thing open over it, say their names here, and one
// writer (app/unread-count.ts TabTitle) puts the topmost in document.title beside the unread count. A page shown inside
// another (a guest beside it, Ask Lead's dock) is a document of its own: what is said there never names the tab.
// Which name wins: what is open over the page, over what the page shows, over the page's own title. The order they are
// said in cannot tell this, as a part's effect runs before its page's.
export const PAGE=0, OVER=2;
const SHOWN=1;
// The Company's name (#5463, app/company-here.tsx): said beside the page's and never in its place.
export const COMPANY=-1;
type Said={name:string,rank:number};
let said:Said[]=[];
const listeners=new Set<()=>void>();
function tell(next:Said[]) { said=next; listeners.forEach(listener=>listener()); }
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const topOf=(company:boolean)=>said.filter(one=>(one.rank===COMPANY)===company).reduce<Said|undefined>((best,one)=>best&&best.rank>one.rank?best:one,undefined)?.name??'';
const top=()=>topOf(false), companyNamed=()=>topOf(true);

/** Says `name` while the caller is drawn; no name says nothing, so the one under it stands. Of one rank, the latest wins. */
export function useTabName(name:string|null|undefined,rank:number=SHOWN) {
 useEffect(()=>{
  if(!name) return;
  const mine={name,rank}; tell([...said,mine]);
  return ()=>tell(said.filter(one=>one!==mine));
 },[name,rank]);
}
/** useTabName for a page drawn on the server: the page's own title, unless `rank` says otherwise. */
export function TabName({name,rank=PAGE}:{name:string,rank?:number}) { useTabName(name,rank); return null; }
export const useTopTabName=()=>useSyncExternalStore(subscribe,top,()=>'');
export const useTabCompany=()=>useSyncExternalStore(subscribe,companyNamed,()=>'');
