import { overlayHref, visibleSections } from './settings-overlay.mjs';
// Settings › Recurring tasks' and Company knowledge's own addresses, which their sidebar entries open (#1826, #2062):
// overlayHref(slug, key) without the Company's part, as every shellNav path is.
export const routinesPath = 'settings?section=routines';
export const knowledgePath = 'settings?section=knowledge';
// Whether this Role sees the Settings section a sidebar entry opens, from the overlay's own rule (visibleSections).
const opensSection = (role: string, key: string) => visibleSections(role).some(([name]) => name === key);
// The sidebar's entries, as the approved reference lists them: Chats, Kanban board, Numbers, Activity log. Recurring
// tasks (#1826) sits after the board and Company knowledge (#2062) last, each for every Role that may open its Settings
// section, and opens that section: no second page. Numbers and Activity log open their own pages (#35, #11); the board
// entry's count opens the Inbox.
const shellNavAll = [['chat','chats','chat'], ['work/kanban','kanbanBoard','board'], [routinesPath,'settingsRoutines','repeat'], ['numbers','numbers','chart'], ['log','activityLog','history'], [knowledgePath,'settingsKnowledge','book']] as const;
export const shellNav = (role: string) => shellNavAll.filter(([path]) => path !== routinesPath || opensSection(role, 'routines')).filter(([path]) => path !== knowledgePath || opensSection(role, 'knowledge'));
// Every company section the page at /c/<slug>/<section> draws, and its title. The old sections the reference has no
// place for are gone (#1335): an address with a newer place is sent on to it there, and the rest are not found. The board
// is the Kanban board at work/kanban (#2154), and Waiting on you is its own page at approvals (ADR 0050).
export const sections: Record<string,string> = {home:'home', approvals:'waitingOnYou', 'work/kanban':'kanbanBoard', 'work/new':'newCard', 'work/calendar':'kanbanBoard', 'work/list':'kanbanBoard', agents:'teamAgents', skills:'skills', settings:'settings'};
// The old sections with a newer place (#1335): an old bookmark is sent on to it, as /usage is to Settings › Usage.
export const movedSections = (slug: string): Record<string,string> => ({history:`/c/${slug}/log`, connections:overlayHref(slug,'apps'), recurring:overlayHref(slug,'routines'),
 // The Members page is Settings › Members (#1351): every Member's Role, removal and change log are there.
 'settings/members':overlayHref(slug,'members')});
// A sign-in may return to a Company page, or to the consent screen Supabase Auth sent an Outside assistant's person to
// (#2134): that path and its one authorization id alone, never any other address. Auth makes that id from 32 letters and
// digits, so a path, a query or a slash cannot hide in it.
const consentNext = /^\/oauth\/consent\?authorization_id=[A-Za-z0-9]{1,64}$/;
export function safeNext(value: string | null) { return value && !value.startsWith('//') && !value.includes('\\') && (/^\/c\/[^/]+\//.test(value) || consentNext.test(value)) ? value : '/'; }
