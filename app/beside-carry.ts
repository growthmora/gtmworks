'use client';
import { readStore } from '@/lib/hydrated';
import type { LinkBox } from '@/lib/side-frame';

// What a chat or a board is as it is opened beside another (#5172), shared by its row in the side panel, its tab and the two sides,
// which are far apart in the page. A row or a tab says which page it is with `data-beside`, its address below the Company's, and that is all
// a row does: the sides hear the drag and Alt+Enter of any of them (app/beside.tsx).

/** The names the strip of tabs reads (app/chat-tabs.tsx), by a tab's key: of every tab, of the two sides and of the saved pairs. */
export type PageName={title:string,icon?:'calendar'|'board'|'branch',agent?:string,gone?:boolean};
export const pageNames=readStore<Record<string,PageName>>({});
export const nameOf=(key:string)=>pageNames.get()[key];

/** The page carried by the mouse, and its name (`data-beside-name`), which a message box that takes a link to it says. */
export type Carried={page:string,name:string};
export const carriedPage=readStore<Carried|null>(null);

/** The message box of this window that takes a link to a chat, while one does (app/conversation/linked-chat.tsx). */
let box:LinkBox|null=null;
export const linkBox=()=>box;
export const offerLinkBox=(mine:LinkBox)=>{ box=mine; return ()=>{ if(box===mine) box=null; }; };

/** Asks the sides to open a page beside, as its row's menu does. */
export const openBesideAsks=new Set<(page:string)=>void>();
export const askOpenBeside=(page:string)=>openBesideAsks.forEach(open=>open(page));
