import type { ReactNode } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import { ConversationsView } from '@/app/c/[slug]/conversations/screen';
import type { ConversationsScreen } from '@/app/c/[slug]/conversations/screen-read';
import type { ConversationScreen } from '@/app/c/[slug]/conversations/[id]/screen-read';
import type { NewChatScreen } from '@/app/c/[slug]/chat/[[...agent]]/screen-read';
import type { TeamChatScreen } from '@/app/c/[slug]/team/[agent]/screen-read';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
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

// A chat with the details of its Agent, a piece of its read that the page draws as it comes.
type Chat<Screen>=Screen&{details:AgentDetailsView|null};
function Conversation({slug,person,data}:Given) { const {ConversationOpened}=conversation.useCode(), {details,...read}=data as Chat<ConversationScreen>; return <ConversationOpened slug={slug} person={person} data={read} details={details}/>; }
function NewChat({slug,data}:Given) { const {NewChatOpened}=newChat.useCode(), {details,...read}=data as Chat<NewChatScreen>; return <NewChatOpened slug={slug} data={read} details={details}/>; }
function TeamChat({slug,data}:Given) { const {TeamChatOpened}=teamChat.useCode(), {details,...read}=data as Chat<TeamChatScreen>; return <TeamChatOpened slug={slug} data={read} details={details}/>; }

/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. */
export const screens:Record<MovedScreen,Draw>={
 agent:Agent,agents:Agents,conversation:Conversation,library:Library,'new-chat':NewChat,'settings-section':Settings,skills:Skills,'team-chat':TeamChat,
 conversations:({slug,person,data})=><ConversationsView slug={slug} person={person} data={data as ConversationsScreen}/>,
};
