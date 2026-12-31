// The chats and the boards a person has open as tabs above the page (#5035, #5171; Hermes Desktop: components/pane-shell/tree), as a
// list and what was closed from it, with every change made to them. A tab is its page's own address below the Company's, so Back, a
// reload and a link find it; nothing of a chat's words nor a board's name is held here. Each function gives a new list, or the same
// one when nothing changes.
import { boardSlugOf } from './board-slug.mjs';
import { isUuid } from './uuid.mjs';

/** `agent`: whose face it wears until its chat is read. `from`: the tab on screen when it was opened, where closing it goes back to. */
/** @typedef {{key:string,agent?:string,from?:string}} ChatTab */
/** `at`: the place it was closed from. */
/** @typedef {{tabs:ChatTab[],closed:(ChatTab&{at:number})[]}} ChatTabs */

/** @type {ChatTabs} */
export const noTabs = { tabs: [], closed: [] };
// Past these the oldest tab goes with the closed ones, and the oldest closed one is let go.
export const mostTabs = 50, mostClosed = 20;

const shape = /^(conversations|team|chat)(?:\/([^/?]+))?(\?(?:new=agent|project=[A-Za-z0-9_-]{1,64}))?$/;
// A board's: a Plan board's and a whiteboard's own address, and the Kanban board's with the board it shows.
const boards = [['plan', 'plan/b/'], ['whiteboard', 'work/whiteboards/'], ['kanban', 'work/kanban?board=']];
/** The board a tab is, or null. @param {string} key @returns {{kind:'plan'|'kanban'|'whiteboard',id:string}|null} */
export function tabBoard(key) {
 for (const [kind, address] of boards) if (key.startsWith(address)) { const id = key.slice(address.length); return (kind === 'kanban' ? boardSlugOf(id) === id : isUuid(id)) ? /** @type {any} */({ kind, id }) : null; }
 return null;
}
/** The tab of a board. @param {{kind:'plan'|'kanban'|'whiteboard',id:string}} board */
export const boardTab = ({ kind, id }) => `${/** @type {string[]} */(boards.find(([one]) => one === kind))[1]}${id}`;
/** Whether an address is one a tab has. @param {string} key */
export const isTab = (/** @type {string} */ key) => { if (tabBoard(key)) return true; const [, section, id, more] = key.match(shape) ?? []; return section === 'chat' ? id === undefined || isUuid(id) : !!section && isUuid(id) && !more; };

/**
 * The tab of the page at `path` (`/c/<company>/…`) with its search, or null for a page that is neither a chat nor a board. The main
 * Agent's new chat has two addresses and one tab; New agent, with its gallery, and a project's new chat are chats of their own. What is
 * open on a board (a card, a Task, a filter) is the board's.
 * @param {string} path @param {URLSearchParams} search @param {string|undefined} [lead] @returns {string|null}
 */
export function tabKey(path, search, lead) {
 const [, , , section, named, more, past] = path.replace(/\/$/, '').split('/'), of = named?.toLowerCase();
 if (section === 'plan' || section === 'work') {
  if (past !== undefined) return null;
  const board = more === undefined ? (of === 'kanban' || of === 'new') && !search.has('list') && boardSlugOf(search.get('board')) : more;
  const key = more === undefined ? `work/kanban?board=${board}` : `${section}/${of}/${more.toLowerCase()}`;
  return board && tabBoard(key) ? key : null;
 }
 if (more !== undefined || !section) return null;
 let key = of && !(section === 'chat' && of === lead) ? `${section}/${of}` : section;
 if (section === 'chat') {
  const project = search.get('project'), asked = search.get('new');
  if (project && of) key = `chat/${of}?project=${project}`;
  else if (asked === 'agent' || asked === 'ready' && search.get('back') !== 'chat') key += '?new=agent';
 }
 return isTab(key) ? key : null;
}
/** Whether the page shows a board its address does not name yet: the Kanban board chosen last (app/c/[slug]/[[...section]]/board.tsx) and the
 * one a Plan card is on (plan-frame.tsx), which the page itself says. @param {string} path @param {URLSearchParams} search */
export const boardComes = (path, search) => /^\/c\/[^/]+\/plan\/c\/./.test(path) || /^\/c\/[^/]+\/work\/(?:kanban|new)\/?$/.test(path) && !search.has('list') && !boardSlugOf(search.get('board'));
/** The Conversation a tab is, or null. @param {string} key */
export const tabConversation = key => key.startsWith('conversations/') ? key.slice('conversations/'.length) : null;
/** The Agent a tab's own address names, or null (the main Agent's new chat names none). @param {string} key */
export const tabAgent = key => tabConversation(key) || tabBoard(key) ? null : key.match(shape)?.[2] ?? null;
/** Whether a tab is a chat nobody has written in yet. @param {string} key */
export const isNewChat = key => /^chat\b/.test(key);
/** Where the person is left when no tab is: a board's kind's list, and a new chat for a chat. The Kanban boards' list is the switcher over them. @param {string} key */
export const listOf = key => ({ plan: 'plan', kanban: 'work/kanban?list=1', whiteboard: 'work/whiteboards', chat: 'chat' })[tabBoard(key)?.kind ?? 'chat'];
/** Where "+" goes: the empty new chat already open, else the main Agent's. @param {ChatTabs} state */
export const newChatOf = state => state.tabs.findLast(tab => isNewChat(tab.key) && !tab.key.includes('?'))?.key ?? 'chat';

const at = (/** @type {ChatTabs} */ state, /** @type {string} */ key) => state.tabs.findIndex(tab => tab.key === key);

/** What the browser kept, with anything that is no tab left out. @param {unknown} stored @returns {ChatTabs} */
export function readTabs(stored) {
 const list = (/** @type {unknown} */ value) => Array.isArray(value) ? value.filter(one => typeof one?.key === 'string' && isTab(one.key)) : [];
 const tab = (/** @type {any} */ one) => ({ key: one.key, ...(typeof one.agent === 'string' ? { agent: one.agent } : {}), ...(typeof one.from === 'string' ? { from: one.from } : {}) });
 const kept = /** @type {any} */ (stored), seen = new Set();
 return { tabs: list(kept?.tabs).filter(one => !seen.has(one.key) && seen.add(one.key)).slice(0, mostTabs).map(tab),
  closed: list(kept?.closed).slice(-mostClosed).map(one => ({ ...tab(one), at: Number.isInteger(one.at) && one.at >= 0 ? one.at : 0 })) };
}

// A list grown past the most by `key` closes its oldest other tab.
const fitted = (/** @type {ChatTabs} */ state, /** @type {string} */ key) => state.tabs.length > mostTabs ? closeTabs(state, state.tabs.filter(tab => tab.key !== key).slice(0, 1).map(tab => tab.key)) : state;

/** A chat or a board opened: its tab at the end, or the one it already has. @param {ChatTabs} state @param {ChatTab} tab @returns {ChatTabs} */
export function openTab(state, tab) {
 if (at(state, tab.key) >= 0) return state;
 return fitted({ tabs: [...state.tabs, tab], closed: state.closed.filter(one => one.key !== tab.key) }, tab.key);
}

/** Tabs closed, to be opened again one by one from the first of them. @param {ChatTabs} state @param {string[]} keys @returns {ChatTabs} */
export function closeTabs(state, keys) {
 const gone = state.tabs.flatMap((tab, place) => keys.includes(tab.key) ? [{ ...tab, at: place }] : []);
 return gone.length ? { tabs: state.tabs.filter(tab => !keys.includes(tab.key)), closed: [...state.closed.filter(one => !keys.includes(one.key)), ...gone.reverse()].slice(-mostClosed) } : state;
}

/**
 * Where closing `keys` leaves the person: `here` when it stays or is no tab, else the tab it was opened from, its neighbour, or the list of its kind.
 * @param {ChatTabs} state @param {string[]} keys @param {string|null} here @returns {string|null}
 */
export function afterClosing(state, keys, here) {
 if (!here || !keys.includes(here)) return here;
 const place = at(state, here), stays = (/** @type {ChatTab|undefined} */ tab) => !!tab && !keys.includes(tab.key);
 const from = state.tabs[place]?.from;
 if (from && stays(state.tabs[at(state, from)])) return from;
 return (state.tabs.slice(place + 1).find(stays) ?? state.tabs.slice(0, Math.max(place, 0)).findLast(stays))?.key ?? listOf(here);
}

/** The tab closed last, back where it was, and its key; null when none was closed. `drawn`: whether a tab is one the strip draws now.
 * @param {ChatTabs} state @param {(tab:ChatTab)=>boolean} [drawn] @returns {{state:ChatTabs,key:string}|null} */
export function reopenTab(state, drawn = () => true) {
 const last = state.closed.findLast(drawn);
 if (!last) return null;
 const { at: place, ...tab } = last, closed = state.closed.filter(one => one !== last);
 return { key: tab.key, state: at(state, tab.key) >= 0 ? { ...state, closed } : fitted({ tabs: state.tabs.toSpliced(place, 0, tab), closed }, tab.key) };
}

/** A tab moved to a place, held inside the strip. @param {ChatTabs} state @param {string} key @param {number} to @returns {ChatTabs} */
export function moveTab(state, key, to) {
 const from = at(state, key), place = Math.max(0, Math.min(to, state.tabs.length - 1));
 return from < 0 || from === place ? state : { ...state, tabs: state.tabs.toSpliced(from, 1).toSpliced(place, 0, state.tabs[from]) };
}

/**
 * A new chat's first message sent: its tab is the Conversation's from now on. `stays`: the person left it for another tab and has a new
 * chat of the same Agent open since, so the Conversation's tab goes beside that one.
 * @param {ChatTabs} state @param {string} key @param {ChatTab} into @param {boolean} [stays] @returns {ChatTabs}
 */
export function becomeTab(state, key, into, stays = false) {
 const place = at(state, key);
 if (place < 0 || at(state, into.key) >= 0) return openTab(state, into);
 const from = state.tabs[place].from;
 const tabs = state.tabs.toSpliced(place, stays ? 0 : 1, { ...into, ...(from ? { from } : {}) });
 return fitted({ ...state, tabs: stays ? tabs : tabs.map(tab => tab.from === key ? { ...tab, from: into.key } : tab) }, into.key);
}

/**
 * The tabs of two devices joined (#5795): `mine` is this one's list, `theirs` the install's, and `base` the last list both had.
 * What was opened on either side stays, and what either closed since goes. The order is the one of the side that moved a tab, the
 * install's when both did, and a tab the other side opened goes after the one it stood after there.
 * @param {readonly string[]} base @param {ChatTabs} mine @param {readonly string[]} theirs @returns {ChatTabs}
 */
export function joinTabs(base, mine, theirs) {
 const ours = mine.tabs.map(tab => tab.key);
 if (sameTabs(theirs, base) || sameTabs(theirs, ours)) return mine;
 const stays = (/** @type {string} */ key) => !base.includes(key) || ours.includes(key) && theirs.includes(key);
 const order = (/** @type {readonly string[]} */ list) => list.filter(key => base.includes(key) && stays(key));
 const [first, second] = !sameTabs(order(ours), order(base)) && sameTabs(order(theirs), order(base)) ? [ours, theirs] : [theirs, ours];
 const joined = first.filter(stays);
 second.forEach((key, place) => {
  if (joined.includes(key) || !stays(key)) return;
  const before = second.slice(0, place).findLast(one => joined.includes(one));
  joined.splice(before === undefined ? joined.length : joined.indexOf(before) + 1, 0, key);
 });
 const state = { tabs: joined.map(key => mine.tabs[at(mine, key)] ?? { key }), closed: mine.closed.filter(tab => !joined.includes(tab.key)) };
 return joined.length > mostTabs ? closeTabs(state, joined.slice(0, joined.length - mostTabs)) : state;
}
/** Whether two lists hold the same tabs in the same order. @param {readonly string[]} one @param {readonly string[]} other */
export const sameTabs = (one, other) => one.length === other.length && one.every((key, place) => key === other[place]);

/** Chats and boards that are no longer the person's to open leave the tabs and the closed ones. @param {ChatTabs} state @param {string[]} keys @returns {ChatTabs} */
export function loseTabs(state, keys) {
 const stays = (/** @type {ChatTab} */ tab) => !keys.includes(tab.key);
 return [...state.tabs, ...state.closed].every(stays) ? state : { tabs: state.tabs.filter(stays), closed: state.closed.filter(stays) };
}
