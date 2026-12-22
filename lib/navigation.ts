import { settingsHref, visibleSections } from './settings-sections.mjs';
import { moreSections } from './sidebar.mjs';
import type { ShellIconName } from '@/components/shell-icon';
// Settings › Recurring tasks' and Company knowledge's own addresses, which their sidebar entries open (#1826, #2062):
// settingsHref(slug, key) without the Company's part, as every rail path is.
export const routinesPath = 'settings?section=routines';
export const knowledgePath = 'settings?section=knowledge';
export const membersPath = 'settings?section=members';
// Whether this Role sees the Settings section a rail entry opens, from the overlay's own rule (visibleSections).
const opensSection = (role: string, key: string) => visibleSections(role).some(([name]) => name === key);
// The rail's places (#3701, design-reference-layout: the rail and the phone's tab bar), in its order: [key, path, message
// key, icon]. Today (lab) is where the app opens, with what needs the reader; Chats opens the main Agent's Team chat (the Shell names its address), Work the Work page, which holds the
// Plan board and the Kanban board as its two tabs, and Inbox what waits on the reader. The rail replaces the sidebar's
// entries (FEATURES §1): Kanban board is Work's Kanban tab, the Plan board's entry its Plan tab.
export const railPlaces = [['today','home','navToday','home'], ['studio','studio','navStudio','spark'], ['chats','chat','chats','chat'], ['agents','agents','teamAgents','team'], ['work','work','work','board'], ['inbox','approvals','inbox','inbox'], ['numbers','numbers','numbers','chart']] as const;
// The phone's tab bar (design-reference-layout app/agents.js drew Chats, Work, Inbox, Agents, More): the rail's places a thumb reaches most.
// The Studio (lab) took Agents' tab, and Today, which shows what waits on the person, the Inbox's: both open from More.
export const tabPlaces = ['today','studio','chats','work'] as const;
// The rail's places the tab bar has no room for (Agents, Inbox and Numbers), which a phone's More lists first (design-reference-layout
// app/agents.js: "on a phone it takes Numbers' tab, and Numbers moves into More").
export const tabMorePlaces = railPlaces.filter(([key]) => !(tabPlaces as readonly string[]).includes(key)).map(([,path,label,icon]) => [path,label,icon] as [string,string,ShellIconName]);
// The rail's More menu: the Company's pages and Settings sections the rail has no place for, each for every Role that may
// open it: Activity log, Recurring tasks (#1826) and Company knowledge (#2062), which open their Settings section, then
// what the sidebar's More held (#3418, lib/sidebar.mjs moreSections): Skills, Library and Usage.
const railMoreAll = [[membersPath,'members','team'], ['log','activityLog','history'], [routinesPath,'settingsRoutines','repeat'], [knowledgePath,'settingsKnowledge','book'], ...moreSections as [string,string,ShellIconName][]] as [string,string,ShellIconName][];
export const railMore = (role: string) => railMoreAll.filter(([path]) => path !== routinesPath || opensSection(role, 'routines')).filter(([path]) => path !== knowledgePath || opensSection(role, 'knowledge'));
// Every company section the page at /c/<slug>/<section> draws, and its title. The old sections the reference has no
// place for are gone (#1335): an address with a newer place is sent on to it there, and the rest are not found. The board
// is the Kanban board at work/kanban (#2154), and Inbox is its own page at approvals (ADR 0050, #3706: Waiting on you is its first view).
export const sections: Record<string,string> = {home:'navToday', approvals:'inbox', 'work/kanban':'kanbanBoard', 'work/new':'newCard', skills:'skills', library:'library', settings:'settings'};
// The old sections with a newer place (#1335): an old bookmark is sent on to it, as /usage is to Settings › Usage.
export const movedSections = (slug: string): Record<string,string> => ({history:`/c/${slug}/log`, connections:settingsHref(slug,'apps'), recurring:settingsHref(slug,'routines'),
 // The Members page is Settings › Members (#1351): every Member's Role, removal and change log are there.
 'settings/members':settingsHref(slug,'members')});
// A sign-in may return to a Company page, or to the consent screen Supabase Auth sent an Outside assistant's person to
// (#2134): that path and its one authorization id alone, never any other address. Auth makes that id from 32 letters and
// digits, so a path, a query or a slash cannot hide in it.
const consentNext = /^\/oauth\/consent\?authorization_id=[A-Za-z0-9]{1,64}$/;
export function safeNext(value: string | null) { return value && !value.startsWith('//') && !value.includes('\\') && (/^\/c\/[^/]+\//.test(value) || consentNext.test(value)) ? value : '/'; }
// The page the Company switcher opens in another Company (#789, #3701): the same page while its address names nothing of
// this Company's own; a chat, an Agent's Team chat or a Conversation opens the other Company's Chats, and All
// conversations its own list.
export const switchedSection = (place: { section: string, chat: boolean }) => place.section === 'all-conversations' ? 'conversations' : place.chat || place.section === 'team' ? 'chats' : place.section;
