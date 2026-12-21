'use client';
import { createContext, use } from 'react';
import type { DetailsAgent } from '@/app/agent-details';
import type { ThreadConversation } from '@/app/conversation/record';
import type { LiveStore } from '@/app/conversation/live-store';
import type { ConversationStore } from '@/app/conversation/conversation-store';

type View={slug:string,agent:DetailsAgent|null,company:string,conversation:ThreadConversation,writer:boolean,person?:string,personName?:string,suggest:(text:string,later?:boolean)=>void,live:LiveStore,store:ConversationStore};
// The chat around the transcript: what the transcript tells the title and the composer. `store`: the Conversation's own
// store (ADR 0063), which the transcript's reads fill and the head's title reads.
export const ChatView=createContext<View|null>(null);
export const useView=()=>use(ChatView)!;
