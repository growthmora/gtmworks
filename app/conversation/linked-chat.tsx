'use client';
import { useEffect, useState, useSyncExternalStore, type DragEvent as ReactDragEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { Strip, Tile } from '@/app/composer-attachments';
import { useSidebarChats } from '@/app/sidebar-live';
import { maxLinkedChats } from '@/lib/attachments.mjs';
import { MoreMenu, type MoreMenuItem } from '@/app/more-menu';

// A Conversation linked in a message (#1505, spec #1460 story 69, A16; design-reference-conversation: 1-box-draft-attachments,
// "Dragging onto the box"). A row of the person's own list is dragged onto the Conversation, or linked from its ⋯ menu
// ("Link in the message", the keyboard's and a phone's way); the box holds it as a filled tile, and the message carries
// it to the Agent as Hermes Desktop's `@session:` reference, which the server writes after checking the Conversation is
// the sender's own (lib/conversation-links.mjs). The open Conversation cannot be linked into itself. A linked Conversation
// is a reference, not a file, so it does not count toward a message's files.

export type LinkedChat={id:string,title:string};
// What a dragged row carries: its own type, so a drag of a row is never taken for files, a link or text.
const dragType='application/x-gtmworks-conversation';

// The row being dragged and the box that takes a link, shared by the list and the box, which are far apart in the page.
type Shared={dragged:LinkedChat|null,target:string|null};
let shared:Shared={dragged:null,target:null};
const listeners=new Set<()=>void>();
const set=(next:Partial<Shared>)=>{ shared={...shared,...next}; for(const listener of listeners) listener(); };
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const useShared=()=>useSyncExternalStore(subscribe,()=>shared,()=>shared);
// The box asked to link one from a row's menu.
const asks=new Set<(chat:LinkedChat)=>void>();

/** What a row of the list needs to be linked: dragged (each but the open Conversation's own), and its menu's
 * "Link in the message", offered while a box that takes a link is open. */
function useChatLinking(chat:LinkedChat) {
 const {t}=useI18n(); const {dragged,target}=useShared();
 const here=target===chat.id;
 return {
  drag:target&&!here?{draggable:true,onDragStart:(event:ReactDragEvent<HTMLElement>)=>{
   event.dataTransfer.setData(dragType,JSON.stringify({id:chat.id,title:chat.title}));
   event.dataTransfer.effectAllowed='link';
   set({dragged:{id:chat.id,title:chat.title}});
  },onDragEnd:()=>set({dragged:null})}:{},
  dragging:dragged?.id===chat.id,
  item:target?{key:'link',icon:'link' as const,label:t('chatLinkInMessage'),note:t(here?'chatLinkHere':'chatLinkNote'),off:here,
   run:()=>{ for(const ask of asks) ask({id:chat.id,title:chat.title}); }}:null,
 };
}

/**
 * The box's Conversations linked: added by a row dropped anywhere on the Conversation, or by a row's menu, at most
 * maxLinkedChats and each once, never the Conversation the box is in. `on` is a box that takes them: a private
 * Conversation's on the Engine's socket. While it is, the list's rows can be dragged and linked.
 */
export function useChatLinks({on,conversation,box,busy,added}:{on:boolean,conversation:string|null,box:RefObject<HTMLElement|null>,busy:boolean,added:()=>void}) {
 const [chats,setChats]=useState<LinkedChat[]>([]);
 const [over,setOver]=useState(false);
 const {dragged}=useShared();
 useEffect(()=>{
  if(!on||!conversation) return;
  const add=(chat:LinkedChat)=>{
   if(busy||chat.id===conversation) return;
   setChats(current=>current.some(each=>each.id===chat.id)||current.length>=maxLinkedChats?current:[...current,chat]);
   added();
  };
  set({target:conversation}); asks.add(add);
  const carries=(event:DragEvent)=>!!event.dataTransfer&&[...event.dataTransfer.types].includes(dragType);
  const area=()=>box.current?.closest('.chat')??box.current?.parentElement??null;
  let depth=0;
  const enter=(event:DragEvent)=>{ if(!carries(event)) return; depth++; setOver(true); };
  const overIt=(event:DragEvent)=>{ if(!carries(event)) return; event.preventDefault(); if(event.dataTransfer) event.dataTransfer.dropEffect=area()?.contains(event.target as Node)?'link':'none'; };
  const leave=(event:DragEvent)=>{ if(!carries(event)) return; depth=Math.max(0,depth-1); if(!depth) setOver(false); };
  const drop=(event:DragEvent)=>{
   if(!carries(event)) return; event.preventDefault(); depth=0; setOver(false); set({dragged:null});
   if(!area()?.contains(event.target as Node)) return;
   try { const chat=JSON.parse(event.dataTransfer!.getData(dragType)) as LinkedChat; if(typeof chat?.id==='string'&&typeof chat.title==='string') add(chat); } catch { /* Not a row of the list. */ }
  };
  const end=()=>{ depth=0; setOver(false); set({dragged:null}); };
  document.addEventListener('dragenter',enter); document.addEventListener('dragover',overIt); document.addEventListener('dragleave',leave); document.addEventListener('drop',drop); document.addEventListener('dragend',end);
  return ()=>{
   asks.delete(add); if(shared.target===conversation) set({target:null});
   document.removeEventListener('dragenter',enter); document.removeEventListener('dragover',overIt); document.removeEventListener('dragleave',leave); document.removeEventListener('drop',drop); document.removeEventListener('dragend',end);
  };
 },[on,conversation,box,busy,added]);
 return {chats,set:setChats,remove:(id:string)=>setChats(current=>current.filter(each=>each.id!==id)),clear:()=>setChats([]),
  layer:over&&dragged&&dragged.id!==conversation?dragged:null};
}

// The dashed layer over the box while a row is dragged over the Conversation, naming it.
export function ChatDropLayer({chat,agent}:{chat:LinkedChat,agent:string}) {
 const {t}=useI18n();
 return <div className="drop" aria-hidden="true" data-drop="chat"><span className="drop__ic"><ShellIcon name="link"/></span><span className="drop__txt"><span className="drop__t">{t('chatLinkDrop')}</span>
  <span className="drop__m"><bdi dir="auto">{chat.title}</bdi>{' · '}{t('chatLinkReads',agent)}</span></span></div>;
}

// A linked Conversation in the box: a filled tile, "Conversation · linked", whose preview says what linking does.
export function LinkedChatTile({chat,open,onOpen,onRemove}:{chat:LinkedChat,open:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t}=useI18n();
 return <Tile name={chat.title} meta={t('chatLinkMeta')} lead={<span className="att__mark"><ShellIcon name="chat"/></span>} reference open={open} onOpen={onOpen} onRemove={onRemove}/>;
}
export function LinkedChatPreview({chat,agent,close,remove}:{chat:LinkedChat,agent:string,close:()=>void,remove:()=>void}) {
 const {t}=useI18n();
 return <Strip name={chat.title} meta={t('chatLinkMeta')} mark={<ShellIcon name="chat"/>} close={close} remove={remove}>
  <div className="apv-link"><p className="apv__l"><ShellIcon name="lock"/><span>{t('chatLinkSafe',agent)}</span></p></div>
 </Strip>;
}

// A linked Conversation under a sent message: a filled chip with its title as the person's list names it, which opens it;
// one the list does not hold now (archived, or older than the list) is named as a linked Conversation.
export function LinkedChatChip({chat,slug}:{chat?:string,slug:string}):ReactNode {
 const {t}=useI18n(); const listed=useSidebarChats();
 const title=chat?listed?.find(each=>each.id===chat)?.title:undefined;
 const inner=<><ShellIcon name="chat"/><bdi dir="auto">{title??t('chatLinked')}</bdi></>;
 return chat?<Link className="file-chip file-chip--ref" data-ref="chat" href={`/c/${slug}/conversations/${chat}`}>{inner}</Link>
  :<span className="file-chip file-chip--ref" data-ref="chat">{inner}</span>;
}

// A row of the person's list, which drags to link it while a box that takes a link is open; faded while it is dragged.
export function ChatRowLink({chat,here,href,children}:{chat:LinkedChat&{unread?:boolean},here:boolean,href:string,children:ReactNode}) {
 const linking=useChatLinking(chat);
 return <Link className={`sb-item thread-item${chat.unread?' is-unread':''}${linking.dragging?' is-dragged':''}`} href={href} aria-current={here?'true':undefined} title={chat.title} {...linking.drag}>{children}</Link>;
}
// The row's ⋯ menu, with "Link in the message" first while a box that takes a link is open.
export function ChatRowMenu({chat,label,items}:{chat:LinkedChat,label:string,items:MoreMenuItem[]}) {
 const {item}=useChatLinking(chat);
 return <MoreMenu label={label} look="thread-more" className="more-menu thread-menu" items={item?[item,...items]:items}/>;
}
