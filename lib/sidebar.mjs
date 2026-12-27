import { counted, locale as interfaceLocale } from './i18n.mjs';
import { compareNames } from './arabic-search.mjs';
// The sidebar's order: the main Agent (is_default, named Lead) first, then the others by name.
export const orderAgents = agents => [...agents].sort((one, other) => Number(!!other.is_default) - Number(!!one.is_default) || compareNames(one.name, other.name));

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

const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Which of the reference's days a time falls on for the reader: today, yesterday or earlier, by their local day.
export function recentDay(value, now = new Date()) {
 const today = startOfDay(now), yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
 const start = startOfDay(new Date(value));
 return start >= today ? 'today' : start >= yesterday ? 'yesterday' : 'earlier';
}

// The first day of a locale's week as a local weekday (0 Sunday … 6 Saturday), Monday when its locale has none.
const weekStartsOn = locale => {
 try {
  const info = /** @type {any} */ (new Intl.Locale(locale));
  const first = info.getWeekInfo?.()?.firstDay ?? info.weekInfo?.firstDay;
  return first ? first % 7 : 1;
 } catch { return 1; }
};

// Which finer day group a time falls in for the reader, by their local day: Today, Yesterday, This week, This month or
// Older. The week starts on their locale's first day (#3907).
export function dayGroup(value, now = new Date(), locale = interfaceLocale) {
 const today = startOfDay(now), yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
 const week = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() - weekStartsOn(locale) + 7) % 7)));
 const month = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
 const start = startOfDay(new Date(value));
 return start >= today ? 'today' : start >= yesterday ? 'yesterday' : start >= week ? 'thisWeek' : start >= month ? 'thisMonth' : 'older';
}

// The three times a person can snooze a Conversation to (#3909): Later today (in 3 hours), Tomorrow at 9:00 and Next
// week's first day at 9:00, by the locale's first day of the week (Monday when it has none). Each is an ISO time.
export function snoozePresets(now = new Date(), locale = interfaceLocale) {
 const start = weekStartsOn(locale);
 const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
 const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7 - ((now.getDay() - start + 7) % 7), 9, 0, 0, 0);
 return [
  { key: 'laterToday', at: new Date(now.getTime() + 3 * 3600000).toISOString() },
  { key: 'tomorrow', at: tomorrow.toISOString() },
  { key: 'nextWeek', at: nextWeek.toISOString() },
 ];
}

// A Conversation's snooze as a list read draws it (#3909): hidden while `snoozedUntil` is ahead and no Turn has ended
// in it since the snooze was set (`at` newer than `snoozedAt`); once the time passes or a Turn ends, it returns at that
// time (so it sits at the top) and unread until its person reads it (`readAt` before the return). `now` is the read's
// clock: there is no worker loop.
export function settleSnooze({ at, readAt, snoozedAt, snoozedUntil, archived }, now = new Date()) {
 const until = typeof snoozedUntil === 'string' ? Date.parse(snoozedUntil) : NaN;
 if (!Number.isFinite(until)) return { at, unread: conversationUnread({ at, readAt, archived }), snoozed: false };
 const activity = Date.parse(at) || 0;
 const setAt = typeof snoozedAt === 'string' ? Date.parse(snoozedAt) : NaN;
 const early = Number.isFinite(setAt) && activity > setAt;
 if (until > now.getTime() && !early) return { at, unread: false, snoozed: true, snoozedUntil };
 const returned = early ? activity : Math.max(activity, until);
 const time = new Date(returned).toISOString();
 return { at: time, unread: conversationUnread({ at: time, readAt, archived }), snoozed: false };
}

// Recent chats grouped by the reader's local day, as the reference's sidebar shows them: Today, Yesterday, This week,
// This month and Older, each by the time of its newest message (`at`, #673), newest first. A pinned one sits in Pinned
// above them all (#1479; design-reference-conversation/7-conversations-list.html), in the same order, and leaves its
// day while pinned.
export function groupRecents(conversations, now = new Date()) {
 const newest = [...conversations].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
 const pinned = newest.filter(item => item.pinned);
 return [{ day: 'pinned', items: pinned }, ...['today', 'yesterday', 'thisWeek', 'thisMonth', 'older'].map(day => ({ day, items: newest.filter(item => !item.pinned && dayGroup(item.at, now) === day) }))].filter(group => group.items.length);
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
// pinned, unread or working/waiting one besides, so a pin stays on top, the unread count is the dots the list shows and
// what an Agent works on or waits on stays in the Inbox (#3905), a question it ended on included (`asks`, #4434). All conversations holds the rest, and the archived.
// `chats` comes newest first. `fits`: what the person's view is filtered to, whose twenty newest are listed too, so a
// filter shows what there is of it and not only what the twenty newest of all hold.
export const sidebarChats = (chats, newest = 20, fits = null) => { let fitting = 0; return chats.filter(chat => !chat.archived).filter((chat, index) => index < newest || (fits?.(chat) && ++fitting <= newest) || chat.pinned || chat.unread || chat.snoozedUntil || chat.asks || chat.status === 'waiting' || chat.status === 'running'); };

// The sections the reference has no place for, reached from the rail's More menu (#3418, #3701: Waiting on you and Agents
// are the rail's Inbox and Agents places now): [path under /c/<slug>/, message key, icon].
// The Library (#2786) sits beside Skills: every file the Agents made in the reader's Conversations and the Company's Tasks.
// Usage is Settings' section and opens at Settings' own address, on the last 30 days as it always has (#3483): its old
// address /usage only redirects there, and a link to it leaves that redirect under the Settings it opens, which sends the
// router back to Settings over and over and can undo the move Close makes, leaving the page out of reach.
export const moreSections = [['home','home','home'], ['skills','skills','bulb'], ['library','library','folder'], ['settings?section=usage&period=30','usage','cpu']];

// The sidebar's view, the person's own arrangement of it (#3426), kept for them on the server per Company
// (public.sidebar_views, app/api/sidebar/view), so the laptop and the phone show the same: how their Conversations are
// sorted, grouped, rowed and filtered, how their projects are sorted and filtered, and which sections show, in which
// order, and which are folded. As Hermes Desktop's own sidebar view (its filter menu and layout store), over gtmworks's
// lists; an Agent here is Desktop's profile.
// The default order is the sidebar's own before a person arranges it: the Add-ons' entries close under the entries, then
// the Agents, Projects and Conversations, and More in the foot.
export const sidebarSections = ['addons', 'agents', 'projects', 'conversations', 'more'];
// The sections that fold under their head; Add-ons has no head and More opens and closes on its own. The Agents fold to one
// line of faces (#4436); a phone starts with the faces, so for it the view keeps that the person opened the names.
const agentNamesOnPhone = 'open:agents';
const foldingSections = ['agents', agentNamesOnPhone, 'projects', 'conversations'];
const conversationSorts = ['activity', 'created', 'name'];
const conversationGroups = ['day', 'status', 'label', 'agent', 'person', 'project', 'none'];
const conversationRows = ['one', 'two'];
// What the list opens on (#4434): who waits on the person first, each row saying who it is and how it stands.
export const defaultGroup = 'status', defaultRows = 'two';
const projectSorts = ['activity', 'name', 'manual'];
// At most this many Agents in a filter and projects in a hand-made order: a stored view stays small.
const listMost = 200;
// At most this many saved Conversations views (#3911).
export const savedViewMost = 20;
// The most bytes public.sidebar_views keeps of a view, as jsonb writes it (its check): 200 Agents in each filter and 200
// projects in order fit many times over; lists of long names past it lose their last items, so a kept view always fits.
const viewMost = 65536;
const storedSize = view => { const text = JSON.stringify(view); return new TextEncoder().encode(text).length + (text.match(/[,:]/g)?.length ?? 0); };
const fitted = view => {
 for (let size = storedSize(view); size > viewMost; size = storedSize(view)) {
  const lists = [view.projects.order, view.projects.agents, view.conversations.agents, view.conversations.people, view.conversations.labels, view.conversations.folded,
   ...view.saved.flatMap(one => [one.conversations.agents, one.conversations.people, one.conversations.labels])];
  const longest = lists.reduce((most, list) => list.length > most.length ? list : most);
  longest.splice(-Math.max(1, Math.ceil(longest.length / 10)));
 }
 return view;
};
const choice = (value, choices, fallback) => choices.includes(value) ? value : fallback;
const strings = (value, keep = () => true) => Array.isArray(value) ? [...new Set(value.filter(item => typeof item === 'string' && item.length > 0 && item.length <= 200 && keep(item)))].slice(0, listMost) : [];
const cleanName = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
// The Conversations' own choices, as a stored view or a saved view keeps them: Sort, Group (both levels, #3910), Rows
// and the filters (#3426, #3911).
const conversationChoices = (value, admin) => {
 const conversations = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
 const storedGroup = choice(conversations.group, conversationGroups, defaultGroup);
 const group = admin || storedGroup !== 'person' ? storedGroup : defaultGroup;
 const storedThen = choice(conversations.then, conversationGroups, 'none');
 const then = (storedThen === 'person' && !admin) || storedThen === group ? 'none' : storedThen;
 return { sort: choice(conversations.sort, conversationSorts, 'activity'), group, then,
  rows: choice(conversations.rows, conversationRows, defaultRows), unread: conversations.unread === true, agents: strings(conversations.agents),
  everyone: admin && conversations.everyone === true, people: admin ? strings(conversations.people) : [], labels: strings(conversations.labels) };
};
// The saved Conversations views a stored view holds (#3911), each with its id, name and choices; a saved view is kept whole
// and at most 20, and an Administrator's People choice is dropped for anyone else.
const savedViews = (value, admin) => {
 if (!Array.isArray(value)) return [];
 const kept = [], ids = new Set();
 for (const raw of value) {
  if (kept.length >= savedViewMost) break;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
  const id = typeof raw.id === 'string' ? raw.id : '', name = cleanName(raw.name);
  if (id.length < 1 || id.length > 100 || name.length < 1 || name.length > 60 || ids.has(id)) continue;
  if (!raw.conversations || typeof raw.conversations !== 'object' || Array.isArray(raw.conversations)) continue;
  ids.add(id); kept.push({ id, name, conversations: conversationChoices(raw.conversations, admin) });
 }
 return kept;
};

// Whether the side panel lists the Agents by name, or as one line of faces, and the press that turns one into the other
// (#4436): each of a computer and a phone keeps the person's own choice.
export const agentsByName = (view, phone) => phone ? view.sections.folded.includes(agentNamesOnPhone) : !view.sections.folded.includes('agents');
export const toggleAgentNames = (view, phone) => {
 const mark = phone ? agentNamesOnPhone : 'agents', { folded } = view.sections;
 return { ...view, sections: { ...view.sections, folded: folded.includes(mark) ? folded.filter(key => key !== mark) : [...folded, mark] } };
};
// Of a long list of Agents, the ones that show before the rest is asked for (#4436): each that waits, works or has
// something new (`busy`), whatever their number, then the first of the others up to six. Up to eight, all of them, and all
// where one alone would be left: "1 more" takes that Agent's own room (#5174).
const allAgentsFit = 8, fewAgents = 6;
export function firstAgents(agents, busy) {
 if (agents.length <= allAgentsFit) return [...agents];
 const kept = new Set(agents.filter(busy));
 for (const agent of agents) if (kept.size < fewAgents) kept.add(agent);
 return agents.length - kept.size > 1 ? agents.filter(agent => kept.has(agent)) : [...agents];
}
// The Agents a person works with now, which that list always shows (#5248): the three of `agents` whose chats among `chats`,
// the person's own, have the newest activity. An Agent they have used is no longer new, so without this a few they never
// opened would hide it.
const agentsInUse = 3;
export function lastUsedAgents(agents, chats) {
 const newest = [...chats].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).flatMap(chat => agents.includes(chat.agent) ? [chat.agent] : []);
 return new Set([...new Set(newest)].slice(0, agentsInUse));
}

// Any stored or sent value as a whole view: a choice it does not name, or names wrongly, is the default's. Every section
// is in the order once, a missing one where the default has it. `admin` is whether the reader is an Administrator of the
// Company: only they may filter Conversations by People or group by Person, so anyone else's stored choice is dropped
// here (#3904). Then by is a second group none of the groups is the first's (#3910); a non-Administrator's Then by
// Person is dropped too. Folded holds the groups folded in the list, and those opened that start folded (groupFolded).
export function sidebarView(value, { admin = false } = {}) {
 const given = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
 const part = name => given[name] && typeof given[name] === 'object' && !Array.isArray(given[name]) ? given[name] : {};
 const projects = part('projects'), sections = part('sections');
 const order = strings(sections.order, key => sidebarSections.includes(key));
 // A missing section goes after the one the default puts before it.
 for (const [index, key] of sidebarSections.entries()) if (!order.includes(key)) order.splice(index ? order.indexOf(sidebarSections[index - 1]) + 1 : 0, 0, key);
 return fitted({
  conversations: { ...conversationChoices(part('conversations'), admin), folded: strings(part('conversations').folded) },
  projects: { sort: choice(projects.sort, projectSorts, 'activity'), agents: strings(projects.agents), order: strings(projects.order) },
  sections: { order, hidden: shownSomewhere(strings(sections.hidden, key => sidebarSections.includes(key))), folded: strings(sections.folded, key => foldingSections.includes(key)) },
  saved: savedViews(given.saved, admin),
 });
}
// Customize opens from More and from the Conversations' view menu: one of them always shows, so the person can always
// bring a hidden section back. With both hidden, More comes back.
const shownSomewhere = hidden => hidden.includes('more') && hidden.includes('conversations') ? hidden.filter(key => key !== 'more') : hidden;
// The view nothing was chosen in, shared and so never changed.
const frozen = view => { for (const part of Object.values(view)) { for (const list of Object.values(part)) if (Array.isArray(list)) Object.freeze(list); Object.freeze(part); } return Object.freeze(view); };
export const defaultSidebarView = frozen(sidebarView(null));

// Whether the person's filter of their Conversations, or of their projects, can hide one.
export const conversationsFiltered = view => view.conversations.unread || view.conversations.agents.length > 0 || view.conversations.everyone || view.conversations.people.length > 0 || view.conversations.labels.length > 0;
export const projectsFiltered = view => view.projects.agents.length > 0;

// The current Conversations arrangement a saved view keeps (#3911): its Sort, Group (both levels, #3910), Rows and
// filters, without the folded groups, which belong to the live list.
const savedChoices = conversations => {
 const choices = { ...conversations };
 delete choices.folded;
 return { ...choices, agents: [...choices.agents], people: [...choices.people], labels: [...choices.labels] };
};
// Save the Conversations arrangement the person sees under a name, at most 20 (#3911). `seen` is the one drawn as they
// pressed: a save made again over a view another of their devices kept since still keeps what they saw.
export function addSavedView(view, name, id, seen = view.conversations) {
 const clean = cleanName(name);
 if (!clean || clean.length > 60 || typeof id !== 'string' || id.length < 1 || id.length > 100) return view;
 if (view.saved.length >= savedViewMost || view.saved.some(one => one.id === id)) return view;
 return { ...view, saved: [...view.saved, { id, name: clean, conversations: savedChoices(seen) }] };
}
// Rename a saved view, keeping its choices and place (#3911).
export function renameSavedView(view, id, name) {
 const clean = cleanName(name);
 if (!clean || clean.length > 60) return view;
 return { ...view, saved: view.saved.map(one => one.id === id ? { ...one, name: clean } : one) };
}
// Update a saved view with the Conversations arrangement the person sees, as addSavedView keeps it (#3911).
export function updateSavedView(view, id, seen = view.conversations) {
 const choices = savedChoices(seen);
 return { ...view, saved: view.saved.map(one => one.id === id ? { ...one, conversations: { ...choices, agents: [...choices.agents], people: [...choices.people], labels: [...choices.labels] } } : one) };
}
// Delete a saved view (#3911).
export function removeSavedView(view, id) {
 return { ...view, saved: view.saved.filter(one => one.id !== id) };
}
// Apply a saved view's choices to the current Conversations view (#3911). A People or Label choice whose id is no longer
// in the reader's lists is left out, so a stored view naming a label or person that is gone applies the rest.
export function applySavedView(view, id, { people = null, labels = null } = {}) {
 const found = view.saved.find(one => one.id === id);
 if (!found) return view;
 const choices = { ...found.conversations, agents: [...found.conversations.agents], people: [...found.conversations.people], labels: [...found.conversations.labels] };
 if (Array.isArray(people)) choices.people = choices.people.filter(one => people.includes(one));
 if (Array.isArray(labels)) choices.labels = choices.labels.filter(one => labels.includes(one));
 return { ...view, conversations: { ...view.conversations, ...choices } };
}

// A list with one of its items moved to a place (dropped there), or one place up (-1) or down (1) by the keyboard.
export function moveTo(list, key, to) {
 if (!list.includes(key)) return list;
 const rest = list.filter(item => item !== key);
 rest.splice(Math.max(0, Math.min(to, rest.length)), 0, key);
 return rest;
}
export const moveBy = (list, key, by) => moveTo(list, key, list.indexOf(key) + by);

const byName = (a, b) => compareNames(a.title ?? a.name, b.title ?? b.name) || String(a.id).localeCompare(String(b.id));
const newestFirst = key => (a, b) => (Date.parse(b[key]) || 0) - (Date.parse(a[key]) || 0) || String(a.id).localeCompare(String(b.id));
const conversationOrder = { activity: newestFirst('at'), created: newestFirst('created'), name: byName };

// Whether a Conversation waits on its own person (#4434): its Agent stopped mid-turn to ask, or ended with a question and has
// no Turn open.
const waitsNow = chat => chat.status === 'waiting' || !!chat.asks && chat.status !== 'running';
const isTheirs = (chat, person) => !!person && !!chat.owner && chat.owner !== person;
// How a Conversation stands for the reader (#4434): it waits on them, its Agent works on it, or it finished since they last
// read it, or its last Turn failed since and left their message with no reply (#5385). Another person's asks nothing of the reader and has nothing new for them, and a snoozed one waits for its time,
// so neither has a standing here.
export function standingOf(chat, person) {
 if (isTheirs(chat, person) || chat.snoozedUntil) return '';
 return waitsNow(chat) ? 'waiting' : chat.status === 'running' ? 'working' : !chat.unread ? '' : chat.unanswered ? 'unanswered' : 'finished';
}
// Whether a Conversation goes on only once its reader does something: it asked them, or has no reply until they send again.
// The two stand together, under Waiting on you.
export const waitsOnReader = (chat, person) => ['waiting', 'unanswered'].includes(standingOf(chat, person));
// Whether another person's Conversation waits on that person, which its row says to an Administrator who lists it.
export const waitsOnOwner = (chat, person) => isTheirs(chat, person) && waitsNow(chat);
// How many Conversations wait on the reader, and how many finished since they last read them: the phone's menu button
// says so with the list closed.
export function standingCounts(chats, person) {
 const count = { waiting: 0, finished: 0 };
 for (const chat of chats) if (waitsOnReader(chat, person)) count.waiting++; else if (standingOf(chat, person) === 'finished') count.finished++;
 return count;
}

const recentFor = 7 * 86400000;
const statusGroups = ['waiting', 'finished', 'working', 'recent', 'older'];
// Recent and Older by status are quiet, so they start short: five rows, then ten more a press.
export const quietFirst = 5, quietMore = 10;
export const isQuiet = (view, key, under = null) => {
 const quiet = one => one === 'recent' || one === 'older';
 return view.conversations.group === 'status' && quiet(under ?? key) || view.conversations.then === 'status' && under !== null && quiet(key);
};

// A group's place in the view's `folded`: a group's own key under the grouping it is of, an inner group's as outer>inner
// (#3910), Snoozed's the same in every grouping. Older by status, whichever level it is on, and Snoozed start folded, so for
// them the list keeps that the person opened them.
function foldOf(view, key, under) {
 const { group, then } = view.conversations;
 const place = under !== null ? `${under}>${key}` : key === 'snoozed' ? key : `${group}:${key}`;
 const starts = place === 'snoozed' || key === 'older' && (under !== null ? then : group) === 'status';
 return { starts, mark: starts ? `open:${place}` : place };
}
export function groupFolded(view, key, under = null) {
 const { starts, mark } = foldOf(view, key, under);
 return view.conversations.folded.includes(mark) !== starts;
}
export function toggleGroup(view, key, under = null) {
 const { mark } = foldOf(view, key, under), { folded } = view.conversations;
 return { ...view, conversations: { ...view.conversations, folded: folded.includes(mark) ? folded.filter(one => one !== mark) : [...folded, mark] } };
}

// How long since a Conversation last moved, as a row says it: [message key, number].
export function sinceMoved(at, now = new Date()) {
 const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60000);
 return !(minutes >= 1) ? ['sbRowNow'] : minutes < 60 ? ['sbRowMinutes', minutes] : minutes < 1440 ? ['sbRowHours', Math.floor(minutes / 60)] : ['sbRowDays', Math.floor(minutes / 1440)];
}
// Which way a row says a time still to come: its hour today, tomorrow, the weekday within a week, else the date.
export function dayAhead(value, now = new Date()) {
 const days = Math.round((startOfDay(new Date(value)) - startOfDay(now)) / 86400000);
 return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : days < 7 ? 'week' : 'later';
}

// The person's Conversations as their view shows them: those their filter keeps, Pinned above every group in the same
// order, then the groups their Group names (the day by the reader's local day, the status by standingOf (#4434): what
// waits on the reader first, above Pinned, so a pin never hides a question, then what finished, what is worked on, what
// moved in the last 7 days and the rest,
// the Agent in the sidebar's order of Agents, the person with the reader first, the project in the projects' order with
// those in none last, or one group of all), each sorted as their Sort names. `hidden` is how many the filter left out,
// which the section's head says.
// `agents`: [{id, name}] in the sidebar's order; `people`: [{id, name}] in the company's order, with the reader put
// first; `projects`: [{key, name}] in theirs; `projectOf(id)`: the project a Conversation is in, or null; `person`: the
// reader, whose Conversations People's Me keeps when `everyone` and `people` are not set (#3904); `labels`:
// [{id, name, color}] in the person's own order, for Group by label (#3908). A Conversation under two labels is in both
// label groups; unlabelled ones are under No label. A Conversation with `snoozedUntil` leaves the groups for `snoozed`,
// the fold at the end (#3909); it is still subject to the filter, so `hidden` counts a filtered-out snoozed one. With
// Then by (#3910), each outer group besides Pinned holds its inner groups in `groups` and no direct `items`; Pinned
// stays one group on top. A Conversation under two labels appears under both even when labels are the inner group.
export function arrangeConversations(chats, view, { now = new Date(), agents = [], people = [], projects = [], projectOf = () => null, person, labels = [] } = {}) {
 const { sort, group, then = 'none', unread, agents: only, everyone, people: chosen, labels: chosenLabels } = view.conversations;
 const ownerOf = chat => chat.owner ?? person;
 const labelsOf = chat => chat.labels ?? [];
 const inPeople = chat => chosen.length ? chosen.includes(ownerOf(chat)) : everyone || !person || ownerOf(chat) === person;
 const inLabels = chat => !chosenLabels.length || labelsOf(chat).some(label => chosenLabels.includes(label.id));
 const kept = chats.filter(chat => (!unread || chat.unread) && (!only.length || only.includes(chat.agent)) && inPeople(chat) && inLabels(chat));
 const sorted = [...kept].sort(conversationOrder[sort]);
 const snoozed = sorted.filter(chat => !!chat.snoozedUntil);
 const inPinned = chat => chat.pinned && !(group === 'status' && waitsOnReader(chat, person));
 const rest = sorted.filter(chat => !inPinned(chat) && !chat.snoozedUntil);
 const split = (items, by) => {
  if (by === 'day') return ['today', 'yesterday', 'thisWeek', 'thisMonth', 'older'].map(day => ({ key: day, items: items.filter(chat => dayGroup(chat.at, now) === day) }));
  if (by === 'status') {
   const of = chat => waitsOnReader(chat, person) ? 'waiting' : standingOf(chat, person) || (now.getTime() - Date.parse(chat.at) < recentFor ? 'recent' : 'older');
   return statusGroups.map(key => ({ key, items: items.filter(chat => of(chat) === key) }));
  }
  if (by === 'agent') {
   const known = agents.map(agent => agent.id);
   const ids = [...known, ...new Set(items.map(chat => chat.agent).filter(agent => !known.includes(agent)))];
   return ids.map(id => ({ key: `agent:${id}`, name: agents.find(agent => agent.id === id)?.name ?? '', items: items.filter(chat => chat.agent === id) }));
  }
  if (by === 'person') {
   const ordered = [...people.filter(one => one.id === person), ...people.filter(one => one.id !== person)];
   const ids = [...new Set([person, ...ordered.map(one => one.id), ...items.map(ownerOf)])].filter(id => typeof id === 'string');
   return ids.map(id => ({ key: `person:${id}`, name: people.find(one => one.id === id)?.name ?? chats.find(chat => ownerOf(chat) === id)?.ownerName ?? '', items: items.filter(chat => ownerOf(chat) === id) }));
  }
  if (by === 'label') {
   const known = labels.map(label => label.id);
   const has = (chat, id) => labelsOf(chat).some(label => label.id === id);
   return [...labels.map(label => ({ key: `label:${label.id}`, name: label.name, color: label.color, items: items.filter(chat => has(chat, label.id)) })),
    { key: 'label:', items: items.filter(chat => !labelsOf(chat).some(label => known.includes(label.id))) }];
  }
  if (by === 'project') {
   const of = new Map(items.map(chat => [chat.id, projectOf(chat.id)?.key ?? '']));
   return [...projects.map(project => ({ key: `project:${project.key}`, name: project.name, items: items.filter(chat => of.get(chat.id) === project.key) })),
    { key: 'project:', items: items.filter(chat => !projects.some(project => project.key === of.get(chat.id))) }];
  }
  return [{ key: 'all', items }];
 };
 const own = split(rest, group), first = group === 'status' ? 1 : 0;
 const outer = [...own.slice(0, first), { key: 'pinned', items: sorted.filter(chat => inPinned(chat) && !chat.snoozedUntil) }, ...own.slice(first)].filter(one => one.key === 'pinned' || one.items.length);
 const second = then !== group && then !== 'none' && conversationGroups.includes(then);
 const groups = outer.map(one => one.key === 'pinned' || !second ? one
  : { ...one, items: [], groups: split(one.items, then).filter(inner => inner.items.length) });
 return { groups: groups.filter(one => one.items.length || one.groups?.length), snoozed, hidden: chats.length - kept.length };
}

// The rows' places on the screen (#4434): each group, or inner group, with the ids of its rows. While the reader is on the
// list its rows keep these, so none moves under a press; what each row says is drawn as it is now.
const placeOf = ({ items, groups, ...group }) => ({ ...group, ids: items.map(chat => chat.id), ...(groups ? { groups: groups.map(placeOf) } : {}) });
export const placesOf = groups => groups.map(placeOf);
const idsIn = places => places.flatMap(place => [...place.ids, ...(place.groups ? idsIn(place.groups) : [])]);
export const isPlaced = (places, id) => idsIn(places).includes(id);
/** The held places with the Conversations of now: one that left the list leaves its place, and an empty group goes. */
export function drawPlaces(places, groups) {
 const chats = new Map(groups.flatMap(group => [...group.items, ...(group.groups ?? []).flatMap(inner => inner.items)]).map(chat => [chat.id, chat]));
 const draw = ({ ids, groups: inner, ...place }) => ({ ...place, items: ids.flatMap(id => chats.get(id) ?? []), ...(inner ? { groups: inner.map(draw).filter(one => one.items.length) } : {}) });
 return places.map(draw).filter(one => one.items.length || one.groups?.length);
}
/** The held places with only `ids` put where they stand now: what the person did themselves shows at once. */
export function movePlaces(places, groups, ids) {
 const moved = new Set(ids);
 const next = placesOf(groups);
 const lift = list => list.map(place => ({ ...place, ids: place.ids.filter(id => !moved.has(id)), ...(place.groups ? { groups: lift(place.groups) } : {}) }));
 const put = (held, now) => {
  const out = [...held];
  now.forEach((home, rank) => {
   if (!idsIn([home]).some(id => moved.has(id))) return;
   let at = out.findIndex(place => place.key === home.key);
   if (at < 0) {
    // After the nearest group before it that is still shown.
    const before = now.slice(0, rank).reverse().find(one => out.some(place => place.key === one.key));
    at = before ? out.findIndex(place => place.key === before.key) + 1 : 0;
    out.splice(at, 0, { ...home, ids: [], ...(home.groups ? { groups: [] } : {}) });
   }
   const kept = [...out[at].ids];
   home.ids.forEach((id, index) => {
    if (!moved.has(id)) return;
    const before = home.ids.slice(0, index).reverse().find(one => kept.includes(one));
    kept.splice(before === undefined ? 0 : kept.indexOf(before) + 1, 0, id);
   });
   out[at] = { ...out[at], ids: kept, ...(home.groups ? { groups: put(out[at].groups ?? [], home.groups) } : {}) };
  });
  return out;
 };
 return put(lift(places), next);
}

// The person's projects as their view shows them: those of the Agents their filter keeps, by the newest of their listed
// Conversations (`activity`: project key to its newest time; one with none listed last), by name, or in the order the
// person dragged them to, one never placed after the placed ones. `hidden` is how many the filter left out.
// `projects`: [{key, agent, name}] in the Engine's order.
export function arrangeProjects(projects, view, activity = {}) {
 const { sort, agents, order } = view.projects;
 const kept = projects.filter(project => !agents.length || agents.includes(project.agent));
 const engine = project => projects.indexOf(project);
 const placed = project => { const at = order.indexOf(project.key); return at < 0 ? Infinity : at; };
 const time = project => Date.parse(activity[project.key]) || -Infinity;
 const compare = sort === 'name' ? byName
  : sort === 'manual' ? (a, b) => placed(a) - placed(b) || engine(a) - engine(b)
  : (a, b) => (time(b) - time(a)) || engine(a) - engine(b);
 return { shown: [...kept].sort((a, b) => { const by = compare(a, b); return Number.isNaN(by) ? engine(a) - engine(b) : by; }), hidden: projects.length - kept.length };
}
