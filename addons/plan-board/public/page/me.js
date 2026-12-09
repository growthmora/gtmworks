import { api, el, locale, say, t } from './shared.js';
import { sentenceOf } from './activity-words.js';
import { chip, datesBadge } from './front-parts.js';

// A person's own pages (#1395): their cards and their activity, read from the Add-on's API and drawn here, each showing
// only what the person may see (store/home.mjs); and their settings' Accessibility, colour-blind friendly mode, saved for
// them alone. Their cards' filters and sort are kept in the page's address, so a link or a reload keeps them.
const mine = document.getElementById('mine');
const body = document.getElementById('mine-body');
const which = mine?.dataset.page;
/** A Plan card's address, or a board's, under the Add-on. */
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
/** A board as a person sees it named: their Drawer in their own words. */
const boardName = board => board.drawer ? t('drawer') : board.name;
const failed = () => body.replaceChildren(el('p', { class: 'error', role: 'alert', text: t('loadFailed') }));

// ---------- their cards ----------
/** Each filter and the sort: its name in the address and the API, its label, and its choices, the first all of them. */
const choices = {
  sort: ['sortCards', [['', 'sortByDue'], ['board', 'sortByBoard']]],
  complete: ['filterStatus', [['', 'statusAny'], ['complete', 'statusComplete'], ['open', 'statusOpen']]],
  due: ['filterDates', [['', 'datesAny'], ['overdue', 'overdue'], ['day', 'dueNextDay'], ['week', 'dueNextWeek'], ['month', 'dueNextMonth'], ['none', 'datesNone']]],
  active: ['filterActive', [['', 'activeAny'], ['day', 'activeDay'], ['week', 'activeWeek'], ['month', 'activeMonth'], ['year', 'activeYear']]],
};
/** How many cards are shown at first, and how many more each Show more adds. */
const shownAtOnce = 50;
const asked = new URLSearchParams(location.search);
const filters = Object.fromEntries(['q', 'board', 'sort', 'complete', 'due', 'active'].map(name => [name, asked.get(name) ?? '']));
let cardsTurn = 0, typing = 0, shown = shownAtOnce, read = null;

/** One filter: a labelled choice that reads the cards again once it changes. */
function select(name, label, options) {
  return el('span', { class: 'filter' }, el('label', { for: `filter-${name}`, text: t(label) }),
    el('select', { id: `filter-${name}`, name, onchange: event => { filters[name] = event.target.value; readCards(); } },
      options.map(([value, text]) => el('option', { value, selected: filters[name] === value, text }))));
}
async function readCards() {
  const turn = ++cardsTurn;
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
  let got;
  try { got = await api('GET', `me/cards${query.size ? `?${query}` : ''}`); } catch { if (turn === cardsTurn) failed(); return; }
  // Only the latest asked is drawn: an earlier answer that comes after it is left.
  if (turn !== cardsTurn) return;
  read = got;
  shown = shownAtOnce;
  drawCards();
}
function drawCards() {
  const { boards, cards } = read;
  const filtering = ['q', 'board', 'complete', 'due', 'active'].some(name => filters[name]);
  // The board filter names every board the person is on cards of, and the one chosen even when it has none left.
  const boardOptions = [['', t('allBoards')], ...boards.map(board => [board.id, boardName(board)])];
  if (filters.board && !boards.some(board => board.id === filters.board)) boardOptions.push([filters.board, '…']);
  const keyword = el('input', { id: 'filter-q', type: 'search', dir: 'auto', maxlength: '200', value: filters.q, placeholder: t('keywordPlaceholder'), autocomplete: 'off',
    oninput: event => { filters.q = event.target.value; clearTimeout(typing); typing = setTimeout(readCards, 250); } });
  const form = el('form', { class: 'my-filters', role: 'search', 'aria-label': t('filterCards'), onsubmit: event => { event.preventDefault(); clearTimeout(typing); readCards(); } },
    el('span', { class: 'filter keyword' }, el('label', { for: 'filter-q', text: t('keywordLabel') }), keyword),
    select('board', 'filterBoard', boardOptions),
    ...Object.entries(choices).map(([name, [label, options]]) => select(name, label, options.map(([value, word]) => [value, t(word)]))),
    filtering && el('button', { type: 'button', id: 'filters-clear', text: t('clearFilters'),
      onclick: () => { for (const name of ['q', 'board', 'complete', 'due', 'active']) filters[name] = ''; readCards(); document.getElementById('filter-q')?.focus(); } }));
  const head = el('thead', {}, el('tr', {}, ['columnCard', 'list', 'columnBoard', 'labels', 'dueDate'].map(word => el('th', { scope: 'col', text: t(word) }))));
  const rows = cards.slice(0, shown).map(card => el('tr', { 'data-card': card.id },
    el('th', { scope: 'row' }, el('a', { class: 'my-card-name', href: cardHref(card.id), dir: 'auto', text: card.name })),
    el('td', {}, el('bdi', { text: card.list.name })),
    el('td', {}, el('a', { href: boardHref(card.board.id) }, el('bdi', { text: boardName(card.board) }))),
    el('td', {}, card.labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, card.labels.map(label => el('li', {}, chip(label)))) : null),
    // A card with no due date offers one, set on the card itself.
    el('td', { class: 'my-card-due' }, card.due ? datesBadge({ due: card.due, complete: card.complete }) : el('a', { class: 'add-due', href: cardHref(card.id), text: t('addDueDate') }))));
  const table = cards.length
    ? el('table', { class: 'my-cards', id: 'my-cards' }, el('caption', { class: 'visually-hidden', text: t('myCards') }), head, el('tbody', {}, rows))
    : el('p', { class: 'empty', id: 'cards-empty', text: t(filtering ? 'noResults' : 'noMyCards') });
  const more = cards.length > shown ? el('button', { type: 'button', id: 'cards-more', text: t('loadMore'), onclick: () => { shown += shownAtOnce; drawCards(); document.getElementById('cards-more')?.focus(); } }) : null;
  // Kept where the person was: a filter keeps its focus, and the keyword its caret, as the cards are drawn again.
  const focused = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  body.replaceChildren(form, table, more ?? '');
  const again = focused ? document.getElementById(focused) : null;
  again?.focus();
  if (again && focused === 'filter-q' && caret != null) again.setSelectionRange(caret, caret);
}

// ---------- their activity ----------
let entries = [], more = false, activityTurn = 0;
async function readMine(next = false) {
  const turn = ++activityTurn;
  const before = next && entries.length ? entries[entries.length - 1].id : null;
  if (next) { const button = document.getElementById('activity-more'); if (button) { button.disabled = true; button.textContent = t('loadingActivity'); } }
  let got;
  try { got = await api('GET', `me/activity${before ? `?before=${before}` : ''}`); } catch { if (turn === activityTurn) failed(); return; }
  if (turn !== activityTurn) return;
  entries = next ? [...entries, ...got] : got;
  more = got.length === 50;
  drawMine();
  if (next) { say(t('activityUpdated')); (document.getElementById('activity-more') ?? document.querySelector('#my-activity li:last-child a'))?.focus(); }
}
function drawMine() {
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  if (!entries.length) return body.replaceChildren(el('p', { class: 'empty', id: 'activity-empty', text: t('noMyActivity') }));
  // Each entry ends with where it was: its board, or the person's Drawer.
  const where = entry => entry.board.drawer ? el('a', { href: boardHref(entry.board.id), text: t('onDrawer') })
    : el('span', {}, ...t('onBoard', '\u0000').split('\u0000').flatMap((piece, index) => index ? [el('a', { href: boardHref(entry.board.id) }, el('bdi', { text: entry.board.name })), piece] : [piece]));
  const list = el('ol', { class: 'activity my-activity', id: 'my-activity' }, entries.map(entry => el('li', { 'data-kind': entry.kind },
    el('p', {}, el('span', { dir: 'auto', text: sentenceOf(entry) }), ' • ', where(entry)),
    el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) }))));
  body.replaceChildren(list, more ? el('button', { type: 'button', id: 'activity-more', text: t('loadMoreActivity'), onclick: () => readMine(true) }) : '');
}

// ---------- their settings ----------
/** Colour-blind friendly mode and keyboard shortcuts turned on or off from Accessibility, for the person alone. */
function startSettings() {
  const box = document.getElementById('colour-blind-setting');
  const shortcuts = document.getElementById('shortcuts-setting');
  if (!box || !shortcuts) return;
  let saved = Promise.resolve();
  const put = body => { saved = saved.then(() => api('PUT', 'me/settings', body)).then(() => say(t('settingSaved')), () => { say(t('saveFailed')); }); };
  box.addEventListener('change', () => {
    const value = box.checked;
    mine.classList.toggle('colour-blind', value);
    put({ colourBlind: value });
  });
  shortcuts.addEventListener('change', () => {
    const value = shortcuts.checked;
    document.body.dataset.shortcuts = value ? 'on' : 'off';
    for (const one of document.querySelectorAll('[data-setting="shortcuts"]')) one.checked = value;
    put({ shortcuts: value });
  });
  // Changed before this script started: saved now.
  if (box.checked !== box.defaultChecked) box.dispatchEvent(new Event('change'));
  if (shortcuts.checked !== shortcuts.defaultChecked) shortcuts.dispatchEvent(new Event('change'));
}

if (which === 'cards') readCards();
else if (which === 'activity') readMine();
else if (which === 'settings') startSettings();
