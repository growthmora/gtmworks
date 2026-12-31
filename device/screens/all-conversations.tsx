import { ConversationsView } from '@/app/c/[slug]/conversations/screen';
import type { ConversationsScreen } from '@/app/c/[slug]/conversations/screen-read';
import type { Draws, Given } from '../screens';

function Conversations({slug,person,data}:Given) { return <ConversationsView slug={slug} person={person} data={data as ConversationsScreen}/>; }
export const allConversations:Draws<'allConversations'>={conversations:Conversations};
