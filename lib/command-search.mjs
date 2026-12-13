import { searchFold } from './arabic-search.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { leavingSections, overlayHref, sectionGroup, visibleSections, agentToolsAnchor } from './settings-overlay.mjs';
import { apps } from './app-catalogue.mjs';

// The one search box (#1476, design-reference-conversation/2-commands-skills-search.html, .pal): names only, never what
// is inside a message. Every word typed must start a word of the name, compared as lib/arabic-search.mjs reads text.

const wordChar = /[\p{L}\p{N}]/u;

// Where `word` (already folded) starts a word of `folded`, or -1.
function wordStart(folded, word) {
 for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) if (at === 0 || !wordChar.test(folded[at - 1])) return at;
 return -1;
}

// The name folded as searchFold folds it, with where the letter each folded UTF-16 unit came from starts and ends in the
// name as written (a letter such as an emoji is two units, both its own).
function foldedWithPlaces(name) {
 let folded = ''; const places = []; const ends = [];
 [...String(name)].reduce((at, letter) => {
  const space = /\s/.test(letter);
  const turned = space ? (folded && !folded.endsWith(' ') ? ' ' : '') : searchFold(letter);
  folded += turned;
  for (let unit = 0; unit < turned.length; unit++) { places.push(at); ends.push(at + letter.length); }
  return at + letter.length;
 }, 0);
 return folded.endsWith(' ') ? { folded: folded.slice(0, -1), places: places.slice(0, -1), ends: ends.slice(0, -1) } : { folded, places, ends };
}

/** Where in `name`, as written, the typed `word` starts one of its words: [start, end], or null. @param {string} name @param {unknown} word */
export function matchSpan(name, word) {
 const wanted = searchFold(word ?? '');
 if (!wanted) return null;
 const { folded, places, ends } = foldedWithPlaces(name);
 const at = wordStart(folded, wanted);
 if (at < 0) return null;
 let end = ends[at + wanted.length - 1];
 // A mark or a tatweel after the last letter matched belongs to it.
 while (end < name.length && searchFold(name[end]) === '' && !/\s/.test(name[end])) end++;
 return [places[at], end];
}

// The groups in their fixed order, and how many of each are shown.
const boxGroups = ['conversations', 'views', 'actions', 'apps', 'roles', 'settings'];
export const perGroup = 4;

/** @param {{group:string,name:string,words?:string}[]} entries @param {unknown} query */
export function findInBox(entries, query) {
 const words = searchFold(query ?? '').split(' ').filter(Boolean);
 // A setting also answers to its group's name and what it does (`words`, #1552), and an Agent's Tools and skills to the
 // Arabic words that cannot start a word of its name (#2063).
 const hits = entries.filter(entry => { const folded = searchFold(`${entry.name} ${entry.words ?? ''}`); return words.every(word => wordStart(folded, word) >= 0); });
 const groups = boxGroups.map(group => ({ group, items: hits.filter(entry => entry.group === group).slice(0, perGroup) })).filter(({ items }) => items.length);
 return { words, groups, items: groups.flatMap(({ items }) => items) };
}

// The pages every Member opens, in the sidebar's order: [path, message key, icon].
const views = [['home', 'home', 'home'], ['approvals', 'inbox', 'review'], ['work/kanban', 'kanbanBoard', 'board'], ['conversations', 'allConversations', 'archive'], ['numbers', 'numbers', 'chart'], ['log', 'activityLog', 'history']];

/**
 * What the box offers one person besides their Conversations (A148): the views they may open, the actions their Role may
 * take, and the settings pages their Role opens (lib/settings-overlay.mjs visibleSections, the overlay's own rule), so
 * nothing they may not see is offered. `writer` is whether they may write a Conversation (conversation_can_write); a
 * Viewer is offered no action at all. `installOwner` is whether they are the install owner (#915, #917), the one Backup
 * is for; the Engine dashboard leaves gtmworks and is not a setting, so it is never here.
 * The Apps of Connect apps (#3075), which every Member reads, open Connect apps on that App (`app`); the ready-made roles,
 * which only the Owner adds (`roles`, named on the server, #1012), open the gallery on that role. Both by name alone, a
 * role also by its name in the other language (`words`). The Apps an Owner added to Connect apps (`added`, its read's
 * names, once the box is open) are its Apps too, a key of the catalogue's counted once.
 * @param {{slug:string,role:string,writer:boolean,installOwner?:boolean,agents:{id:string,name:string,main:boolean}[],roles?:{id:string,name:string,words:string}[],added?:{key:string,name:string}[],t:(key:string,...values:unknown[])=>string}} who
 */
export function boxEntries({ slug, role, writer, installOwner = false, agents, roles = [], added = [], t }) {
 const at = path => `/c/${slug}/${path}`;
 const entries = views.map(([path, key, icon]) => ({ group: 'views', id: `view:${path}`, name: t(key), href: at(path), icon }));
 for (const agent of agents) entries.push({ group: 'views', id: `agent:${agent.id}`, name: agent.name, line: t(agent.main ? 'searchMainAgentPage' : 'searchAgentPage'), href: at(`chat/${agent.id}`), face: agent.id });
 const actions = [
  [writer, 'new-chat', 'newChat', at('chat'), 'compose'],
  [roleAtLeast(role, 'contributor'), 'new-card', 'newCard', at('work/new'), 'plus'],
  [roleAtLeast(role, 'owner'), 'new-agent', 'plusCommandAgent', at('chat?new=agent'), 'userPlus'],
  [roleAtLeast(role, 'owner'), 'invite', 'searchInviteMember', overlayHref(slug, 'members'), 'userPlus'],
 ];
 for (const [allowed, id, key, href, icon] of actions) if (allowed) entries.push({ group: 'actions', id: `action:${id}`, name: t(key), href, icon });
 for (const app of [...apps, ...added.filter(own => !apps.some(known => known.key === own.key))]) entries.push({ group: 'apps', id: `app:${app.key}`, name: app.name, line: t('searchAppLine'), href: '', app: app.key, icon: 'plug' });
 if (roleAtLeast(role, 'owner')) for (const ready of roles) entries.push({ group: 'roles', id: `role:${ready.id}`, name: ready.name, words: ready.words, line: t('searchRoleLine'), href: at(`chat?new=ready&role=${encodeURIComponent(ready.id)}`), icon: 'userPlus' });
 // Each Agent's Tools and skills (#2063), before the sections so the main Agent's comes first and a query such as
 // "skills" keeps it among the four shown. The Arabic name starts with «وال», so the words that must not start a word
 // of it are carried hidden, as a setting's own words are (#1552).
 for (const agent of agents) entries.push({ group: 'settings', id: `setting:agent-tools:${agent.id}`, name: t('searchAgentTools', agent.name), words: t('searchAgentToolsWords'), line: t('searchSettingIn', t('agents')), href: `${overlayHref(slug, 'agents', { agent: agent.id })}#${agentToolsAnchor}`, icon: 'gear' });
 for (const [key, label] of visibleSections(role, installOwner)) {
  if (leavingSections.has(key)) continue;
  const group = sectionGroup(key);
  const words = [group ? t(group.label) : '', t(`settingsFind.${key}`)].filter(Boolean).join(' ');
  entries.push({ group: 'settings', id: `setting:${key}`, name: t(label), words, line: group ? t('searchSettingIn', t(group.label)) : t('settings'), href: overlayHref(slug, key), icon: 'gear' });
 }
 return entries;
}

// Recent (the box's empty state): the three entries opened from it last, kept in this browser for this person and
// Company. Kept rows are shown only while they are still offered, each as today's pool has it: a Role changed since never
// shows what it no longer opens, and a Conversation is shown from today's read of the person's own, in today's title,
// never as the browser kept it.
const recentSize = 3;
/** @param {any[]} kept @param {{id:string}} entry */
export const keepRecent = (kept, entry) => [entry, ...kept.filter(other => other?.id !== entry.id)].slice(0, recentSize);
/** @param {unknown} kept @param {{id:string}[]} pool */
export function recentEntries(kept, pool) {
 if (!Array.isArray(kept)) return [];
 return kept.flatMap(entry => {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') return [];
  const offered = pool.find(other => other.id === entry.id);
  return offered ? [offered] : [];
 }).slice(0, recentSize);
}
