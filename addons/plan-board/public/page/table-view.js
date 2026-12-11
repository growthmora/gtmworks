import { canChange, el, locale, say, t } from './shared.js';
import { draw, toggleComplete } from './lists.js';
import { idle } from './board.js';
import { cardOf, initials, openCard, personOf } from './card.js';
import { moveCardTo } from './drag.js';
import { shown } from './filter.js';
import { chip, datesBadge } from './front-parts.js';
import { fieldsShown } from './custom-fields.js';
import { valueWords } from './activity-words.js';
import { roleOf } from '../card-role.mjs';
import { held } from './state.js';

// The Table view (#1387, spec #1365 story 69): a row per open Plan card of the board the filter shows (#1390), in the
// board's order (its lists in theirs, each list's cards in theirs), with its card, list, labels, members, due date and
// each Custom Field while the board has them on. A column of the card, list or due date sorts the rows up or down, and
// Board order puts them back. In the board's order a Member moves a row by dragging it or with the arrow keys on its
// handle: the card moves on the board as it does when dragged there, within its list or into the list of the rows it
// lands among. A Member marks a card complete from its row, and its name opens it.
/** The column the rows are sorted by, and whether down (Z to A, the latest first); null in the board's order. */
Object.assign(held, { tableSort: null });

/** What a mirror shows (#1379), as its front reads it: its card, or that it is hidden; null for any other card. */
const mirrorOf = card => card.mirrorOf ? card.mirror ?? { hidden: true } : null;
/** A card's name as its row says it: a mirror's card's, a separator's word, or its own. */
const nameOf = card => mirrorOf(card) ? (mirrorOf(card).hidden ? t('mirrorHidden') : mirrorOf(card).name)
  : roleOf(card.name, location.origin)?.role === 'separator' ? t('separatorCard') : card.name;
/** The due date a row shows and sorts by: a mirror's card's, or its own. */
const dueOf = card => mirrorOf(card) ? mirrorOf(card).due ?? null : card.due;
const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
/** The rows of the board's open cards the filter shows (#1390), in the board's order. */
const rowsOf = () => held.board.lists.flatMap((list, at) => list.cards.flatMap((card, index) => shown(card) ? [{ card, list, at, index }] : []));
const boardOrder = (one, other) => one.at - other.at || one.index - other.index;
/** Each sortable column, compared up; a card with no due date is last whichever way the dates are sorted. */
const sorts = {
  name: (one, other) => collator.compare(nameOf(one.card), nameOf(other.card)),
  list: (one, other) => one.at - other.at,
  due: (one, other) => Date.parse(dueOf(one.card)) - Date.parse(dueOf(other.card)),
};
function sorted(rows) {
  const sort = held.tableSort;
  if (!sort) return rows;
  const sign = sort.descending ? -1 : 1;
  if (sort.column === 'due') {
    const dated = rows.filter(row => dueOf(row.card)), undated = rows.filter(row => !dueOf(row.card));
    return [...dated.sort((one, other) => sign * sorts.due(one, other) || boardOrder(one, other)), ...undated];
  }
  return [...rows].sort((one, other) => sign * sorts[sort.column](one, other) || boardOrder(one, other));
}
/** Sorted by a column: up, then down, each press. */
function sortBy(column) {
  held.tableSort = held.tableSort?.column === column && !held.tableSort.descending ? { column, descending: true } : { column, descending: false };
  draw();
}

/**
 * A card let go between the rows `beforeId` and `afterId` of the board's order, as they were drawn: into the list of the
 * row before it (or, above them all, of the row after it).
 */
function moveRow(card, beforeId, afterId) {
  const target = held.board.lists.find(list => list.cards.some(one => one.id === (beforeId ?? afterId)));
  if (!target) return;
  const others = target.cards.filter(one => one !== card);
  // With the board's filter on (#1390) the rows are some of the list's cards: as a card dropped on the board (drag.js),
  // it lands right after the row drawn before it, or right before the one drawn after it, at the list's end if neither.
  const drawnBefore = others.find(one => one.id === beforeId), drawnAfter = others.find(one => one.id === afterId);
  const index = drawnBefore ? others.indexOf(drawnBefore) + 1 : drawnAfter ? others.indexOf(drawnAfter) : others.length;
  if (moveCardTo(card, target, index)) say(t('rowMoved', nameOf(card), target.name, String(index + 1)));
}
/**
 * A row moved one step up or down with the keyboard: past its neighbour in its list, or, from the top or the end of its
 * list, to the end of the list before or the top of the list after, an empty one too.
 */
function stepRow(card, by) {
  const lists = held.board.lists, from = lists.find(list => list.cards.includes(card));
  // The rows drawn for its list: with the filter on (#1390), its cards it shows.
  const rows = from.cards.filter(shown), beside = rows[rows.indexOf(card) + by];
  const target = beside ? from : lists[lists.indexOf(from) + (by < 0 ? -1 : 1)];
  if (!target) return;
  const others = target.cards.filter(one => one !== card);
  // It lands right before or after the row it passes, the cards the filter hides left where they are.
  const place = !beside ? (by < 0 ? others.length : 0) : others.indexOf(beside) + (by < 0 ? 0 : 1);
  if (moveCardTo(card, target, place)) say(t('rowMoved', nameOf(card), target.name, String(place + 1)));
}
/** A row dragged by its handle: carried under the pointer among the rows, and moved where it is let go. */
function dragRow(event, card, row) {
  // Another finger carrying something owns the drag (#1397): this press moves nothing.
  if (event.button !== 0 || held.dragging) return;
  event.preventDefault();
  const body = row.parentElement;
  const startY = event.clientY, from = [...body.children].indexOf(row);
  let moving = false;
  const follow = moved => {
    if (moved.pointerId !== event.pointerId || (!moving && Math.abs(moved.clientY - startY) < 4)) return;
    if (!moving) {
      // Another finger's drag began after this press: it owns the drag, and this one carries nothing.
      if (held.dragging) { stopFollowing(); return; }
      moving = true;
      held.dragging = true;
    }
    row.classList.add('is-drag-src');
    const next = [...body.children].find(one => one !== row && one.getBoundingClientRect().top + one.offsetHeight / 2 > moved.clientY);
    if (next) body.insertBefore(row, next); else body.append(row);
  };
  const stopFollowing = () => {
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    stopFollowing();
    if (!moving) return;
    held.dragging = false;
    // Others' changes held while it was dragged, once the move is on its way.
    queueMicrotask(idle);
    held.dragged = true;
    setTimeout(() => { held.dragged = false; });
    // Let go where it was taken from, it stays in its list.
    const to = [...body.children].indexOf(row);
    if (ended.type === 'pointercancel' || to === from) { draw(); return; }
    // The rows drawn beside it where it was let go: the place is theirs, not an index of rows the filter may have
    // narrowed while it was carried (#1889).
    moveRow(card, row.previousElementSibling?.dataset.row, row.nextElementSibling?.dataset.row);
  };
  window.addEventListener('pointermove', follow);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** The board as a table. */
export function drawTable() {
  const rows = sorted(rowsOf());
  if (!rows.length) return el('p', { class: 'empty table-empty', text: t('tableEmpty') });
  const fields = fieldsShown();
  const sort = held.tableSort;
  const movable = canChange && !sort;
  const head = (column, word) => el('th', { scope: 'col', 'aria-sort': sort?.column === column ? (sort.descending ? 'descending' : 'ascending') : undefined },
    el('button', { type: 'button', class: 'sort-button', 'data-key': `sort-${column}`, title: t('sortByColumn', t(word)), onclick: () => sortBy(column) },
      t(word), el('span', { class: 'sort-mark', 'aria-hidden': 'true', text: sort?.column === column ? (sort.descending ? ' ↓' : ' ↑') : '' })));
  const table = el('table', { class: 'board-table', id: 'board-table' },
    el('caption', { class: 'visually-hidden', text: t('tableCaption') }),
    el('thead', {}, el('tr', {},
      movable && el('td', { class: 'row-handle-cell' }),
      head('name', 'columnCard'), head('list', 'list'),
      el('th', { scope: 'col', text: t('labels') }), el('th', { scope: 'col', text: t('members') }),
      head('due', 'dueDate'),
      fields.map(field => el('th', { scope: 'col' }, el('bdi', { text: field.name }))))),
    el('tbody', {}, rows.map(({ card, list }) => drawRow(card, list, fields, movable))));
  return el('div', { class: 'table-view' },
    sort && el('p', { class: 'table-tools' }, el('button', { type: 'button', 'data-key': 'board-order', text: t('boardOrder'), onclick: () => { held.tableSort = null; draw(); } })),
    el('div', { class: 'table-scroll' }, table));
}

function drawRow(card, list, fields, movable) {
  const name = nameOf(card);
  // A saved card is moved, a mirror too, as on the board; only a card of its own is marked complete.
  const saved = !card.id.startsWith('pending-'), mine = !card.mirrorOf && saved;
  const shown = mirrorOf(card);
  const complete = !shown && card.complete;
  const labels = shown ? shown.labels ?? [] : held.board.labels.filter(label => card.labels?.includes(label.id));
  const row = el('tr', { class: complete ? 'complete' : undefined, 'data-row': card.id },
    movable && el('td', { class: 'row-handle-cell' }, saved && el('button', { type: 'button', class: 'row-handle', 'data-key': `move-${card.id}`,
      'aria-label': t('moveRow', name), title: t('moveRowHint'), text: '⋮⋮',
      onpointerdown: event => dragRow(event, card, row),
      onkeydown: event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        stepRow(card, event.key === 'ArrowUp' ? -1 : 1);
      } })),
    el('th', { scope: 'row' }, el('span', { class: 'row-card' },
      !card.mirrorOf && canChange && el('input', { type: 'checkbox', class: 'row-complete', 'data-key': `complete-${card.id}`, checked: complete, disabled: !mine,
        'aria-label': t('markComplete', name), onchange: () => toggleComplete(card) }),
      el('button', { type: 'button', class: 'row-name', 'data-key': `open-${card.id}`, dir: 'auto', text: name, disabled: shown?.hidden,
        onclick: () => { if (!held.dragged) open(card); } }))),
    el('td', {}, el('bdi', { text: list.name })),
    el('td', {}, labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, labels.map(label => el('li', {}, chip(label)))) : null),
    el('td', {}, card.members?.length ? el('ul', { class: 'faces row-faces', 'aria-label': t('members') }, card.members.map(id => {
      const person = personOf(id);
      return el('li', {}, el('span', { class: 'face small', role: 'img', title: person.name, 'aria-label': person.name, 'data-initials': initials(person.name) }));
    })) : null),
    el('td', { class: 'row-due' }, dueOf(card) || card.start ? datesBadge({ start: shown ? null : card.start, due: dueOf(card), complete: shown ? shown.complete : card.complete }) : null),
    fields.map(field => {
      const value = card.fields?.[field.id];
      if (value === undefined) return el('td', {});
      if (field.kind === 'checkbox') return el('td', { class: 'row-field' }, el('span', { role: 'img', 'aria-label': t('fieldTicked', field.name), text: '✓' }));
      return el('td', { class: 'row-field' }, el('bdi', { text: valueWords(field, value, { short: true }) }));
    }));
  return row;
}
/** A card opened from its row; a mirror's, the card it shows: on this board in place, on another as its page (lists.js). */
function open(card) {
  if (!card.mirrorOf) return openCard(card.id);
  const shown = mirrorOf(card);
  if (shown.hidden) return;
  if (cardOf(shown.id)) openCard(shown.id); else location.assign(new URL(`c/${shown.id}`, document.baseURI));
}
