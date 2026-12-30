import type { SidebarNow } from '@/app/sidebar-live';
import type { BoardCarried } from './carried-boards.mjs';
import type { ComposerAsked } from './composer-focus';

// A page drawn beside the one that is open (#5172, ADR 0094): the real page, in a frame named `gw-side`, as Lead's dock is drawn in one
// of its own (lib/early-frame.ts, which hides the window's own parts in it before it paints). This module is what the two windows say to
// each other: `SideHost` is the open window's, for the page in the frame, and `SideGuest` that page's, for the window.
export const sideFrameName='gw-side';
/** Whether this window is the page beside. */
export const inSideFrame=()=>typeof window!=='undefined'&&window.name===sideFrameName&&window.parent!==window&&window.parent===window.top;

/** The message box of a page, as a chat dragged over it is linked there: where it stands in its own window, the Conversation it is in,
 * and what it does as a chat is held over it and let go. */
export type LinkBox={conversation:string,at:()=>DOMRect|null,over:(chat:{id:string,title:string}|null)=>void,add:(chat:{id:string,title:string})=>void};
/** The message box of a chat, as a Task or a node of the board beside it is put into the message (#5173): where it stands in its own
 * window, what it does as one is held over it, and its answer to one let go there. `agent`: whom the chat is with. */
export type ThingBox={agent:string,at:()=>DOMRect|null,over:(thing:BoardCarried|null)=>void,add:(things:readonly BoardCarried[])=>void};
/** Of the page beside. `go`: opens a page in its own side, with what a message box there is to be given; it makes no step of
 * the browser's history, which the window writes. `leave`: it is closed; calls back
 * once nothing it sent to be kept is on its way, or answers false when nothing is. `told`: the answer of the side panel's poll. `back`: takes the keyboard.
 * `beside`: the open window's page, by its tab, while both are on screen; `things`: its message box, as a board takes it. */
export type SideGuest={beside:(tab:string|null)=>void,things:()=>ThingBox|null,go:(address:string,asked:ComposerAsked|null)=>void,box:()=>LinkBox|null,told:(answer:SidebarNow)=>void,back:()=>void,leave:(then:()=>void)=>boolean};
export type NewChat={becomes:(conversation:string,agent:string,left:boolean)=>void};
export type SideHost={
 /** The page beside is ready, and answers what tells the window it is gone. */
 ready:(from:Window,guest:SideGuest)=>void,
 /** Its address changed (lib/early-frame.ts): the browser's history is the open window's to write. */
 moved:(from:Window,address:string,how:'push'|'replace')=>void,
 /** The tab it is (lib/chat-tabs.mjs), and the Agent its chat is with. */
 is:(from:Window,key:string|null,agent:string|null)=>void,
 used:(from:Window)=>void,
 /** The keyboard left it, for a page an Agent made or a board in a frame of its own, which says nothing itself: the window looks where it went. */
 look:()=>void,
 /** The new chat on it as its first message is sent (app/chat-tabs-store.ts newChatTab). */
 newChat:()=>NewChat|null,
 /** A page asked for in it: whether the window took it, for the other side or for the whole of itself. */
 press:(address:string,asked:ComposerAsked|null)=>boolean,
 /** A key pressed in it that may be the strip's, before the page takes it. */
 tabKey:(event:KeyboardEvent)=>void,
 search:()=>void,
 /** The message box of the open window's page that takes a Task or a node (#5173). */
 things:()=>ThingBox|null,
 /** Asks the side panel's poll at once: the page beside has none of its own. */
 refresh:()=>void,
};
declare global { interface Window { gtmworksBeside?:SideHost } }

/** The open window, from the page beside it; null in any other window, and while the open one is not ready. */
export function sideHost():SideHost|null { if(!inSideFrame()) return null; try { return window.parent.gtmworksBeside??null; } catch { return null; } }
/** Whether a page that has just been drawn may take the keyboard: not from the page it stands beside (#5172). */
export function keyboardIsFree() { if(!inSideFrame()) return true; try { const at=window.parent.document.activeElement; return !at||at===window.parent.document.body||at===window.frameElement; } catch { return true; } }
