'use client';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useParams } from 'next/navigation';
import { AgentFace } from '@/components/agent-face';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { Strip, Tile } from '@/app/composer-attachments';
import { useSidebarChats } from '@/app/sidebar-live';
import { maxLinkedChats } from '@/lib/attachments.mjs';
import { chatDragType, chatLinkStore, useChatLinkStore, type LinkedChat } from '@/app/conversation/linked-chat-row';

export type { LinkedChat };

// A Conversation linked in a message (#1505, spec #1460 story 69, A16; design-reference-conversation: 1-box-draft-attachments,
// "Dragging onto the box"), the box's side: a row of the person's list (linked-chat-row.tsx) dropped anywhere on the
// Conversation or linked from its ⋯ menu is held in the box as a filled tile, and the message carries it to the Agent as
// Hermes Desktop's `@session:` reference, which the server writes after checking the Conversation is the sender's own
// (lib/conversation-links.mjs). The open Conversation cannot be linked into itself. A linked Conversation is a reference,
// not a file, so it does not count toward a message's files.

/**
 * The box's Conversations linked: added by a row dropped anywhere on the Conversation, or by a row's menu, at most
 * maxLinkedChats and each once, never the Conversation the box is in. `on` is a box that takes them: a private
 * Conversation's on the Engine's socket. While it is, the list's rows can be dragged and linked. `said` is the line a
 * screen reader hears as one is linked, or is linked already.
 */
export function useChatLinks({on,conversation,box,busy,added}:{on:boolean,conversation:string|null,box:RefObject<HTMLElement|null>,busy:boolean,added:()=>void}) {
 const {t}=useI18n();
 const [chats,setChats]=useState<LinkedChat[]>([]);
 const [over,setOver]=useState(false);
 const [said,setSaid]=useState('');
 // What the box holds now, for a row linked from a menu or dropped: every change of it goes through set and add.
 const held=useRef<LinkedChat[]>([]);
 // The words are read as a Conversation is linked, so a new render's reader does not register the box again.
 const text=useRef(t);
 useEffect(()=>{ text.current=t; },[t]);
 const {dragged}=useChatLinkStore();
 useEffect(()=>{
  if(!on||!conversation) return;
  const add=(chat:LinkedChat)=>{
   if(busy||chat.id===conversation) return;
   const current=held.current;
   if(current.some(each=>each.id===chat.id)) { setSaid(text.current('chatLinkAlready',chat.title)); return; }
   if(current.length>=maxLinkedChats) return;
   held.current=[...current,chat]; setChats(held.current); setSaid(text.current('chatLinkAdded',chat.title));
   added();
  };
  chatLinkStore.set({target:conversation}); chatLinkStore.asks.add(add);
  const carries=(event:DragEvent)=>!!event.dataTransfer&&[...event.dataTransfer.types].includes(chatDragType);
  const area=()=>box.current?.closest('.chat')??box.current?.parentElement??null;
  let depth=0;
  const enter=(event:DragEvent)=>{ if(!carries(event)) return; depth++; setOver(true); };
  const overIt=(event:DragEvent)=>{ if(!carries(event)) return; event.preventDefault(); if(event.dataTransfer) event.dataTransfer.dropEffect=area()?.contains(event.target as Node)?'link':'none'; };
  const leave=(event:DragEvent)=>{ if(!carries(event)) return; depth=Math.max(0,depth-1); if(!depth) setOver(false); };
  const drop=(event:DragEvent)=>{
   if(!carries(event)) return; event.preventDefault(); depth=0; setOver(false); chatLinkStore.set({dragged:null});
   if(!area()?.contains(event.target as Node)) return;
   try { const chat=JSON.parse(event.dataTransfer!.getData(chatDragType)) as LinkedChat; if(typeof chat?.id==='string'&&typeof chat.title==='string') add(chat); } catch { /* Not a row of the list. */ }
  };
  const end=()=>{ depth=0; setOver(false); chatLinkStore.set({dragged:null}); };
  document.addEventListener('dragenter',enter); document.addEventListener('dragover',overIt); document.addEventListener('dragleave',leave); document.addEventListener('drop',drop); document.addEventListener('dragend',end);
  return ()=>{
   chatLinkStore.asks.delete(add); if(chatLinkStore.read().target===conversation) chatLinkStore.set({target:null});
   document.removeEventListener('dragenter',enter); document.removeEventListener('dragover',overIt); document.removeEventListener('dragleave',leave); document.removeEventListener('drop',drop); document.removeEventListener('dragend',end);
  };
 },[on,conversation,box,busy,added]);
 const set=(next:LinkedChat[])=>{ held.current=next; setChats(next); };
 return {chats,set,remove:(id:string)=>set(held.current.filter(each=>each.id!==id)),clear:()=>set([]),said,
  layer:over&&dragged&&dragged.id!==conversation?dragged:null};
}

// The dashed layer over the box while a row is dragged over the Conversation, naming it.
export function ChatDropLayer({chat,agent}:{chat:LinkedChat,agent:string}) {
 const {t}=useI18n();
 return <div className="drop" aria-hidden="true" data-drop="chat"><span className="drop__ic"><ShellIcon name="link"/></span><span className="drop__txt"><span className="drop__t">{t('chatLinkDrop')}</span>
  <span className="drop__m"><bdi dir="auto">{chat.title}</bdi>{' · '}{t('chatLinkReads',agent)}</span></span></div>;
}

// The face of the Agent a linked Conversation is with, as the list knows it; the Conversation's mark when it does not.
function LinkedMark({chat,size}:{chat:LinkedChat,size:number}) {
 const agent=useSidebarChats()?.find(each=>each.id===chat.id)?.agent;
 return agent?<AgentFace agent={agent} size={size}/>:<ShellIcon name="chat"/>;
}
// A linked Conversation in the box: a filled tile with its Agent's face, "Conversation · linked", whose preview says what
// linking does and opens it.
export function LinkedChatTile({chat,open,onOpen,onRemove}:{chat:LinkedChat,open:boolean,onOpen:()=>void,onRemove:()=>void}) {
 const {t}=useI18n();
 return <Tile name={chat.title} meta={t('chatLinkMeta')} lead={<span className="att__mark"><LinkedMark chat={chat} size={20}/></span>} reference open={open} onOpen={onOpen} onRemove={onRemove}/>;
}
export function LinkedChatPreview({chat,agent,close,remove}:{chat:LinkedChat,agent:string,close:()=>void,remove:()=>void}) {
 const {t}=useI18n(); const {slug}=useParams<{slug:string}>();
 return <Strip name={chat.title} meta={t('chatLinkMeta')} mark={<LinkedMark chat={chat} size={24}/>} close={close} remove={remove}
  extra={<Link className="sbtn" href={`/c/${slug}/conversations/${chat.id}`}><ShellIcon name="chat"/>{t('chatLinkOpen')}</Link>}>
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
