import { useSyncExternalStore } from 'react';
import type { HandedKind } from '@/lib/hand-over.mjs';

// "Hand to an Agent" (#5150) is asked from a whiteboard, the Kanban board, a Plan card and a chat, and drawn once, in the frame
// (app/hand-over.tsx). A person whose Role runs no command has no window there, so no menu offers it to them.

/** What is handed over: `words` as they stand on the person's screen, `href` the way back to it, for one whose page does not know
 * the Company's address made of it. `conversation` is the private
 * Conversation a reply stands in, which takes it; from anywhere else a new one does. `team`: a Team chat's reply. */
export type Handed={kind:HandedKind,words:string,href:string|((slug:string)=>string),name?:string,conversation?:{id:string,agent:string|null,agentName:string},team?:boolean,
 /** Told once the Conversation it stands in took it, with the Turn it began. */
 taken?:(run?:string)=>void};

let opener:((thing:Handed)=>void)|null=null; const watching=new Set<()=>void>();
/** The frame's window, there while it is drawn. */
export function handOverWindow(open:(thing:Handed)=>void):()=>void {
 opener=open; watching.forEach(tell=>tell());
 return ()=>{ if(opener===open) { opener=null; watching.forEach(tell=>tell()); } };
}
/** Opens the window with a thing, or null where there is none to open. */
export const handOver=():((thing:Handed)=>void)|null=>opener;
const watch=(tell:()=>void)=>{ watching.add(tell); return ()=>{ watching.delete(tell); }; };
export const useHandOver=()=>useSyncExternalStore(watch,handOver,()=>null);
