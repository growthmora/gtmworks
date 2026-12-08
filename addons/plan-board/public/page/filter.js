import { boardPage, el, say, t, visitor } from './shared.js';
import { held } from './state.js';
import { draw } from './lists.js';
import { tools } from './sharing.js';
import { heads } from './board-menu.js';
import { initials, myself, personOf } from './card.js';
import { labelText } from './activity-words.js';
import { chip } from './front-parts.js';
import { filterChoices, filterCount, filterOf, filterOn, filterValue, noFilter, shownBy } from '../card-filter.mjs';

/** When this area starts: its button goes first among the board's tools and its banner under the board's head, above the closed board's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu' };

// The board's filter (#1390, spec #1365 story 75): the Filter button in the board's head opens it; its choices are
// ../card-filter.mjs's, which says which cards it shows. While it is on, the button says how many options are chosen and
// a banner over the board how many cards are shown of how many, with Clear filters. It is kept in the board's address
// (`?filter=…`), so it holds when the board is read again, as a card opens and closes (card.js keeps the address's
// query) and in every view of the board: a view draws a card when `shown` says so.

/** The filter on now, from the board's address. */
Object.assign(held, { filter: filterOf(new URLSearchParams(location.search).get('filter')) });
let panelOpen = false;
/** The cards shown under the filter when the board was last drawn, to see when time has changed them. */
let drawn = '';
const shownNow = () => (held.board?.lists ?? []).flatMap(list => list.cards).filter(card => shown(card)).map(card => card.id).join();

/** Whether a Plan card is shown under the board's filter. */
// A mirror card is named by the card it shows (#1379), so the keyword reads that name (#1878).
export const shown = card => shownBy(card.name == null && card.mirror?.name ? { ...card, name: card.mirror.name } : card, held.filter, {
  me: visitor ? null : myself, labelName: id => { const label = held.board?.labels.find(one => one.id === id); return label ? labelText(label) : ''; },
  personName: id => personOf(id).name,
});

const button = el('button', { type: 'button', class: 'filter-button', id: 'filter-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'filter-panel',
  onclick: () => (panelOpen ? closeFilter() : openFilter()) });
const panel = el('section', { class: 'filter-panel', id: 'filter-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'filter-title', hidden: true });
const banner = el('div', { class: 'filter-banner', id: 'filter-banner', role: 'status', hidden: true });
// No card matches: the reading's words for it, in the panel under the keyword.
const nothing = el('p', { class: 'filter-nothing', id: 'filter-nothing', hidden: true });

/** The filter changed: kept in the address in place of the one before, the board drawn again, and said. */
function apply(next, said = '') {
  held.filter = next;
  const address = new URL(location.href);
  const value = filterValue(next);
  if (value) address.searchParams.set('filter', value); else address.searchParams.delete('filter');
  history.replaceState(history.state, '', address);
  // gtmworks's frame follows the page's address (plan-frame.tsx), so a reload or a shared link keeps the filter.
  dispatchEvent(new Event('planboard:address'));
  if (held.board) draw(); else drawState();
  if (panelOpen) syncPanel();
  if (said) say(said);
}
/** The options chosen, each part a copy, to change one. */
const copy = () => ({ ...held.filter, members: [...held.filter.members], complete: [...held.filter.complete], due: [...held.filter.due], labels: [...held.filter.labels], active: [...held.filter.active] });
const toggle = (part, value, on) => { const next = copy(); next[part] = on ? [...next[part].filter(one => one !== value), value] : next[part].filter(one => one !== value); apply(next); };

/** The button's words and the banner, for the filter and the board as they are now. */
function drawState() {
  const on = filterOn(held.filter);
  button.replaceChildren(el('span', { text: t('boardFilter') }), on ? el('span', { class: 'filter-count', 'aria-hidden': 'true', text: String(filterCount(held.filter)) }) : '');
  button.setAttribute('aria-label', on ? t('boardFilterOn', String(filterCount(held.filter))) : t('boardFilterLabel'));
  // Its tooltip names its key, F (shortcuts.js).
  button.title = on ? t('filterApplied') : t('boardFilterTitle');
  button.classList.toggle('on', on);
  banner.hidden = !on || !held.board;
  if (banner.hidden) { banner.replaceChildren(); nothing.hidden = true; return; }
  const cards = held.board.lists.flatMap(list => list.cards), matching = cards.filter(shown).length;
  banner.replaceChildren(el('p', { text: t('filterShowing', String(matching), String(cards.length)) }),
    el('button', { type: 'button', class: 'filter-clear', id: 'filter-clear', text: t('clearFilters'), onclick: () => clearFilter() }));
  nothing.hidden = matching !== 0;
  nothing.replaceChildren(el('strong', { text: t('filterNothing') }), ' ', t('filterNothingSaid'), ' ', t('filterTryAnother'));
}
/** Under a list's head while the filter is on: how many of its cards match (#1390). */
export const listMatches = list => {
  if (!filterOn(held.filter)) return null;
  const count = list.cards.filter(shown).length;
  return el('p', { class: 'filter-list-count', text: t(count === 1 ? 'filterListMatch' : 'filterListMatches', String(count)) });
};

/** One option of the panel: a checkbox and its words, checked while it is chosen. */
const option = (part, value, ...words) => el('li', {}, el('label', { class: 'filter-option' },
  el('input', { type: 'checkbox', 'data-part': part, 'data-value': value, checked: held.filter[part].includes(value),
    onchange: event => toggle(part, value, event.target.checked) }), ...words));
const group = (title, ...options) => el('fieldset', { class: 'filter-group' }, el('legend', { text: title }), el('ul', {}, options.flat(Infinity)));

/** The panel drawn for the board as it is: its members and labels are the board's. */
function drawPanel() {
  const board = held.board;
  const people = board ? (board.members.length ? board.members : board.people.map(person => person.id)).map(personOf) : [];
  const keyword = el('input', { type: 'search', id: 'filter-keyword', dir: 'auto', maxlength: '200', autocomplete: 'off', value: held.filter.keyword,
    placeholder: t('keywordPlaceholder'), 'aria-describedby': 'filter-keyword-said', oninput: event => apply({ ...copy(), keyword: event.target.value.replace(/\s+/g, ' ').trim() }) });
  // The match mode, about labels and members: its words say what the chosen one does.
  const matchSaid = el('p', { class: 'note', id: 'filter-match-said', text: t(held.filter.exact ? 'filterExactMatchSaid' : 'filterAnyMatchSaid') });
  const match = el('select', { id: 'filter-match', 'aria-describedby': 'filter-match-said', onchange: event => apply({ ...copy(), exact: event.target.value === 'exact' }) },
    el('option', { value: 'any', selected: !held.filter.exact, text: t('filterAnyMatch') }), el('option', { value: 'exact', selected: held.filter.exact, text: t('filterExactMatch') }));
  panel.replaceChildren(
    el('header', { class: 'filter-head' }, el('h2', { id: 'filter-title', text: t('filterTitle') }),
      el('button', { type: 'button', class: 'filter-clear-all', id: 'filter-clear-all', text: t('filterClearAll'), onclick: () => clearFilter() }),
      el('button', { type: 'button', class: 'filter-close', 'aria-label': t('filterClose'), text: '×', onclick: () => closeFilter() })),
    el('div', { class: 'filter-group' }, el('label', { for: 'filter-keyword', text: t('filterKeyword') }), keyword,
      el('p', { class: 'note', id: 'filter-keyword-said', text: t('filterKeywordSaid') }), nothing),
    group(t('members'), option('members', 'none', el('span', { class: 'face none', 'aria-hidden': 'true', text: '∅' }), el('span', { text: t('filterNoMembers') })),
      visitor ? null : option('members', 'me', el('span', { class: 'face', 'aria-hidden': 'true', text: initials(personOf(myself).name) }), el('span', { text: t('filterAssignedToMe') })),
      people.map(person => option('members', person.id, el('span', { class: 'face', 'aria-hidden': 'true', text: initials(person.name) }), el('bdi', { text: person.name })))),
    group(t('filterStatus'), option('complete', 'yes', el('span', { text: t('statusComplete') })), option('complete', 'no', el('span', { text: t('statusOpen') }))),
    group(t('filterDue'), filterChoices.due.map(value => option('due', value, el('span', { class: value === 'overdue' ? 'due-mark overdue' : value === 'none' ? '' : 'due-mark soon', text: t({ none: 'datesNone', overdue: 'overdue', day: 'dueNextDay', week: 'filterDueWeek', month: 'dueNextMonth' }[value]) })))),
    group(t('labels'), option('labels', 'none', el('span', { text: t('filterNoLabels') })),
      (board?.labels ?? []).map(label => option('labels', label.id, chip(label)))),
    group(t('filterActive'), filterChoices.active.map(value => option('active', value, el('span', { text: t({ week: 'activeWeek', twoWeeks: 'filterActiveTwoWeeks', fourWeeks: 'filterActiveFourWeeks', stale: 'filterStale' }[value]) })))),
    el('div', { class: 'filter-group filter-match' }, el('label', { for: 'filter-match', text: t('filterMatch') }), match, matchSaid));
}
/** The panel's boxes as the filter is now, the keyword's too unless it is being typed. */
function syncPanel() {
  for (const box of panel.querySelectorAll('input[data-part]')) box.checked = held.filter[box.dataset.part].includes(box.dataset.value);
  const match = panel.querySelector('#filter-match');
  if (match) { match.value = held.filter.exact ? 'exact' : 'any'; panel.querySelector('#filter-match-said').textContent = t(held.filter.exact ? 'filterExactMatchSaid' : 'filterAnyMatchSaid'); }
  const keyword = panel.querySelector('#filter-keyword');
  if (keyword && document.activeElement !== keyword) keyword.value = held.filter.keyword;
}

/** Opens the filter, its keyword box with the focus (F). */
export function openFilter() {
  panelOpen = true;
  drawPanel();
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  panel.querySelector('#filter-keyword').focus();
}
export function closeFilter(focus = true) {
  if (!panelOpen) return;
  panelOpen = false;
  panel.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  if (focus) button.focus();
}
/** The person's own cards shown, or not (Q): the cards they are a member of. */
export function filterMine() {
  if (visitor) return;
  const on = !held.filter.members.includes('me');
  toggle('members', 'me', on);
  say(on ? t('filterMine') : filterOn(held.filter) ? '' : t('filterCleared'));
}
/** Every option of the filter cleared (X). */
export function clearFilter() {
  if (!filterOn(held.filter)) return;
  apply({ ...noFilter(), exact: held.filter.exact }, t('filterCleared'));
}

/** What this area sets going once every area of the page is read: its button, its panel and its banner. */
export function start() {
  tools.prepend(button);
  button.after(panel);
  boardPage.querySelector('.board-head').after(banner);
  // Drawn with the board's head, each time the board is drawn.
  heads.push(() => { drawn = shownNow(); drawState(); if (panelOpen && !panel.contains(document.activeElement)) { drawPanel(); } });
  drawState();
  // A due-date or activity filter changes what it shows as time passes: each minute the board is drawn again when the
  // cards it shows are no longer those drawn, so the fronts, the counts and the arrows agree (#1878).
  setInterval(() => {
    // Not while a card or list is dragged or a list renamed: a later minute draws it (#1888).
    if (!held.board || held.dragging || held.renaming != null || !(held.filter.due.length || held.filter.active.length)) return;
    // The open card's window is left as it is: a title being written there is the person's (#1888).
    if (shownNow() !== drawn) draw(undefined, { keepCard: true });
  }, 60_000);
  // Back and forward reach an address with its own filter.
  addEventListener('popstate', () => {
    const was = filterValue(held.filter), now = filterOf(new URLSearchParams(location.search).get('filter'));
    if (filterValue(now) !== was) { held.filter = now; if (held.board) draw(); else drawState(); if (panelOpen) syncPanel(); }
  });
  document.addEventListener('pointerdown', event => { if (panelOpen && !event.target.closest('.filter-panel, .filter-button')) closeFilter(false); });
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeFilter(); } });
}
