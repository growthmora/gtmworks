import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import { ConversationsView } from '@/app/c/[slug]/conversations/screen';
import type { ConversationsScreen } from '@/app/c/[slug]/conversations/screen-read';
import type { ConversationScreen } from '@/app/c/[slug]/conversations/[id]/screen-read';
import type { NewChatScreen } from '@/app/c/[slug]/chat/[[...agent]]/screen-read';
import type { TeamChatScreen } from '@/app/c/[slug]/team/[agent]/screen-read';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import type { FirstMessages } from '@/lib/conversation-messages/first';
import type { AgentScreen, AgentsScreen } from '@/app/c/[slug]/agents/[[...rest]]/screen-read';
import type { OpenedSection, SettingsFrameData } from '@/app/c/[slug]/settings/screen-read';
import type { SkillsScreen } from '@/app/c/[slug]/[[...section]]/skills-read';
import { agents, conversation, library, newChat, settings, skills, teamChat } from './apart';

/** What a screen is drawn from: its read's `data`, and `around`, the read of what stands around it, for a screen that has one. */
type Given={slug:string,person:string,data:unknown,around?:unknown};
type Draw=(given:Given)=>ReactNode;

// A screen whose code comes apart from the app's first load (device/apart.ts).
function Agents({slug,data}:Given) { const {AgentsView}=agents.useCode(); return <AgentsView slug={slug} data={data as AgentsScreen}/>; }
function Agent({slug,person,data}:Given) { const {AgentView}=agents.useCode(); return <AgentView slug={slug} person={person} data={data as AgentScreen}/>; }
function Library({slug,data}:Given) { const {LibraryView}=library.useCode(); return <LibraryView slug={slug} data={data as {company:string}}/>; }
function Settings({slug,person,data,around}:Given) { const {SettingsView}=settings.useCode(); return <SettingsView slug={slug} person={person} frame={around as SettingsFrameData} opened={data as OpenedSection}/>; }
function Skills({slug,person,data}:Given) { const {SkillsView}=skills.useCode(); return <SkillsView slug={slug} person={person} data={data as SkillsScreen}/>; }

// A chat with the pieces of its read, which come after it: the details of its Agent, and a Conversation's newest messages. Read again, it
// has the details in place, and its transcript holds its messages.
type Chat<Screen>=Screen&{details:Promise<AgentDetailsView>|AgentDetailsView|null};
/** A piece as it lands, given to the page by a draw of its own. React holds a part that waited for its promise back until 300 ms after the
 * last placeholder it drew, however soon the piece came; what a draw brings it shows at once. */
function useLanded<Piece>(piece:Piece):Piece {
 const [landed,setLanded]=useState<{of:Piece,as:Piece}|null>(null);
 useEffect(()=>{
  if(!(piece instanceof Promise)) return;
  let here=true;
  // Marked as React marks a promise it has read, so it is read in that same draw. One that failed is the page's own to say.
  piece.then(value=>{ if(here) setLanded({of:piece,as:Object.assign(Promise.resolve(value),{status:'fulfilled',value}) as Piece}); },()=>undefined);
  return ()=>{ here=false; };
 },[piece]);
 return landed?.of===piece?landed.as:piece;
}
function Conversation({slug,person,data}:Given) {
 const {ConversationOpened}=conversation.useCode(), {details,messages,...read}=data as Chat<ConversationScreen>&{messages:Promise<FirstMessages>|null};
 // Messages that were lost on their way are read by the transcript itself, as those the server could not read are.
 const readable=useMemo(()=>messages&&messages.catch(():FirstMessages=>({state:'unread'})),[messages]);
 return <ConversationOpened slug={slug} person={person} data={read} details={useLanded(details)} messages={useLanded(readable)}/>;
}
function NewChat({slug,data}:Given) { const {NewChatOpened}=newChat.useCode(), {details,...read}=data as Chat<NewChatScreen>; return <NewChatOpened slug={slug} data={read} details={useLanded(details)}/>; }
function TeamChat({slug,data}:Given) { const {TeamChatOpened}=teamChat.useCode(), {details,...read}=data as Chat<TeamChatScreen>; return <TeamChatOpened slug={slug} data={read} details={useLanded(details)}/>; }

/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. */
export const screens:Record<MovedScreen,Draw>={
 agent:Agent,agents:Agents,conversation:Conversation,library:Library,'new-chat':NewChat,'settings-section':Settings,skills:Skills,'team-chat':TeamChat,
 conversations:({slug,person,data})=><ConversationsView slug={slug} person={person} data={data as ConversationsScreen}/>,
};
