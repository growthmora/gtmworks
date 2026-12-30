import { searchFold, startsWords, typedWordSpan } from './arabic-search.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { leavingSections, settingsHref, sectionGroup, visibleSections, agentToolsAnchor } from './settings-sections.mjs';
import { agentPageHref } from './agent-page.mjs';
import { apps } from './app-catalogue.mjs';
import { roleNames } from './member-roles.mjs';

// The one search box (#1476, design-reference-conversation/2-commands-skills-search.html, .pal): names only, never what
// is inside a message. Every word typed must start a word of the name, compared as lib/arabic-search.mjs reads text.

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

/** Where in `name`, as written, the typed `word` starts one of its words, after an Arabic one's article too: [start, end], or null. @param {string} name @param {unknown} word */
export function matchSpan(name, word) {
 const wanted = searchFold(word ?? '');
 if (!wanted) return null;
 const { folded, places, ends } = foldedWithPlaces(name);
 const span = typedWordSpan(folded, wanted);
 if (!span) return null;
 let end = ends[span[1] - 1];
 // A mark or a tatweel after the last letter matched belongs to it.
 while (end < name.length && searchFold(name[end]) === '' && !/\s/.test(name[end])) end++;
 return [places[span[0]], end];
}

// The groups in their fixed order, and how many of each are shown. Pages, then the work (#3701: the Plan board's boards
// and cards, the Kanban board's Tasks) and the people, before what the person can do.
const boxGroups = ['conversations', 'views', 'boards', 'cards', 'tasks', 'people', 'pairs', 'actions', 'apps', 'roles', 'settings'];
export const perGroup = 4;

/** @param {{group:string,name:string,words?:string}[]} entries @param {unknown} query */
export function findInBox(entries, query) {
 const words = searchFold(query ?? '').split(' ').filter(Boolean);
 // A setting also answers to its group's name and what it does (`words`, #1552), and an Agent's Tools and skills to the
 // Arabic words that cannot start a word of its name (#2063).
 const hits = entries.filter(entry => startsWords(`${entry.name} ${entry.words ?? ''}`, query));
 const groups = boxGroups.map(group => ({ group, items: hits.filter(entry => entry.group === group).slice(0, perGroup) })).filter(({ items }) => items.length);
 return { words, groups, items: groups.flatMap(({ items }) => items) };
}

// A card's and a Task's name is a sentence: a word inside it is no more the name typed than the same word in a message.
const sentences = new Set(['cards', 'tasks']);
/** Whether `entry` is one the person typed the name of (#5174, #5193): found by a word of its name, a sentence by its first. @param {{group:string,name:string}} entry @param {unknown} query */
export const typedByName = (entry, query) => entry.group !== 'messages' && (sentences.has(entry.group) ? searchFold(entry.name).trim().startsWith(searchFold(query ?? '').trim()) : startsWords(entry.name, query));
/**
 * The row the box highlights before the person moves (#5174): the entry whose whole name is what was typed, else the first
 * whose name it is (typedByName), else the first row.
 * @template {{group:string,name:string}} T @param {readonly T[]} items in the order they are drawn @param {unknown} query @returns {T|undefined}
 */
export function firstChoice(items, query) {
 const typed = searchFold(query ?? '').trim(), names = items.filter(entry => typedByName(entry, query));
 return names.find(entry => searchFold(entry.name).trim() === typed) ?? names[0] ?? items[0];
}
// How much of a message's words may stand before the one looked for: more, and the row would end before it.
const wordsBefore = 32;
/** A message's words begun near the `word` looked for, when it stands far into them (#5174). @param {string} line @param {unknown} word */
export function fromMatch(line, word) {
 const at = matchSpan(line, word)?.[0] ?? 0;
 if (at <= wordsBefore) return line;
 const opening = line.indexOf(' ', at - wordsBefore) + 1;
 return `…${line.slice(opening && opening <= at ? opening : at)}`;
}

// The pages every Member opens, in the rail's order (#3701), then what its More holds: [path, message key, icon]. Chats
// opens the main Agent's Team chat, as the rail does; Work its first tab. The Plan board is one where its Add-on is on.
const views = [['chats', 'chats', 'chat'], ['agents', 'teamAgents', 'team'], ['work', 'work', 'board'], ['approvals', 'inbox', 'inbox'], ['numbers', 'numbers', 'chart'],
 ['work/kanban', 'kanbanBoard', 'board'], ['work/whiteboards', 'workWhiteboards', 'branch'], ['conversations', 'allConversations', 'archive'], ['log', 'activityLog', 'history'], ['home', 'home', 'home'], ['library', 'library', 'folder']];

/**
 * What the box offers one person besides their Conversations (A148): the views they may open, the actions their Role may
 * take, and the settings pages their Role opens (lib/settings-sections.mjs visibleSections, the overlay's own rule), so
 * nothing they may not see is offered. `writer` is whether they may write a Conversation (conversation_can_write); a
 * Viewer is offered no action at all. `installOwner` is whether they are the install owner (#915, #917), the one Backup
 * is for; the Engine dashboard leaves gtmworks and is not a setting, so it is never here.
 * The Apps of Connect apps (#3075), which every Member reads, open Connect apps on that App (`app`); the ready-made roles,
 * which only the Owner adds (`roles`, named on the server, #1012), open the gallery on that role. Both by name alone, a
 * role also by its title (`words`). The Apps an Owner added to Connect apps (`added`, its read's
 * names, once the box is open) are its Apps too, a key of the catalogue's counted once.
 * `plan`: whether the Company has the Plan board on, so its page is one of the pages.
 * @param {{slug:string,role:string,writer:boolean,installOwner?:boolean,plan?:boolean,agents:{id:string,name:string,main:boolean}[],roles?:{id:string,name:string,words:string}[],added?:{key:string,name:string}[],t:(key:string,...values:unknown[])=>string}} who
 */
export function boxEntries({ slug, role, writer, installOwner = false, plan = false, agents, roles = [], added = [], t }) {
 const at = path => `/c/${slug}/${path}`;
 const entries = views.map(([path, key, icon]) => ({ group: 'views', id: `view:${path}`, name: t(key), href: at(path), icon }));
 if (plan) entries.splice(entries.findIndex(entry => entry.id === 'view:work/kanban'), 0, { group: 'views', id: 'view:plan', name: t('planBoard'), href: at('plan'), icon: 'calendar' });
 for (const agent of agents) entries.push({ group: 'views', id: `agent:${agent.id}`, name: agent.name, line: t(agent.main ? 'searchMainAgentPage' : 'searchAgentPage'), href: at(`chat/${agent.id}`), face: agent.id });
 const actions = [
  [writer, 'new-chat', 'newChat', at('chat'), 'compose'],
  [roleAtLeast(role, 'contributor'), 'new-card', 'newCard', at('work/new'), 'plus'],
  [roleAtLeast(role, 'owner'), 'new-agent', 'plusCommandAgent', at('chat?new=agent'), 'userPlus'],
  [roleAtLeast(role, 'owner'), 'invite', 'searchInviteMember', settingsHref(slug, 'members'), 'userPlus'],
 ];
 for (const [allowed, id, key, href, icon] of actions) if (allowed) entries.push({ group: 'actions', id: `action:${id}`, name: t(key), href, icon });
 for (const app of [...apps, ...added.filter(own => !apps.some(known => known.key === own.key))]) entries.push({ group: 'apps', id: `app:${app.key}`, name: app.name, href: '', app: app.key, icon: 'plug' });
 if (roleAtLeast(role, 'owner')) for (const ready of roles) entries.push({ group: 'roles', id: `role:${ready.id}`, name: ready.name, words: ready.words, href: at(`chat?new=ready&role=${encodeURIComponent(ready.id)}`), icon: 'userPlus' });
 // Each Agent's Tools and skills (#2063), before the sections so the main Agent's comes first and a query such as
 // "skills" keeps it among the four shown. The Arabic name started with "and the", so the words that must not start a word
 // of it are carried hidden, as a setting's own words are (#1552).
 for (const agent of agents) entries.push({ group: 'settings', id: `setting:agent-tools:${agent.id}`, name: t('searchAgentTools', agent.name), words: t('searchAgentToolsWords'), line: t('agents'), href: `${agentPageHref(slug, agent.id, 'tools')}#${agentToolsAnchor}`, icon: 'gear' });
 for (const [key, label] of visibleSections(role, installOwner)) {
  if (leavingSections.has(key)) continue;
  const group = sectionGroup(key);
  const words = [group ? t(group.label) : '', t(`settingsFind.${key}`)].filter(Boolean).join(' ');
  entries.push({ group: 'settings', id: `setting:${key}`, name: t(label), words, line: group ? t(group.label) : undefined, href: settingsHref(slug, key), icon: 'gear' });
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

// What the box finds of the work and the people (#3701, CRITIQUE Fix 5), each opening where it lives: a Kanban board
// and a Task on the Kanban tab, on their board (app/board-card cardAddress); a Plan board and a Plan card on the Plan
// tab; a person their own row of Settings › Members, which is marked there (`#member-<id>`, app/settings.css :target).
// Every list is what the person's own reads answered (the board's routes and the Add-on's search, as the person), so
// nothing they may not read is offered. Names only, as everything in the box. A Task that was archived comes after those on
// the boards and says so (#5276); one archived while the box was open is the archive's, not both. An archived Plan card says
// so too (#5304), after the others as the Add-on's search answers them.
/**
 * @param {{slug:string,t:(key:string,...values:unknown[])=>string,kanban?:{slug:string,name:string}[],tasks?:{id:string,title:string,board?:{slug:string,name:string}}[],
 *  archived?:{id:string,title:string,board?:{slug:string,name:string}}[],
 *  planBoards?:{id:string,name:string}[],planCards?:{id:string,name:string,archived?:boolean,list?:{name:string},board?:{name:string}}[],people?:{id:string,name:string,role:string}[]}} found
 */
export function workEntries({ slug, t, kanban = [], tasks = [], archived = [], planBoards = [], planCards = [], people = [] }) {
 const at = path => `/c/${slug}/${path}`;
 const task = (id, board) => at(`work/kanban?card=${encodeURIComponent(id)}${board ? `&board=${encodeURIComponent(board)}` : ''}`);
 const put = new Set(archived.map(card => card.id));
 const taskOf = (card, line) => ({ group: 'tasks', id: `task:${card.id}`, name: card.title, line, href: task(card.id, card.board?.slug), icon: 'board' });
 return [
  ...planBoards.map(board => ({ group: 'boards', id: `plan-board:${board.id}`, name: board.name, line: t('planBoard'), href: at(`plan/b/${encodeURIComponent(board.id)}`), icon: 'calendar' })),
  ...kanban.map(board => ({ group: 'boards', id: `kanban:${board.slug}`, name: board.name, line: t('kanbanBoard'), href: at(`work/kanban?board=${encodeURIComponent(board.slug)}`), icon: 'board' })),
  ...planCards.map(card => ({ group: 'cards', id: `plan-card:${card.id}`, name: card.name, line: [card.archived && t('searchArchived'), card.list?.name, card.board?.name].filter(Boolean).join(' · '), href: at(`plan/c/${encodeURIComponent(card.id)}`), icon: 'calendar' })),
  ...tasks.filter(card => !put.has(card.id)).map(card => taskOf(card, card.board?.name ?? '')),
  ...archived.map(card => taskOf(card, [t('searchArchived'), card.board?.name].filter(Boolean).join(' · '))),
  ...people.map(person => ({ group: 'people', id: `person:${person.id}`, name: person.name, words: roleNames[person.role] ?? '', line: roleNames[person.role] ?? '', href: `${settingsHref(slug, 'members')}#member-${person.id}`, icon: 'user', person: person.id })),
 ];
}
