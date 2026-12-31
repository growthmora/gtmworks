import type { ReactNode } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import { ConversationsView } from '@/app/c/[slug]/conversations/screen';
import type { ConversationsScreen } from '@/app/c/[slug]/conversations/screen-read';
import type { AgentScreen, AgentsScreen } from '@/app/c/[slug]/agents/[[...rest]]/screen-read';
import type { OpenedSection, SettingsFrameData } from '@/app/c/[slug]/settings/screen-read';
import type { SkillsScreen } from '@/app/c/[slug]/[[...section]]/skills-read';
import { agents, library, settings, skills } from './apart';

/** What a screen is drawn from: its read's `data`, and `around`, the read of what stands around it, for a screen that has one. */
type Given={slug:string,person:string,data:unknown,around?:unknown};
type Draw=(given:Given)=>ReactNode;

// A screen whose code comes apart from the app's first load (device/apart.ts).
function Agents({slug,data}:Given) { const {AgentsView}=agents.useCode(); return <AgentsView slug={slug} data={data as AgentsScreen}/>; }
function Agent({slug,person,data}:Given) { const {AgentView}=agents.useCode(); return <AgentView slug={slug} person={person} data={data as AgentScreen}/>; }
function Library({slug,data}:Given) { const {LibraryView}=library.useCode(); return <LibraryView slug={slug} data={data as {company:string}}/>; }
function Settings({slug,person,data,around}:Given) { const {SettingsView}=settings.useCode(); return <SettingsView slug={slug} person={person} frame={around as SettingsFrameData} opened={data as OpenedSection}/>; }
function Skills({slug,person,data}:Given) { const {SkillsView}=skills.useCode(); return <SkillsView slug={slug} person={person} data={data as SkillsScreen}/>; }

/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. */
export const screens:Record<MovedScreen,Draw>={
 agent:Agent,agents:Agents,library:Library,'settings-section':Settings,skills:Skills,
 conversations:({slug,person,data})=><ConversationsView slug={slug} person={person} data={data as ConversationsScreen}/>,
};
