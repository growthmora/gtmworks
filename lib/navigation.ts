import { overlayHref } from './settings-overlay.mjs';
// The sidebar's four entries, as the approved reference lists them: Chats, Marketing board, Numbers, Activity log.
// Numbers and Activity log open their own pages (#35, #11); the board entry's count opens the Inbox.
export const shellNav = [['chat','chats','chat'], ['work/board','marketingBoard','board'], ['numbers','numbers','chart'], ['log','activityLog','history']] as const;
// Every company section the page at /c/<slug>/<section> draws, and its title. The old sections the reference has no
// place for are gone (#1335): an address with a newer place is sent on to it there, and the rest are not found.
export const sections: Record<string,string> = {home:'home', approvals:'marketingBoard', 'work/board':'marketingBoard', 'work/new':'newCard', 'work/calendar':'marketingBoard', 'work/list':'marketingBoard', agents:'teamAgents', skills:'skills', settings:'settings'};
// The old sections with a newer place (#1335): an old bookmark is sent on to it, as /usage is to Settings › Usage.
export const movedSections = (slug: string): Record<string,string> => ({history:`/c/${slug}/log`, connections:overlayHref(slug,'apps'), recurring:overlayHref(slug,'routines'),
 // The Members page is Settings › Members (#1351): every Member's Role, removal and change log are there.
 'settings/members':overlayHref(slug,'members')});
export function safeNext(value: string | null) { return value && /^\/c\/[^/]+\//.test(value) && !value.startsWith('//') && !value.includes('\\') ? value : '/'; }
