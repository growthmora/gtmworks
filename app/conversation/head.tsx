'use client';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { useAgentState, useSidebarChats } from '@/app/sidebar-live';
import { Greeting } from '@/components/face-moments';
import { ProjectHead, ProjectTitle } from '@/app/projects';
import { HeadBack, HeadPill, type DetailsAgent } from '@/app/agent-details';
import type { DetailsPanel } from '@/app/details-panel';
import { conversationTitle, sessionTitle } from '@/lib/conversation-title.mjs';
import type { ThreadConversation } from '@/app/conversation/record';
import { WakeEar } from '@/app/wake-word';
import { MoreMenu } from '@/app/more-menu';
import { useConversationArchive } from '@/app/conversation-archive';
import { useConversationRename } from '@/app/conversation-rename';
import { useConversationDelete } from '@/app/conversation-delete';
import { toast } from '@/app/toast';
import { focusBack } from '@/app/while-saving';
import { writeClipboard } from '@/lib/clipboard';
import { conversationSessionId } from '@/app/conversation-archive-actions';
import { useRouter } from 'next/navigation';
import { useView } from '@/app/conversation/chat-view';
import { useChatName } from '@/app/chat-name';
import { useTabName } from '@/app/tab-name';

// A chat drawn by its Agent's name keeps the title the sidebar's poll reads of its session (#1228): a Conversation just
// started is opened before the Engine's list holds it (lib/conversation-list.ts waits only so long for it), and the page
// is not drawn again. The sidebar's list is a read of the Conversation like any other: it takes its number from the
// Conversation's store (ADR 0063), which keeps the newest title a list held, so a list that does not hold the session
// yet never takes one back.
function useTitleFeed(conversation:string,agentName:string) {
 const {store}=useView(); const chats=useSidebarChats();
 useEffect(()=>{
  if(!chats) return;
  // A row the list draws before it holds the session carries its Agent's name as its title: that is no title the session
  // gave, so it never takes the place of one a read held (#2839).
  const chat=chats.find(each=>each.id===conversation);
  store.titled(store.read(),chat?sessionTitle({title:chat.title,agentName}):null);
 },[chats,conversation,agentName,store]);
}
// The title the chat's read holds: the page's, or, for a chat drawn by its Agent's name, the one the sidebar's list held
// (above). Its head, its menu and the browser's tab name it by its sidebar row over this (app/chat-name.ts).
function useShownTitle(title:string,unnamed:boolean) {
 const {store}=useView();
 const held=useSyncExternalStore(store.subscribe,()=>store.view().title,()=>null);
 return (unnamed&&held)||title;
}

// The chat's head, as the loaded transcript keeps it (#297; design-reference-layout, #3706: back, the title, "Private", the ear and the menu `more` in one row): it subscribes to the frame's store, so the record
// arriving redraws it and never the page around the transcript. The reference's corner pill named the chat's Card on the
// old board, which is switched off (#846); a Card an Agent makes from a chat is its own row in the transcript (#844).
// `titled`: the title is the session's own (#881, renamed or titled by the Engine), which the record's first words never replace.
export function ChatHead({panel,agent,conversation,title:drawn,titled,unnamed,more}:{panel:DetailsPanel,agent:DetailsAgent|null,conversation:ThreadConversation,title:string,titled:boolean,unnamed:boolean,more?:ReactNode}) {
 const {t}=useI18n(); const {live:store,slug}=useView(); const title=useShownTitle(drawn,unnamed); useTitleFeed(conversation.id,conversation.agent_name);
 const live=useSyncExternalStore(store.subscribe,store.get,()=>undefined);
 const record=live?.record;
 // The head's face shows the Agent's state as the sidebar's tile does (app/sidebar-live), with what this chat knows.
 const state=useAgentState(conversation.agent_id??'');
 // The Engine's messages are a page of the end, not the Conversation's first words: its title stays the database's.
 const named=record&&!live?.engine&&!titled;
 const shown=useChatName(conversation.id,conversation.agent_name,named?conversationTitle({body:record.messages[0]?.body,file:record.messages[0]?.files?.[0]?.name,agent:conversation.agent_name}):title);
 useTabName(shown);
 return <><Greeting agent={conversation.agent_id}/><HeadPill panel={panel} agent={agent?.name} back={<HeadBack href={`/c/${slug}/conversations`} label={t('conversationBackToAll')}/>} sub={t('conversationPrivateHead')} face={<span aria-hidden="true" data-greet><AgentFace agent={conversation.face} name={conversation.agent_name} size={24} state={state} live/></span>} before={<ProjectTitle conversation={conversation.id}/>} corner={<><ProjectHead conversation={conversation.id}/><WakeEar/>{more}</>} title={shown} titleDir="auto"/></>;
}

// The chat head's own menu (#674; design-reference-card: #chat-more, popHTML 'chat'): rename the Conversation (#881),
// archive it, or restore it while it is archived, export it and delete it (#1261). Its person tidies their own, whatever
// their Role. A deleted Conversation leaves for All conversations. "Copy session ID" (#1507, B93) copies its Engine
// session's stored id, as Desktop's session menu does, read at each press: a first Turn may have made it since the page
// opened, and a session the Engine would not resume is replaced by a new one.
export function ChatMore({slug,company,conversation,title,unnamed,archived,changed}:{slug:string,company:string,conversation:ThreadConversation,title:string,unnamed:boolean,archived:boolean,changed:(archived:boolean)=>void}) {
 const {t}=useI18n(); const router=useRouter();
 const read=useShownTitle(title,unnamed); const chat={id:conversation.id,title:useChatName(conversation.id,conversation.agent_name,read)};
 const box=useRef<HTMLDivElement>(null);
 // An Undo leaves with its toast: the keyboard comes back to the menu the archive was made from.
 const {archive,restore,confirm}=useConversationArchive(company,(_ids,nowArchived)=>{ changed(nowArchived); if(!nowArchived) focusBack(box.current?.querySelector('button')); });
 const {rename,dialog}=useConversationRename(company);
 const chatActs=useConversationDelete(company,slug,()=>router.replace(`/c/${slug}/conversations`));
 const copySession=async()=>{
  const read=await conversationSessionId(company,conversation.id).catch(()=>null);
  if(read?.state==='none') { toast(t('conversationSessionNone'),{icon:'x'}); return; }
  if(read?.state!=='done') { toast(t('conversationSessionNotCopied'),{icon:'x'}); return; }
  if(await writeClipboard(read.session)) toast(t('conversationSessionCopied'),{icon:'check'});
  else toast(t('conversationSessionNotCopied'),{icon:'x'});
 };
 return <div className="chat__start" ref={box}><MoreMenu area=".chat__top"  label={t('conversationMore')} items={[{key:'rename',icon:'pencil',label:t('conversationRename'),run:()=>rename(chat)},archived
  ?{key:'restore',icon:'restore',label:t('conversationRestore'),run:()=>void restore([chat])}
  :{key:'archive',icon:'archive',label:t('conversationArchive'),run:()=>void archive([chat])},
  {key:'export',icon:'download',label:t('conversationExport'),run:()=>void chatActs.exportChat(chat)},
  {key:'session',icon:'copy',label:t('conversationCopySession'),run:()=>void copySession()},
  {key:'delete',icon:'trash',label:t('conversationDelete'),run:()=>chatActs.ask(chat)}]}/>{confirm}{dialog}{chatActs.confirm}</div>;
}
