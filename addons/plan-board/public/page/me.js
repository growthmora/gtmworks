import { api, el, locale, say, t } from './shared.js';
import { sentenceOf } from './activity-words.js';
import { chip, datesBadge, dueState } from './front-parts.js';
import { reading, region } from './settled.js';
import { readOrder } from './read-order.js';
import { followClock } from './follow-clock.js';
import { drawIn } from './draw-in.js';

// A person's own pages (#1395, #2362): their cards and their activity, read from the Add-on's API and drawn here, each
// showing only what the person may see (store/home.mjs), and Search. Their settings are gtmworks's Settings (#3420).
// Their cards' filters and sort are kept in the page's address, so a link or a reload keeps
// them. The pages are drawn in Trello's settings frame, whose sidebar collapses to the page alone.
const mine = document.getElementById('mine');
const body = document.getElementById('mine-body');
// Its cards or its activity are busy while they are read (#2890).
region('mine', () => body);
const which = mine?.dataset.page;

// ---------- the settings frame ----------
// Trello's sidebar collapses to a chevron at the page's edge; on a phone the page alone opens, the sidebar behind the
// chevron. A press says which state it opens or closes, and puts the keyboard back on the chevron.
// The skip link moves the focus to the page alone, without leaving it: its address would drop the page's query (the Search page's terms and filters).
document.querySelector('.st-skip')?.addEventListener('click', event => { event.preventDefault(); mine?.focus(); });
const shell = document.getElementById('st-app');
const collapse = document.getElementById('st-collapse');
if (shell && collapse) {
  const phone = () => matchMedia('(max-width: 749px)').matches;
  const setCollapsed = value => {
    shell.classList.toggle('is-collapsed', value);
    collapse.setAttribute('aria-expanded', String(!value));
    const label = value ? collapse.dataset.expand : collapse.dataset.collapse;
    collapse.setAttribute('aria-label', label);
    collapse.setAttribute('title', label);
  };
  if (phone()) setCollapsed(true);
  collapse.addEventListener('click', () => { setCollapsed(!shell.classList.contains('is-collapsed')); collapse.focus(); });
}
/** A Plan card's address, or a board's, under the Add-on. */
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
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
let typing = 0, shown = shownAtOnce, read = null;
// The order of the cards' reads (#3082, ADR 0064): each is asked for the filters as they are then, a new question, so an
// answer to filters changed since is never drawn.
const cardReads = readOrder();

/** One filter: a labelled choice that reads the cards again once it changes. */
function select(name, label, options) {
  return el('span', { class: 'filter' }, el('label', { for: `filter-${name}`, text: t(label) }),
    el('select', { id: `filter-${name}`, name, onchange: event => { filters[name] = event.target.value; readCards(); } },
      options.map(([value, text]) => el('option', { value, selected: filters[name] === value, text }))));
}
const readCards = () => reading('mine', async () => {
  const mine = cardReads.anew();
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
  let got;
  try { got = await api('GET', `me/cards${query.size ? `?${query}` : ''}`); } catch { if (!cardReads.older(mine)) failed(); return; }
  if (!cardReads.draw(mine)) return;
  read = got;
  shown = shownAtOnce;
  drawCards();
});
function drawCards() {
  const { boards, cards } = read;
  const filtering = ['q', 'board', 'complete', 'due', 'active'].some(name => filters[name]);
  // The board filter names every board the person is on cards of, and the one chosen even when it has none left.
  const boardOptions = [['', t('allBoards')], ...boards.map(board => [board.id, board.name])];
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
    el('td', {}, el('a', { href: boardHref(card.board.id) }, el('bdi', { text: card.board.name }))),
    el('td', {}, card.labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, card.labels.map(label => el('li', {}, chip(label)))) : null),
    // A card with no due date offers one, set on the card itself.
    el('td', { class: 'my-card-due' }, card.due ? datesBadge({ due: card.due, complete: card.complete }) : el('a', { class: 'add-due', href: cardHref(card.id), text: t('addDueDate') }))));
  const table = cards.length
    ? el('table', { class: 'my-cards', id: 'my-cards' }, el('caption', { class: 'visually-hidden', text: t('myCards') }), head, el('tbody', {}, rows))
    : el('p', { class: 'empty', id: 'cards-empty', text: t(filtering ? 'noResults' : 'noMyCards') });
  const more = cards.length > shown ? el('button', { type: 'button', id: 'cards-more', text: t('loadMore'), onclick: () => { shown += shownAtOnce; drawCards(); document.getElementById('cards-more')?.focus(); } }) : null;
  // Kept where the person was: a filter keeps its focus, and the keyword its caret, as the cards are drawn again.
  const focused = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  drawIn(body, form, table, more);
  const again = focused ? document.getElementById(focused) : null;
  again?.focus();
  if (again && focused === 'filter-q' && caret != null) again.setSelectionRange(caret, caret);
}

// ---------- their activity ----------
let entries = [], more = false;
// The order of the activity's reads (#3082, ADR 0064): its first page and each next page in turn, each a new question, so
// a page asked before another is never drawn after it.
const activityReads = readOrder();
const readMine = (next = false) => reading('mine', async () => {
  const mine = activityReads.anew();
  const before = next && entries.length ? entries[entries.length - 1].id : null;
  if (next) { const button = document.getElementById('activity-more'); if (button) { button.disabled = true; button.textContent = t('loadingActivity'); } }
  let got;
  try { got = await api('GET', `me/activity${before ? `?before=${before}` : ''}`); } catch { if (!activityReads.older(mine)) failed(); return; }
  if (!activityReads.draw(mine)) return;
  entries = next ? [...entries, ...got] : got;
  more = got.length === 50;
  drawMine();
  if (next) { say(t('activityUpdated')); (document.getElementById('activity-more') ?? document.querySelector('#my-activity li:last-child a'))?.focus(); }
});
const dayKey = at => { const day = new Date(at); return `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`; };
/** Today, Yesterday or the full date, as the activity's list heads each day (#2362, Trello's account page). */
function dayWord(at) {
  const day = new Date(at), now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(midnight); yesterday.setDate(midnight.getDate() - 1);
  if (day >= midnight) return t('today');
  if (day >= yesterday) return t('yesterday');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(day);
}
function drawMine() {
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  if (!entries.length) return body.replaceChildren(el('p', { class: 'empty', id: 'activity-empty', text: t('noMyActivity') }));
  // Each entry ends with where it was: its board.
  const where = entry => el('span', {}, ...t('onBoard', '\u0000').split('\u0000').flatMap((piece, index) => index ? [el('a', { href: boardHref(entry.board.id) }, el('bdi', { text: entry.board.name })), piece] : [piece]));
  // The entries are grouped under the day they happened, as Trello draws its account activity (#2362).
  const items = entries.flatMap((entry, index) => [
    index === 0 || dayKey(entry.at) !== dayKey(entries[index - 1].at)
      ? el('li', { class: 'acc-day', 'aria-hidden': 'true', text: dayWord(entry.at) }) : null,
    el('li', { 'data-kind': entry.kind },
      el('p', {}, el('span', { dir: 'auto', text: sentenceOf(entry) }), ' • ', where(entry)),
      el('time', { datetime: entry.at, text: time.format(new Date(entry.at)) }))]);
  const list = el('ol', { class: 'activity my-activity', id: 'my-activity' }, items);
  body.replaceChildren(list, more ? el('button', { type: 'button', id: 'activity-more', text: t('loadMoreActivity'), onclick: () => readMine(true) }) : '');
}

// Saved searches are their own chunk: one that fails to load is reported as the page's error, and the rest of the page's
// one bundled script (#3452), its menus, bell and search among them, is still wired after it.
if (which === 'search') await import('./saved-searches.js').catch(error => reportError(error));
else if (which === 'cards') {
  readCards();
  // A due date that goes by while the page is open is shown so (#4191).
  followClock(() => (read?.cards ?? []).map(dueState).join(), () => { drawCards(); });
}
else if (which === 'activity') readMine();
