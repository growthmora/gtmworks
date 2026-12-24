'use client';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useParams } from 'next/navigation';
import { AgentFace } from '@/components/agent-face';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { Strip, Tile } from '@/app/composer-attachments';
import { useOwnSidebarChats, useSidebarChats } from '@/app/sidebar-live';
import { useComposerPlace } from '@/app/composer-place';
import { maxLinkedChats } from '@/lib/attachments.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { searchFold, typedWordStart } from '@/lib/arabic-search.mjs';
import { toast } from '@/app/toast';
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
 // The person's own Conversations, as their list holds them now, read when one is linked.
 const chatsListed=useOwnSidebarChats(); const listed=useRef(chatsListed);
 useEffect(()=>{ listed.current=chatsListed; },[chatsListed]);
 useEffect(()=>{
  if(!on||!conversation) return;
  const add=(chat:LinkedChat,own=false)=>{
   if(busy||chat.id===conversation) return;
   // Only the person's own Conversations (their list's rows) and the Team chats they read are linked (#3706, CRITIQUE Fix 1):
   // anything else dropped is refused here, as the server refuses it (lib/conversation-links.mjs).
   if(!own&&!linkableHere(chat.id,listed.current)) { setSaid(text.current('chatLinkOnlyOwn')); toast(text.current('chatLinkOnlyOwn'),{icon:'x'}); return; }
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
 const listed=useSidebarChats()?.find(each=>each.id===chat.id)?.agent;
 const agent=chat.id.startsWith('team:')?chat.id.slice(5):listed;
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
  extra={<Link className="sbtn" href={chat.id.startsWith('team:')?`/c/${slug}/team/${chat.id.slice(5)}`:`/c/${slug}/conversations/${chat.id}`}><ShellIcon name="chat"/>{t('chatLinkOpen')}</Link>}>
  <div className="apv-link"><p className="apv__l"><ShellIcon name="lock"/><span>{t('chatLinkSafe',agent)}</span></p></div>
 </Strip>;
}

// A linked Conversation under a sent message: a filled chip with its title as the person's list names it, which opens it;
// one the list does not hold now (archived, or older than the list) is named as a linked Conversation.
// A linked Team chat (`team:<Agent>`, #3706) is named for its Agent and opens the Team chat.
export function LinkedChatChip({chat,team,slug}:{chat?:string,team?:string,slug:string}):ReactNode {
 const {t}=useI18n(); const listed=useSidebarChats();
 const teamAgent=chat?.startsWith('team:')?chat.slice(5):null;
 const title=teamAgent&&team?t('teamChatWith',team):chat?listed?.find(each=>each.id===chat)?.title:undefined;
 const inner=<><ShellIcon name={teamAgent?'team':'chat'}/><bdi dir="auto">{title??t('chatLinked')}</bdi></>;
 return chat?<Link className="file-chip file-chip--ref" data-ref="chat" href={teamAgent?`/c/${slug}/team/${teamAgent}`:`/c/${slug}/conversations/${chat}`}>{inner}</Link>
  :<span className="file-chip file-chip--ref" data-ref="chat">{inner}</span>;
}

// A name the box links by (#3706): one of the person's own Conversations their list holds, or a Team chat (`team:<Agent>`),
// which the server checks they read. Before the list is read, a Conversation's id is let through for the server to check.
const linkableHere=(id:string,listed:{id:string}[]|null|undefined)=>id.startsWith('team:')?isUuid(id.slice(5)):isUuid(id)&&(!listed||listed.some(each=>each.id===id));

// "Link a conversation…" (#3706; design-reference-layout r10-homes: the + menu's picker, CRITIQUE Fix 1): the person's own
// Conversations and the Team chats of the Agents they may talk to, never anyone else's private words. A row links it as
// a dragged row does; Escape or Cancel closes it. The newest are offered, then every one of them by its title: the sidebar's
// list until the Shell's read of them all is back.
const pickedAtOnce=12;
export function LinkChatPicker({conversation,agents,close}:{conversation:string,agents:{id:string,name:string}[],close:(focus:boolean)=>void}) {
 const {t}=useI18n(); const listed=useOwnSidebarChats(); const menu=useRef<HTMLDivElement>(null); const field=useRef<HTMLInputElement>(null);
 const place=useComposerPlace(); const [every,setEvery]=useState<{id:string,title:string,agent?:string}[]|null>(null); const [typed,setTyped]=useState('');
 const closing=useRef(close);
 useEffect(()=>{ closing.current=close; },[close]);
 useEffect(()=>{
  // On a phone the field waits for a press, which brings the keyboard up over the list.
  if(field.current&&!matchMedia('(pointer: coarse)').matches) field.current.focus(); else menu.current?.querySelector<HTMLButtonElement>('.menu__item')?.focus();
  // A press outside closes it, as the + menu does.
  const outside=(event:MouseEvent)=>{ if(!menu.current?.contains(event.target as Node)) closing.current(false); };
  document.addEventListener('click',outside);
  return ()=>document.removeEventListener('click',outside);
 },[]);
 const company=place?.company, read=place?.conversations;
 useEffect(()=>{ let left=false; if(company&&read) void read(company).then(found=>{ if(!left&&found) setEvery(found); },()=>{}); return ()=>{ left=true; }; },[company,read]);
 const yours=(every??listed??[]).filter(chat=>chat.id!==conversation);
 const words=searchFold(typed).split(' ').filter(Boolean);
 const fits=(name:string)=>{ const folded=searchFold(name); return words.every(word=>typedWordStart(folded,word)>=0); };
 const found=yours.filter(chat=>fits(chat.title)); const own=found.slice(0,pickedAtOnce);
 const teams=agents.filter(agent=>fits(t('teamChatWith',agent.name)));
 const many=yours.length>pickedAtOnce||agents.length>pickedAtOnce;
 const link=(chat:LinkedChat)=>{ close(true); for(const ask of chatLinkStore.asks) ask(chat,true); };
 const keys=(event:ReactKeyboardEvent)=>{
  const list=[...menu.current?.querySelectorAll<HTMLButtonElement>('.menu__item')??[]]; const at=list.indexOf(document.activeElement as HTMLButtonElement);
  const move=(index:number)=>{ event.preventDefault(); list[index]?.focus(); };
  if(event.key==='ArrowDown') move((at+1)%list.length); else if(event.key==='ArrowUp') move(at<0?list.length-1:(at-1+list.length)%list.length);
  else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
 };
 return <div ref={menu} className="menu link-pick" onKeyDown={keys}>
  {many&&<input ref={field} className="link-pick__find" type="search" dir="auto" autoComplete="off" spellCheck={false} aria-label={t('chatLinkFind')} placeholder={t('chatLinkFind')} value={typed} maxLength={200} onChange={event=>setTyped(event.target.value)}/>}
  <div role="menu" aria-label={t('chatLinkPick')}>
  <div className="menu__label">{t('chatLinkYours')}</div>
  {own.length?own.map(chat=><button key={chat.id} type="button" className="menu__item" role="menuitem" onClick={()=>link({id:chat.id,title:chat.title})}>
   <span aria-hidden="true">{chat.agent?<AgentFace agent={chat.agent} size={20}/>:<ShellIcon name="chat"/>}</span><bdi className="menu__t" dir="auto">{chat.title}</bdi></button>)
   :<p className="menu__d link-pick__none">{t(yours.length?'chatLinkNoneFound':'chatLinkNoneYours')}</p>}
  {found.length>own.length&&<p className="menu__d link-pick__none" role="status">{t('chatLinkFirst',String(own.length),String(found.length))}</p>}
  {teams.length>0&&<><div className="menu__sep" role="separator"/><div className="menu__label">{t('chatLinkTeamChats')}</div></>}
  {teams.map(agent=><button key={agent.id} type="button" className="menu__item" role="menuitem" onClick={()=>link({id:`team:${agent.id}`,title:t('teamChatWith',agent.name)})}>
   <span aria-hidden="true"><AgentFace agent={agent.id} size={20}/></span><bdi className="menu__t">{t('teamChatWith',agent.name)}</bdi></button>)}
  <div className="menu__sep" role="separator"/>
  <button type="button" className="menu__item" role="menuitem" onClick={()=>close(true)}><ShellIcon name="x"/><span className="menu__t">{t('chatLinkCancel')}</span></button>
  </div>
 </div>;
}
