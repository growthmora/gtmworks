// The chats a person has open as tabs above the chat (#5035; Hermes Desktop: components/pane-shell/tree), as a list and what
// was closed from it, with every change made to them. A tab is its page's own address below the Company's, so Back, a reload
// and a link find it; nothing of a chat's words is held here. Each function gives a new list, or the same one when nothing changes.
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
const isTab = (/** @type {string} */ key) => { const [, section, id, more] = key.match(shape) ?? []; return section === 'chat' ? id === undefined || isUuid(id) : !!section && isUuid(id) && !more; };

/**
 * The tab of the page at `path` (`/c/<company>/…`) with its search, or null for a page that is no chat. The main Agent's new
 * chat has two addresses and one tab; New agent, with its gallery, and a project's new chat are chats of their own.
 * @param {string} path @param {URLSearchParams} search @param {string|undefined} [lead] @returns {string|null}
 */
export function tabKey(path, search, lead) {
 const [, , , section, named, more] = path.replace(/\/$/, '').split('/'), of = named?.toLowerCase();
 if (more !== undefined || !section) return null;
 let key = of && !(section === 'chat' && of === lead) ? `${section}/${of}` : section;
 if (section === 'chat') {
  const project = search.get('project'), asked = search.get('new');
  if (project && of) key = `chat/${of}?project=${project}`;
  else if (asked === 'agent' || asked === 'ready' && search.get('back') !== 'chat') key += '?new=agent';
 }
 return isTab(key) ? key : null;
}
/** The Conversation a tab is, or null. @param {string} key */
export const tabConversation = key => key.startsWith('conversations/') ? key.slice('conversations/'.length) : null;
/** The Agent a tab's own address names, or null (the main Agent's new chat names none). @param {string} key */
export const tabAgent = key => tabConversation(key) ? null : key.match(shape)?.[2] ?? null;
/** Whether a tab is a chat nobody has written in yet. @param {string} key */
export const isNewChat = key => /^chat\b/.test(key);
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

/** A chat opened: its tab at the end, or the one it already has. @param {ChatTabs} state @param {ChatTab} tab @returns {ChatTabs} */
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
 * Where closing `keys` leaves the person: `here` when it stays or is no tab, else the tab it was opened from, its neighbour, or a new chat.
 * @param {ChatTabs} state @param {string[]} keys @param {string|null} here @returns {string|null}
 */
export function afterClosing(state, keys, here) {
 if (!here || !keys.includes(here)) return here;
 const place = at(state, here), stays = (/** @type {ChatTab|undefined} */ tab) => !!tab && !keys.includes(tab.key);
 const from = state.tabs[place]?.from;
 if (from && stays(state.tabs[at(state, from)])) return from;
 return (state.tabs.slice(place + 1).find(stays) ?? state.tabs.slice(0, Math.max(place, 0)).findLast(stays))?.key ?? 'chat';
}

/** The tab closed last, back where it was, and its key; null when none was closed. @param {ChatTabs} state @returns {{state:ChatTabs,key:string}|null} */
export function reopenTab(state) {
 const last = state.closed.at(-1);
 if (!last) return null;
 const { at: place, ...tab } = last, closed = state.closed.slice(0, -1);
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

/** Chats that are no longer the person's to open leave the tabs and the closed ones. @param {ChatTabs} state @param {string[]} keys @returns {ChatTabs} */
export function loseTabs(state, keys) {
 const stays = (/** @type {ChatTab} */ tab) => !keys.includes(tab.key);
 return [...state.tabs, ...state.closed].every(stays) ? state : { tabs: state.tabs.filter(stays), closed: state.closed.filter(stays) };
}
