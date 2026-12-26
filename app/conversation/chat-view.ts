'use client';
import { createContext, use } from 'react';
import type { DetailsAgent } from '@/app/agent-details';
import type { ThreadConversation } from '@/app/conversation/record';
import type { LiveStore } from '@/app/conversation/live-store';
import type { Selected } from '@/app/conversation/cite-words';
import type { ChatRead } from '@/app/details-after';
import type { ConversationStore } from '@/app/conversation/conversation-store';

type View={slug:string,agent:DetailsAgent|null,company:string,conversation:ThreadConversation,writer:boolean,person?:string,personName?:string,suggest:(text:string,later?:boolean,files?:readonly File[])=>void,cite:(cite:Selected)=>void,live:LiveStore,store:ConversationStore,chatRead?:ChatRead,send?:(words:string)=>Promise<string|null>};
// The chat around the transcript: what the transcript tells the title and the composer. `store`: the Conversation's own
// store (ADR 0063), which the transcript's reads fill and the head's title reads. `chatRead`: what the transcript tells the
// details beside it of its messages, which come first (app/details-after.ts). `send`: the person's words as their next message, by the
// composer (page-press.ts); absent where the reader writes nothing.
export const ChatView=createContext<View|null>(null);
export const useView=()=>use(ChatView)!;
