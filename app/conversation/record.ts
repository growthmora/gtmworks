'use client';
import { useMemo } from 'react';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { useSending, type Sending } from '@/lib/sending';
import { sentImageName } from '@/lib/sent-images';
import type { Filing } from '@/lib/turn-filing';

export type ThreadConversation=ConversationRecord['conversation'];

// What a Conversation draws while it is open: its frame, with each message its person sends drawn at once, before the
// send is answered (#756, `sending`), and the Agent shown working from then. Its messages are its Engine session's, which
// the Conversation's own view reads and lays in (app/c/[slug]/conversations/[id]/conversation.tsx); nothing here asks
// the server for a record (#883).
// `filing`: the Conversation store's, which files each send's Turn by the send's key (ADR 0063, #2755).
export function useConversationRecord({company,initial,filing,me}:{company:string,initial:ConversationRecord,filing?:Filing,me?:{id:string,name:string}}) {
 const {list:sendingList,start:sending,reading,release,unbegun,end,claim,handed,settle}=useSending({company,conversation:initial.conversation.id},filing);
 const drawn=useMemo(()=>withSending(initial,sendingList,me),[initial,sendingList,me]);
 return {record:drawn,sent:sendingList,sending,reading,release,unbegun,end,claim,handed,settle};
}
// The record as drawn: the messages just sent after it, and the Agent working on them. A message whose Run ended without
// the Engine storing it (#1101) is the person's and takes its place by its time; one still on its way or working is last.
// One whose answer was lost and whose Turn never began (#1940) is drawn as not sent (`unsent`).
const withSending=(record:ConversationRecord,list:Sending[],me?:{id:string,name:string}):ConversationRecord=>{
 if(!list.length) return record;
 const drawn=list.map(sending=>({id:sending.id,author:'person' as const,author_name:me?.name??'',...(me?.id?{author_id:me.id}:{}),body:sending.body,created_at:sending.at,kind:'sending' as const,
  ...(sending.ended?{ended:true as const}:{}),...(sending.ended&&sending.lost?{unsent:true as const}:{}),...(sending.posting?{posting:true as const}:{}),...(sending.pressed?{pressed:sending.pressed}:{}),...(sending.carries?.length?{carries:[...sending.carries]}:{}),...(sending.run?{run:sending.run}:{}),...(sending.row!==undefined?{row:sending.row}:{}),...(!sending.ended&&sending.queued?{behind:true as const}:{}),...(sending.files.length?{files:sending.files.map((name,at)=>({id:at,name,own:sentImageName(sending.key,at)}))}:{})}));
 const ended=drawn.filter(message=>message.ended);
 const active=drawn.filter(message=>!message.ended);
 // A message whose Run ended takes its place by its time; those still on their way or working are last (#1101).
 const messages=[...record.messages,...ended].sort((one,two)=>one.created_at.localeCompare(two.created_at)).concat(active);
 return {...record,pending:active.length>0,messages};
};
