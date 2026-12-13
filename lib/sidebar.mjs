import { counted } from './i18n.mjs';
// The sidebar's order: the main Agent (is_default, named Lead) first, then the others as the database ordered them.
export const orderAgents = agents => [...agents.filter(agent => agent.is_default), ...agents.filter(agent => !agent.is_default)];

// The company's real Agents for the sidebar's grid, the main Agent first.
export async function companyAgents(db, company) {
 const { data } = await db.from('hermes_agents').select('id,connection_id,name,is_default,requested_by,requester_opened_at').eq('company_id', company).order('name');
 return orderAgents(data || []);
}

// An Agent Lead made is marked new for the person who asked for it until they open it (#13); nobody else sees the mark,
// and the main Agent never carries it.
export const isNewFor = (agent, person) => !agent.is_default && !!agent.requested_by && agent.requested_by === person && !agent.requester_opened_at;

// The approvals entry beside Marketing board is named even when nothing waits, so the Inbox stays reachable.
// The count takes its number's form (#1358, #1415).
export const waitingLabel = count => count ? counted('thingsWaitingOnYou', count) : ['nothingWaitingOnYou'];

// The account menu's theme choices; "device" follows the system's light or dark setting.
export const themeChoices = ['light', 'dark', 'device'];

const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Which of the reference's days a time falls on for the reader: today, yesterday or earlier, by their local day.
export function recentDay(value, now = new Date()) {
 const today = startOfDay(now), yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
 const start = startOfDay(new Date(value));
 return start >= today ? 'today' : start >= yesterday ? 'yesterday' : 'earlier';
}

// Recent chats grouped by the reader's local day, as the reference's sidebar shows them: Today, Yesterday, Earlier,
// each by the time of its newest message (`at`, #673), newest first. A pinned one sits in Pinned above them all (#1479;
// design-reference-conversation/7-conversations-list.html), in the same order, and leaves its day while pinned.
export function groupRecents(conversations, now = new Date()) {
 const newest = [...conversations].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
 const pinned = newest.filter(item => item.pinned);
 return [{ day: 'pinned', items: pinned }, ...['today', 'yesterday', 'earlier'].map(day => ({ day, items: newest.filter(item => !item.pinned && recentDay(item.at, now) === day) }))].filter(group => group.items.length);
}

// A Conversation is unread for its person (#1479, B80) while its last activity (`at`, the Engine session's) is newer than
// when they last read it (`readAt`, their row's), or once they marked it unread (no read time). An archived one is never
// unread: the count never holds it.
export const conversationUnread = ({ at, readAt, archived }) => !archived && (!readAt || Date.parse(at) > Date.parse(readAt));

// When a Conversation's row is newest at (#881, #2050): the later of its Engine session's last activity (`session`, an
// ISO time) and the Turn this process heard in it (`heardAt`, ms), else its row's own time (`last`). The Turn is the
// Conversation's live progress, which the holder hears with no page open, so a Step or a reply marks the row unread at
// the sidebar's next read, never after the session list is read again.
export const conversationAt = ({ session, heardAt, last }) => {
 const times = [session ? Date.parse(session) : NaN, typeof heardAt === 'number' ? heardAt : NaN, Date.parse(last)].filter(Number.isFinite);
 return new Date(Math.max(...times)).toISOString();
};

// The Conversations the sidebar lists (#881, #1479): the twenty current ones with the newest activity, and every current
// pinned or unread one besides, so a pin stays on top and the unread count is the dots the list shows. All
// conversations holds the rest, and the archived. `chats` comes newest first.
export const sidebarChats = (chats, newest = 20) => chats.filter(chat => !chat.archived).filter((chat, index) => index < newest || chat.pinned || chat.unread);

// The sections the reference has no place for, reached from the account menu's "More sections" group:
// [path under /c/<slug>/, message key, icon].
// The Library (#2786) sits beside Skills: every file the Agents made in the reader's Conversations and the Company's Tasks.
export const moreSections = [['home','home','home'], ['skills','skills','bulb'], ['library','library','folder'], ['approvals','approvals','review'], ['usage','usage','cpu'], ['agents','agents','team']];
