import { overlayHref, visibleSections } from './settings-overlay.mjs';
// Settings › Recurring tasks' own address, which its sidebar entry opens (#1826): overlayHref(slug, 'routines') without
// the Company's part, as every shellNav path is.
export const routinesPath = 'settings?section=routines';
// The sidebar's entries, as the approved reference lists them: Chats, Kanban board, Numbers, Activity log. Recurring
// tasks (#1826) sits after the board for every Role that may open its Settings section, and opens that section: no second
// page. Numbers and Activity log open their own pages (#35, #11); the board entry's count opens the Inbox.
const shellNavAll = [['chat','chats','chat'], ['work/kanban','kanbanBoard','board'], [routinesPath,'settingsRoutines','repeat'], ['numbers','numbers','chart'], ['log','activityLog','history']] as const;
export const shellNav = (role: string) => shellNavAll.filter(([path]) => path !== routinesPath || visibleSections(role).some(([key]) => key === 'routines'));
// Every company section the page at /c/<slug>/<section> draws, and its title. The old sections the reference has no
// place for are gone (#1335): an address with a newer place is sent on to it there, and the rest are not found. The board
// is the Kanban board at work/kanban (#2154), and Waiting on you is its own page at approvals (ADR 0050).
export const sections: Record<string,string> = {home:'home', approvals:'waitingOnYou', 'work/kanban':'kanbanBoard', 'work/new':'newCard', 'work/calendar':'kanbanBoard', 'work/list':'kanbanBoard', agents:'teamAgents', skills:'skills', settings:'settings'};
// The old sections with a newer place (#1335): an old bookmark is sent on to it, as /usage is to Settings › Usage.
export const movedSections = (slug: string): Record<string,string> => ({history:`/c/${slug}/log`, connections:overlayHref(slug,'apps'), recurring:overlayHref(slug,'routines'),
 // The Members page is Settings › Members (#1351): every Member's Role, removal and change log are there.
 'settings/members':overlayHref(slug,'members')});
export function safeNext(value: string | null) { return value && /^\/c\/[^/]+\//.test(value) && !value.startsWith('//') && !value.includes('\\') ? value : '/'; }
