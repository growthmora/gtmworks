'use client';
import { useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';
import { closeDrawer, useNarrow, useShellFrame } from '@/app/frame';
import { RowSheet } from '@/app/conversation-sheet';
import { carriedPage } from '@/app/beside-carry';
import { useBesideItem } from '@/app/beside-item';
import type { RowDoors } from '@/app/conversation-card';

// A row of the person's list as a Conversation to link in a message (#1505; design-reference-conversation:
// 1-box-draft-attachments, "Dragging onto the box"): dragged onto the message box (app/beside.tsx, #5172), or linked from its ⋯ menu ("Link
// in the message", the keyboard's and a phone's way), while a box that takes a link is open. The list is drawn on every
// page of a Company, so this module holds only what the list needs; the box's side is linked-chat.tsx, with the strings
// only a Conversation shows.

export type LinkedChat={id:string,title:string};
// The box that takes a link, and the way to it, shared by the list and the box, which are far apart in the page.
type Shared={target:string|null};
let shared:Shared={target:null};
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
export const chatLinkStore={
 read:()=>shared,
 set:(next:Partial<Shared>)=>{ shared={...shared,...next}; for(const listener of listeners) listener(); },
 // `own`: the box's own picker read it as the person's, so it is taken though the list does not hold it.
 asks:new Set<(chat:LinkedChat,own?:boolean)=>void>(),
};
// What the list and the box share, read on every draw. A hook by its name, so the React Compiler calls it each draw
// and never keeps its first answer as a value of its own (#2827).
export const useChatLinkStore=()=>useSyncExternalStore(subscribe,()=>shared,()=>shared);

const pageOfChat=(id:string)=>`conversations/${id}`;
function useChatLinking(chat:LinkedChat) {
 const {t}=useI18n(); const {target}=useChatLinkStore(); const carried=useSyncExternalStore(carriedPage.subscribe,()=>carriedPage.get()?.page===pageOfChat(chat.id),()=>false);
 const here=target===chat.id;
 return {
  // A phone's list is a sheet over the screen: it slides away as a row is dragged or linked, so the box shows.
  drag:{'data-beside':pageOfChat(chat.id),'data-beside-name':chat.title,onDragStart:closeDrawer},
  dragging:carried,
  item:target?{key:'link',icon:'link' as const,label:t('chatLinkInMessage'),note:here?t('conversationMarkUnreadHere'):undefined,off:here,
   run:()=>{ closeDrawer(); for(const ask of chatLinkStore.asks) ask({id:chat.id,title:chat.title}); }}:null,
 };
}

// A row of the person's list, which drags to open it beside the page or to link it in a message box; faded while it is dragged.
export function ChatRowLink({chat,here,href,children,two=false,drawn,doors,describedBy}:{chat:LinkedChat&{unread?:boolean},here:boolean,href:string,children:ReactNode,two?:boolean,drawn?:(link:HTMLAnchorElement|null)=>void,doors?:RowDoors,describedBy?:string}) {
 const linking=useChatLinking(chat);
 return <Link ref={drawn} className={`sb-item thread-item${two?' thread-item--two':''}${chat.unread?' is-unread':''}${linking.dragging?' is-dragged':''}`} href={href} aria-current={here?'true':undefined} aria-describedby={describedBy} {...doors} {...linking.drag}>{children}</Link>;
}
// The row's ⋯ menu, with "Open beside" first (#5172), then "Link in the message" while a box that takes a link is open; on a phone it opens as a sheet
// (#4435), with the row's facts (`facts`, given the id its title takes) over the same items.
export function ChatRowMenu({chat,label,items,onOpen,facts}:{chat:LinkedChat,label:string,items:MoreMenuItem[],onOpen?:(open:boolean)=>void,facts:(id:string)=>ReactNode}) {
 const {item}=useChatLinking(chat); const beside=useBesideItem()(pageOfChat(chat.id)); const narrow=useNarrow(); const {sheet,setSheet}=useShellFrame();
 if(narrow&&setSheet) return <RowSheet sheet={sheet} setSheet={setSheet} label={label} items={item?[item,...items]:items} onOpen={onOpen} facts={facts}/>;
 return <MoreMenu label={label} look="thread-more" className="more-menu thread-menu" area=".thread-row" items={[...beside,...item?[item]:[],...items]} onOpen={onOpen}/>;
}
