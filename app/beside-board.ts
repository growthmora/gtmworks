'use client';
import { useSyncExternalStore } from 'react';
import type { BoardRef, BoardCarried } from '@/lib/carried-boards.mjs';
import { tabBoard } from '@/lib/chat-tabs.mjs';
import { readStore } from '@/lib/hydrated';
import { sideHost, type ThingBox } from '@/lib/side-frame';

// What a chat and the board beside it know of each other (#5173): the chat's message box, which board that is; the board, whether a
// message box beside it takes a Task or a node, and where it stands. The board is the other of the two pages (app/beside.tsx), told by the
// window that has both, or a whiteboard an Agent drew, open beside its chat in the chat's own page (app/board-pane.tsx).

const other=readStore<string|null>(null), drawn=readStore<string|null>(null);
/** The page the other side shows, by its tab, while both are on screen; null otherwise. */
export const tellBeside=(tab:string|null)=>other.set(tab);
/** A whiteboard open beside the chat in the chat's own page. Answers how it is taken back. */
export const drawnBeside=(board:string)=>{ drawn.set(board); return ()=>{ if(drawn.get()===board) drawn.set(null); }; };
const now=()=>drawn.get()??other.get();
const watch=(listener:()=>void)=>{ const off=[other.subscribe(listener),drawn.subscribe(listener)]; return ()=>off.forEach(each=>each()); };
/** The board beside this page's chat, or null. */
export function useBoardBeside():BoardRef|null { const tab=useSyncExternalStore(watch,now,()=>null); return tab?tabBoard(tab):null; }

let mine:ThingBox|null=null;
/** This window's message box, while it takes Tasks and nodes. Answers how it stops. */
export const offerThingBox=(box:ThingBox)=>{ mine=box; return ()=>{ if(mine===box) mine=null; }; };
export const thingBox=()=>mine;
let guest:{box:()=>ThingBox|null,frame:()=>Element|null}|null=null;
/** The page beside, lent by the window that has it (app/beside.tsx). */
export const lendGuestBox=(way:typeof guest)=>{ guest=way; };

/** The message box beside this board that takes a Task or a node, and where a point of this window is in the box's own. */
export function boxBeside():{box:ThingBox,at:(point:{x:number,y:number})=>{x:number,y:number}}|null {
 if(mine) return {box:mine,at:point=>point};
 if(!other.get()) return null;
 const host=sideHost(), box=host?host.things():guest?.box(); if(!box) return null;
 const frame=host?window.frameElement:guest?.frame(); const {left,top}=frame?.getBoundingClientRect()??{left:0,top:0};
 return {box,at:({x,y})=>host?{x:x+left,y:y+top}:{x:x-left,y:y-top}};
}

/** A Task or nodes of this window's board on their way, from the start of the drag to its end; null while no message box beside takes them.
 * A pointer over a page in a frame is that page's, so a frame of this window lets it through meanwhile (app/shell/beside.css). */
export function dragToBox(things:readonly BoardCarried[]) {
 const beside=boxBeside(); if(!beside||!things.length) return null;
 const frames=document.documentElement; frames.toggleAttribute('data-thing-drag',true); let over=false;
 const show=(now:boolean)=>{ if(now!==over) { over=now; beside.box.over(now?things[0]:null); } return over; };
 return {
  /** Whether it is held over the box, which says so. */
  over:(point:{x:number,y:number})=>{ const {x,y}=beside.at(point), at=beside.box.at(); return show(!!at&&at.width>0&&x>=at.left&&x<=at.right&&y>=at.top&&y<=at.bottom); },
  /** The end of it: put into the message when it was let go over the box. */
  end:(put:boolean)=>{ const taken=put&&over; frames.removeAttribute('data-thing-drag'); show(false); if(taken) beside.box.add(things); return taken; }};
}
export type ThingDrag=NonNullable<ReturnType<typeof dragToBox>>;
