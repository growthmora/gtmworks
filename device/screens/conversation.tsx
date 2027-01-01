import { useMemo } from 'react';
import type { ConversationScreen } from '@/app/c/[slug]/conversations/[id]/screen-read';
import type { NewChatScreen } from '@/app/c/[slug]/chat/[[...agent]]/screen-read';
import type { FirstMessages } from '@/lib/conversation-messages/first';
import { apart } from '../apart';
import { useLanded, type Chat } from '../landed';
import type { Draws, Given } from '../screens';

const useCode=apart(['conversation'],()=>import('@/app/c/[slug]/conversations/[id]/screen'));
// Its newest messages are a piece of its read too; read again, its transcript holds them.
function Conversation({slug,person,data}:Given) {
 const {ConversationOpened}=useCode(), {details,messages,...read}=data as Chat<ConversationScreen>&{messages:Promise<FirstMessages>|null};
 // Messages that were lost on their way are read by the transcript itself, as those the server could not read are.
 const readable=useMemo(()=>messages&&messages.catch(():FirstMessages=>({state:'unread'})),[messages]);
 return <ConversationOpened slug={slug} person={person} data={read} details={useLanded(details)} messages={useLanded(readable)}/>;
}
const useNewChat=apart(['new-chat'],()=>import('@/app/c/[slug]/chat/[[...agent]]/screen'));
function NewChat({slug,data}:Given) { const {NewChatOpened}=useNewChat(), {details,...read}=data as Chat<NewChatScreen>; return <NewChatOpened slug={slug} data={read} details={useLanded(details)}/>; }
export const conversation:Draws<'conversation'>={conversation:Conversation,'new-chat':NewChat};
