'use client';
import { createContext, use } from 'react';
import type { DetailsAgent } from '@/app/agent-details';
import type { ThreadConversation } from '@/app/conversation/record';
import type { LiveStore } from '@/app/conversation/live-store';

type View={slug:string,agent:DetailsAgent|null,company:string,conversation:ThreadConversation,writer:boolean,suggest:(text:string,later?:boolean)=>void,live:LiveStore};
// The chat around the transcript: what the transcript tells the title and the composer.
export const ChatView=createContext<View|null>(null);
export const useView=()=>use(ChatView)!;
