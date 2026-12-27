'use client';
import { useSyncExternalStore } from 'react';

// What is in the hand, kept outside React's state (#5415): a Task, a column and the Trash zone each read their own mark, so
// only the ones whose mark changes are drawn again while a Task is picked up, carried and let go. A context around the board
// drew every Task of a year's board at each step.

/** A Card's id: the old board's are numbers, the Engine's board's are strings (#837). */
export type Id=string|number;
/** The copy in the hand: the Task it is of, the box it was picked up from, and whether it is on its way back there. */
export type Copy={key:number,id:Id,left:number,top:number,width:number,height:number,flying:boolean};
export type Held={copy:Copy|null,
 /** Where it would land (#174): the column under the pointer, the Card it would sit above (null at the column's end), and whether that column refuses it. */
 column:string|null,before:Id|null,blocked:boolean,
 /** The other Tasks carried with it while several chosen Tasks are dragged together (#2160). */ along:ReadonlySet<Id>|null,
 /** Whether the pointer is on the Trash zone (#2161). */ trash:boolean,
 /** What a screen reader was last told. */ said:string};
export const nothingHeld={copy:null,column:null,before:null,blocked:false,along:null,trash:false} as const;

export function heldStore() {
 let held:Held={...nothingHeld,said:''};
 const followers=new Set<()=>void>();
 return {
  get:()=>held,
  set(next:Partial<Held>) {
   if((Object.keys(next) as (keyof Held)[]).every(key=>held[key]===next[key])) return;
   held={...held,...next}; followers.forEach(follower=>follower());
  },
  subscribe(follower:()=>void) { followers.add(follower); return ()=>{ followers.delete(follower); }; },
 };
}
export type HeldStore=ReturnType<typeof heldStore>;

// Each mark is a plain value, so a part is drawn again only when its own changes.
function useMark<T extends string|number>(store:HeldStore,read:(held:Held)=>T,none:T):T {
 return useSyncExternalStore(store.subscribe,()=>read(store.get()),()=>none);
}
/** A Card's marks: 1, it is dimmed in its place (in the hand, on its way back, or going along); 2, the carried one would land above it. */
export const useCardMark=(store:HeldStore,id:Id|null)=>useMark(store,({copy,along,before})=>id===null?0:(copy?.id===id||along?.has(id)?1:0)+(before===id?2:0),0);
/** A column's mark while the carried Task is over it. */
export const useColumnMark=(store:HeldStore,column:string)=>useMark(store,held=>held.column!==column?'':held.blocked?'blocked':held.before===null?'end':'over','');
/** The Trash zone's: 1 while a Task is carried, 2 while it is over the zone. */
export const useTrashMark=(store:HeldStore)=>useMark(store,({copy,trash})=>trash?2:copy&&!copy.flying?1:0,0);
export const useSaid=(store:HeldStore)=>useMark(store,held=>held.said,'');
export const useCopy=(store:HeldStore)=>useSyncExternalStore(store.subscribe,()=>store.get().copy,()=>null);
