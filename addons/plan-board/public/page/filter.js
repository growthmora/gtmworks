import { boardPage, el, say, t, tn, visitor } from './shared.js';
import { held } from './state.js';
import { draw, forgetFilterOpened } from './lists.js';
import { tools } from './sharing.js';
import { heads } from './board-menu.js';
import { initials, myself, personOf } from './card.js';
import { labelText } from './activity-words.js';
import { chip } from './front-parts.js';
import { holds, compareNames } from '../folded.mjs';
import { meant, named } from '../meant.mjs';
import { filterChoices, filterCount, filterOf, filterOn, filterValue, noFilter, shownBy } from '../card-filter.mjs';
import { calledApart } from './faces.js';
import { keepNarrowed, narrowedBy } from '../board-place.mjs';

/** When this area starts: its button goes first among the board's tools and its banner under the board's head, above the closed board's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu' };

// The board's filter (#1390, spec #1365 story 75): the Filter button in the board's head opens it; its choices are
// ../card-filter.mjs's, which says which cards it shows. While it is on, the button says how many options are chosen and
// a banner over the board how many cards are shown of how many, with Clear filters. It is kept in the board's address
// (`?filter=…`), so it holds when the board is read again, as a card opens and closes (card.js keeps the address's
// query) and in every view of the board: a view draws a card when `shown` says so. A board opened by its own address alone, as its
// tab in gtmworks does, has the filter it was last left with in this browser tab (#5420, ../board-place.mjs).

/** Whose filter it is, and of which board, for this browser tab's memory of it. */
const keptAs = `${boardPage.dataset.person ?? ''}:plan:${boardPage.dataset.board}`;
/** Writes the filter in the address, where gtmworks's frame follows it (plan-frame.tsx), so a reload or a shared link keeps it. */
function putInAddress(value) {
  const address = new URL(location.href);
  if (value) address.searchParams.set('filter', value); else address.searchParams.delete('filter');
  history.replaceState(history.state, '', address);
  dispatchEvent(new Event('planboard:address'));
}
/** The filter on now, from the board's address, or else the one the board was left with. */
const asked = new URLSearchParams(location.search).get('filter');
Object.assign(held, { filter: filterOf(asked ?? narrowedBy(keptAs)) });
if (asked) keepNarrowed(keptAs, filterValue(held.filter) || null); else if (filterValue(held.filter)) putInAddress(filterValue(held.filter));
let panelOpen = false;
/** Which of the panel's dropdowns is open, and what each one's search box holds (#1866). */
let openSelect = null;
const selectSearch = { members: '', labels: '' };
/** How many members and labels the panel shows as checkboxes; the rest go in its dropdown (#1866). */
const shownMembers = 3, shownLabels = 4;
/** Whether the open panel was drawn with a board: one opened while the board is still read is drawn again once it is. */
let panelHadBoard = false;
/** The cards the filter shows now, by their ids: a due-date or activity filter's change as time passes (clock.js). */
export const shownNow = () => (held.board?.lists ?? []).flatMap(list => list.cards).filter(card => shown(card)).map(card => card.id).join();

/** Whether a Plan card is shown under the board's filter. */
// A mirror card is named by the card it shows (#1379), so the keyword reads that name (#1878).
export const shown = card => shows(card, { ...held.filter, keyword: keywordMeant() });
// Its number is the shown card's own, which a mirror has none of.
const shows = (card, filter) => shownBy(card.mirrorOf ? { ...card, number: null, name: card.name ?? card.mirror?.name } : card, filter, {
  me: visitor ? null : myself, labelName: id => { const label = held.board?.labels.find(one => one.id === id); return label ? labelText(label) : ''; },
  personName: id => personOf(id).name, listName: filter.keyword ? held.board?.lists.find(list => list.id === card.list)?.name ?? '' : '',
});
/** The keyword the board's cards answer to (meant.mjs), worked out once for all the cards of one drawing. */
let keywordRead = null;
function keywordMeant() {
  const typed = held.filter.keyword;
  if (!typed) return typed;
  if (keywordRead?.typed !== typed) {
    if (!keywordRead) queueMicrotask(() => { keywordRead = null; });
    const cards = (held.board?.lists ?? []).flatMap(list => list.cards);
    keywordRead = { typed, words: meant(typed, words => cards.some(card => shows(card, { ...noFilter(), keyword: words }))) };
  }
  return keywordRead.words;
}

/** The board as its filter shows it: each list with the cards the filter shows, for a view that counts or places cards (Timeline, Dashboard). */
export const filteredBoard = () => (filterOn(held.filter) ? { ...held.board, lists: held.board.lists.map(list => ({ ...list, cards: list.cards.filter(shown) })) } : held.board);

/** Trello's filter glyph: three narrowing lines, 16 px. */
const filterIcon = () => {
  const drawn = document.createElement('span');
  drawn.className = 'filter-icon';
  drawn.setAttribute('aria-hidden', 'true');
  drawn.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" focusable="false"><path d="M3 5h14M6 9h8M8 13h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  return drawn;
};
const button = el('button', { type: 'button', class: 'filter-button', id: 'filter-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'filter-panel',
  onclick: () => (panelOpen ? closeFilter() : openFilter()) }, filterIcon(), el('span', { class: 'filter-count', 'aria-hidden': 'true', hidden: true }));
// The filter on: Trello's chip in the board's head, its count and Clear all beside the button.
const clearButton = el('button', { type: 'button', class: 'filter-clear', id: 'filter-clear', hidden: true, text: t('filterClearAll'), onclick: () => clearFilter() });
const holder = el('span', { class: 'filter-chip', id: 'filter-chip' }, button, clearButton);
const panel = el('section', { class: 'filter-panel', id: 'filter-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'filter-title', hidden: true });
// While the filter is on, a line over every view says how many cards it shows of how many, with Clear (#3702,
// design-reference-layout r6-views.js); on a phone the head's Clear chip says it instead (filter.css).
const banner = el('div', { class: 'filter-banner', id: 'filter-banner', role: 'status', hidden: true });
// No card matches: the reading's words for it, in the panel under the keyword.
const nothing = el('p', { class: 'filter-nothing', id: 'filter-nothing', hidden: true });

/** The filter changed: kept in the address in place of the one before, the board drawn again, and said. */
function apply(next, said = '') {
  // A list the filter collapsed was opened on this page: a changed filter draws it as it is again (#1866).
  forgetFilterOpened();
  held.filter = next;
  const value = filterValue(next);
  putInAddress(value);
  keepNarrowed(keptAs, value || null);
  if (held.board) draw(); else drawState();
  if (panelOpen) syncPanel();
  if (said) say(said);
}
/** The options chosen, each part a copy, to change one. */
const copy = () => ({ ...held.filter, members: [...held.filter.members], complete: [...held.filter.complete], due: [...held.filter.due], labels: [...held.filter.labels], active: [...held.filter.active] });
const toggle = (part, value, on) => { const next = copy(); next[part] = on ? [...next[part].filter(one => one !== value), value] : next[part].filter(one => one !== value); apply(next); };

/** The button's words and the banner, for the filter and the board as they are now. */
function drawState() {
  const on = filterOn(held.filter), count = filterCount(held.filter);
  button.querySelector('.filter-count').textContent = String(count);
  button.querySelector('.filter-count').hidden = !on;
  clearButton.hidden = !on;
  holder.classList.toggle('on', on);
  button.classList.toggle('on', on);
  button.setAttribute('aria-label', on ? t('boardFilterOn', String(count)) : t('boardFilterLabel'));
  // Its tooltip names its key, F (shortcuts.js).
  button.title = on ? t('filterApplied') : t('boardFilterTitle');
  banner.hidden = !on || !held.board;
  if (banner.hidden) { banner.replaceChildren(); nothing.hidden = true; return; }
  const cards = held.board.lists.flatMap(list => list.cards), matching = cards.filter(shown).length;
  const showing = tn(cards.length, 'filterShowing', String(matching), String(cards.length));
  banner.replaceChildren(filterIcon(), el('p', { text: showing }),
    el('button', { type: 'button', class: 'filter-banner-clear', id: 'filter-banner-clear', text: t('filterClear'), onclick: () => clearFilter() }));
  clearButton.setAttribute('aria-label', t('filterClearShowing', showing));
  nothing.hidden = matching !== 0;
  nothing.replaceChildren(el('strong', { text: t('filterNothing') }));
}
/** How many of a list's cards match the filter, and how many it holds (#2353: Trello's `m/n` in the list's head). */
export const matchesOf = list => list.cards.filter(shown).length;
/** Whether the filter draws a list collapsed on this page: it is on, Collapse lists is chosen, and no card of it matched (#1866). */
export const collapsedByFilter = list => filterOn(held.filter) && held.filter.collapse && !list.cards.some(shown);

/** One option of the panel: a checkbox and its words, checked while it is chosen. */
const option = (part, value, ...words) => el('li', {}, el('label', { class: 'filter-option' },
  el('input', { type: 'checkbox', 'data-part': part, 'data-value': value, checked: held.filter[part].includes(value),
    onchange: event => toggle(part, value, event.target.checked) }), ...words));
/** An option of a dropdown: as a checkbox, and counted by the dropdown's button alone (#1866). */
const optionIn = (part, value, ...words) => {
  const item = option(part, value, ...words);
  item.querySelector('input').dataset.select = part;
  return item;
};
/** The words of a dropdown's button: what it holds, or how many of its own options are chosen (#1866). */
const selectWords = (part, count) => count
  ? t(part === 'members' ? (count === 1 ? 'filterMemberSelected' : 'filterMembersSelected') : (count === 1 ? 'filterLabelSelected' : 'filterLabelsSelected'), String(count))
  : t(part === 'members' ? 'filterSelectMembers' : 'filterSelectLabels');
/** One of the panel's dropdowns: the rest of its options, with a search box (#1866). */
function selectOf(part, options) {
  const open = openSelect === part;
  const count = options.filter(one => held.filter[part].includes(one.value)).length;
  const list = el('ul', { id: `filter-select-${part}-list` });
  const empty = el('p', { class: 'filter-select-empty', hidden: true, text: t(part === 'members' ? 'filterNoMembersFound' : 'filterNoLabelsFound') });
  const drawOptions = () => {
    const found = named(options, selectSearch[part], (one, words) => holds(one.name, words));
    list.replaceChildren(...found.map(one => optionIn(part, one.value, ...one.words)));
    empty.hidden = found.length > 0;
  };
  const search = el('input', { type: 'search', id: `filter-select-${part}-search`, dir: 'auto', maxlength: '200', autocomplete: 'off',
    value: selectSearch[part], placeholder: t(part === 'members' ? 'searchMembers' : 'searchLabels'),
    'aria-label': t(part === 'members' ? 'searchMembers' : 'searchLabels'),
    oninput: event => { selectSearch[part] = event.target.value; drawOptions(); } });
  drawOptions();
  return el('li', { class: 'filter-select' },
    el('button', { type: 'button', class: 'filter-select-button', id: `filter-select-${part}`, 'aria-expanded': String(open), 'aria-controls': `filter-select-${part}-menu`,
      'aria-label': selectWords(part, count), text: selectWords(part, count),
      onclick: () => { if (openSelect === part) closeSelect(true, true); else openSelectOf(part); } }),
    el('div', { class: 'filter-select-menu', id: `filter-select-${part}-menu`, hidden: !open }, search, list, empty));
}
/** Opens one of the panel's dropdowns, its search box with the focus. */
function openSelectOf(part) {
  openSelect = part;
  selectSearch[part] = '';
  drawPanel();
  panel.querySelector(`#filter-select-${part}-search`)?.focus();
}
/** Closes a dropdown; `redraw` puts the panel back as the filter is, `focus` gives its button the focus (#1866). */
function closeSelect(redraw = true, focus = false) {
  const was = openSelect;
  openSelect = null;
  if (!redraw) {
    for (const part of ['members', 'labels']) {
      panel.querySelector(`#filter-select-${part}`)?.setAttribute('aria-expanded', 'false');
      const menu = panel.querySelector(`#filter-select-${part}-menu`);
      if (menu) menu.hidden = true;
    }
    return;
  }
  drawPanel();
  if (focus && was) panel.querySelector(`#filter-select-${was}`)?.focus();
}
const group = (title, ...options) => el('fieldset', { class: 'filter-group' }, el('legend', { text: title }), el('ul', {}, options.flat(Infinity)));
const memberOption = person => [el('span', { class: 'face', 'aria-hidden': 'true', text: initials(person.name) }), el('bdi', { text: calledApart(person) })];
/** Trello's round mark before a due-date choice: a calendar for none, a clock for the rest, coloured by its state. */
const dueIcon = value => {
  const drawn = document.createElement('span');
  drawn.className = `filter-icon-tile ${value === 'overdue' ? 'overdue' : value === 'day' ? 'soon' : 'plain'}`;
  drawn.setAttribute('aria-hidden', 'true');
  drawn.innerHTML = value === 'none'
    ? '<svg viewBox="0 0 20 20" width="16" height="16"><rect x="3" y="4.5" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 8h14M7 3v3M13 3v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
    : '<svg viewBox="0 0 20 20" width="16" height="16"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6v4.5l3 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  return drawn;
};

/** The panel drawn for the board as it is: its members and labels are the board's, by name, the first few as checkboxes and the rest in a dropdown (#1866). */
function drawPanel() {
  const board = held.board;
  panelHadBoard = Boolean(board);
  const people = board ? [...(board.members?.length ? board.members : (board.people ?? []).map(person => person.id)).map(personOf)]
    .sort((one, other) => compareNames(one.name, other.name)) : [];
  const memberFirst = people.slice(0, shownMembers), memberRest = people.slice(shownMembers);
  const labels = [...(board?.labels ?? [])].sort((one, other) => compareNames(labelText(one), labelText(other)));
  const labelFirst = labels.slice(0, shownLabels), labelRest = labels.slice(shownLabels);
  const keyword = el('input', { type: 'search', id: 'filter-keyword', dir: 'auto', maxlength: '200', autocomplete: 'off', value: held.filter.keyword,
    placeholder: t('keywordPlaceholder'), oninput: event => apply({ ...copy(), keyword: event.target.value.replace(/\s+/g, ' ').trim() }) });
  // The match mode, about labels and members: its words say what the chosen one does.
  const match = el('select', { id: 'filter-match', onchange: event => apply({ ...copy(), exact: event.target.value === 'exact' }) },
    el('option', { value: 'any', selected: !held.filter.exact, text: `${t('filterAnyMatch')}: ${t('filterAnyMatchSaid')}` }),
    el('option', { value: 'exact', selected: held.filter.exact, text: `${t('filterExactMatch')}: ${t('filterExactMatchSaid')}` }));
  // The cards that match, as Trello's count under the panel's choices, with Clear all while anything is chosen.
  const cards = board?.lists.flatMap(list => list.cards) ?? [], matching = cards.filter(shown).length;
  const summary = el('div', { class: 'filter-summary', hidden: !filterCount(held.filter) },
    el('span', { class: 'filter-summary-count', text: tn(matching, 'filterCardsMatch', String(matching)) }),
    el('button', { type: 'button', class: 'filter-clear-all', id: 'filter-clear-all', text: t('filterClearAll'), onclick: () => clearFilter() }));
  panel.replaceChildren(
    el('header', { class: 'filter-head' }, el('h2', { id: 'filter-title', text: t('filterTitle') }),
      el('button', { type: 'button', class: 'filter-close', 'aria-label': t('filterClose'), text: '×', onclick: () => closeFilter() })),
    el('div', { class: 'filter-body' },
      el('div', { class: 'filter-field' }, el('label', { for: 'filter-keyword', text: t('filterKeyword') }), keyword, nothing),
      group(t('members'), option('members', 'none', el('span', { class: 'face none', 'aria-hidden': 'true', text: '∅' }), el('span', { text: t('filterNoMembers') })),
        visitor || !board ? null : option('members', 'me', el('span', { class: 'face', 'aria-hidden': 'true', text: initials(personOf(myself).name) }), el('span', { text: t('filterAssignedToMe') })),
        memberFirst.map(person => option('members', person.id, memberOption(person))),
        memberRest.length ? selectOf('members', memberRest.map(person => ({ value: person.id, name: calledApart(person), words: memberOption(person) }))) : null),
      group(t('filterStatus'), option('complete', 'yes', el('span', { text: t('statusComplete') })), option('complete', 'no', el('span', { text: t('statusOpen') }))),
      group(t('filterDue'), filterChoices.due.map(value => option('due', value, dueIcon(value),
        el('span', { text: t({ none: 'datesNone', overdue: 'overdue', day: 'dueNextDay', week: 'filterDueWeek', month: 'dueNextMonth' }[value]) })))),
      group(t('labels'), option('labels', 'none', el('span', { text: t('filterNoLabels') })),
        labelFirst.map(label => option('labels', label.id, chip(label))),
        labelRest.length ? selectOf('labels', labelRest.map(label => ({ value: label.id, name: labelText(label), words: [chip(label)] }))) : null),
      group(t('filterActive'), filterChoices.active.map(value => option('active', value, el('span', { text: t({ week: 'activeWeek', twoWeeks: 'filterActiveTwoWeeks', fourWeeks: 'filterActiveFourWeeks', stale: 'filterStale' }[value]) })))),
      el('div', { class: 'filter-match' }, el('label', { for: 'filter-match', text: t('filterMatch') }), match),
      el('label', { class: 'filter-option filter-collapse' }, el('input', { type: 'checkbox', id: 'filter-collapse', checked: held.filter.collapse,
        onchange: event => apply({ ...copy(), collapse: event.target.checked }) }), el('span', { text: t('filterCollapseLists') })),
      summary));
}
/** The panel's boxes as the filter is now, the keyword's too unless it is being typed. */
function syncPanel() {
  for (const box of panel.querySelectorAll('input[data-part]')) box.checked = held.filter[box.dataset.part].includes(box.dataset.value);
  for (const part of ['members', 'labels']) {
    const select = panel.querySelector(`#filter-select-${part}`);
    if (!select) continue;
    const words = selectWords(part, panel.querySelectorAll(`input[data-select="${part}"]:checked`).length);
    select.textContent = words;
    select.setAttribute('aria-label', words);
  }
  const collapse = panel.querySelector('#filter-collapse');
  if (collapse) collapse.checked = held.filter.collapse;
  const match = panel.querySelector('#filter-match');
  if (match) match.value = held.filter.exact ? 'exact' : 'any';
  const keyword = panel.querySelector('#filter-keyword');
  if (keyword && document.activeElement !== keyword) keyword.value = held.filter.keyword;
  const summary = panel.querySelector('.filter-summary');
  if (summary) {
    summary.hidden = !filterOn(held.filter);
    const cards = held.board?.lists.flatMap(list => list.cards) ?? [];
    summary.querySelector('.filter-summary-count').textContent = tn(cards.filter(shown).length, 'filterCardsMatch', String(cards.filter(shown).length));
  }
}

/** Puts the panel under its button as Trello does: its start edge on the button's, 8 px under it, inside the window (#2353). */
function placePanel() {
  const at = button.getBoundingClientRect();
  const width = panel.offsetWidth, vw = document.documentElement.clientWidth, vh = innerHeight;
  let left = at.left;
  left = Math.min(Math.max(4, left), vw - width - 4);
  // Trello's stick: the panel hangs 8 px under its button and gives the rest of the window to its scrolling body.
  const top = at.bottom + 8, avail = vh - top - 4;
  panel.style.maxHeight = '';
  if (avail < 240) panel.style.top = `${Math.max(4, vh - 4 - panel.offsetHeight)}px`;
  else { panel.style.maxHeight = `${avail}px`; panel.style.top = `${top}px`; }
  panel.style.left = `${left}px`;
}
/** Opens the filter, its keyword box with the focus (F). */
export function openFilter() {
  panelOpen = true;
  drawPanel();
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  placePanel();
  panel.querySelector('#filter-keyword').focus();
}
export function closeFilter(focus = true) {
  if (!panelOpen) return;
  panelOpen = false;
  openSelect = null;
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
/** Every option of the filter cleared (X), the Collapse lists choice too (#1866). */
export function clearFilter() {
  if (!filterOn(held.filter) && !held.filter.collapse) return;
  openSelect = null;
  apply({ ...noFilter(), exact: held.filter.exact }, t('filterCleared'));
  if (panelOpen) drawPanel();
}

/** What this area sets going once every area of the page is read: its button, its panel and its banner. */
export function start() {
  // Trello puts the filter after the board's people, before its visibility and Share (#2353).
  const members = tools.querySelector('#board-members');
  if (members) members.after(holder); else tools.prepend(holder);
  holder.after(panel);
  boardPage.querySelector('.board-head').after(banner);
  addEventListener('resize', () => { if (panelOpen) placePanel(); });
  // Drawn with the board's head, each time the board is drawn. An open panel keeps the field being typed in, and its
  // summary follows the cards a due-date or activity filter has changed (#2460).
  heads.push(() => {
    drawState();
    if (!panelOpen) return;
    // A panel opened before the board was read is drawn again with its people and labels, keeping the field it had (#2460).
    if (!panelHadBoard && held.board) {
      const at = panel.contains(document.activeElement) ? document.activeElement : null;
      const keep = at ? { id: at.id, start: at.selectionStart, end: at.selectionEnd } : null;
      drawPanel();
      const again = keep?.id ? panel.querySelector(`#${keep.id}`) : null;
      again?.focus();
      if (again && keep.start != null) again.setSelectionRange(keep.start, keep.end);
    } else if (panel.contains(document.activeElement)) syncPanel(); else drawPanel();
    // The board's head was drawn again, and its button may have moved with it: the panel stays under the button (#2460).
    placePanel();
  });
  drawState();
  // Back and forward reach an address with its own filter.
  addEventListener('popstate', () => {
    const was = filterValue(held.filter), now = filterOf(new URLSearchParams(location.search).get('filter'));
    if (filterValue(now) !== was) { forgetFilterOpened(); openSelect = null; held.filter = now; if (held.board) draw(); else drawState(); if (panelOpen) drawPanel(); }
  });
  document.addEventListener('pointerdown', event => {
    if (openSelect && !event.target.closest('.filter-select')) closeSelect(false);
    if (panelOpen && !event.target.closest('.filter-panel, .filter-button')) closeFilter(false);
  });
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (openSelect) closeSelect(true, true); else closeFilter();
  });
}
