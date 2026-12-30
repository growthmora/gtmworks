import { canChange, canvas, el, locale, say, t } from './shared.js';
import { idle, write } from './board.js';
import { draw, toggleComplete, warnPast } from './lists.js';
import { saved } from './changes.js';
import { cardOf, initials, openCard, personOf } from './card.js';
import { openCell } from './table-cells.js';
import { addList } from './list-menu.js';
import { moveCardTo } from './drag.js';
import { shown } from './filter.js';
import { chip, datesBadge } from './front-parts.js';
import { fieldsShown } from './custom-fields.js';
import { roleOf } from '../card-role.mjs';
import { focusNext, viewClose, viewFab, viewIcon } from './views.js';
import { day, labelText, valueWords, when } from './activity-words.js';
import { held } from './state.js';
import { compareNames } from '../folded.mjs';

// The Table view (#1387, spec #1365 story 69; Trello's look from spec #2350): a row per open Plan card of the board the
// filter shows (#1390), in the board's order (its lists in theirs, each list's cards in theirs), with its card, list,
// labels, members, due date and each Custom Field while the board has them on. A column of the card, list, labels,
// members or due date sorts the rows up or down, and Board order puts them back. In the board's order a Member moves a
// row by dragging it or with the arrow keys on its handle: the card moves on the board as it does when dragged there,
// within its list or into the list of the rows it lands among. A Member marks a card complete from its row, opens it by
// its name, and adds a card from the Add row at the table's foot. The screen is Trello's: its panel, header, cells and
// floating Add and close. A Member changes a card from its row's cells: its List, Labels, Members and Due date each open a
// popover under the cell (#2453, table-cells.js), the card's own labels, members and Dates popovers, and the board's lists to
// put it at the end of one; the Add menu offers a Card, the Add row, and a List, made at the board's end.
/** The column the rows are sorted by, and whether down (Z to A, the latest first); null in the board's order. */
Object.assign(held, { tableSort: null, tableAdding: null, tableMenu: false, tableAddList: null, tableDraft: '', tableListDraft: '' });

/** What a mirror shows (#1379), as its front reads it: its card, or that it is hidden; null for any other card. */
const mirrorOf = card => card.mirrorOf ? card.mirror ?? { hidden: true } : null;
/** A card's name as its row says it: a mirror's card's, a separator's word, or its own. */
const nameOf = card => mirrorOf(card) ? (mirrorOf(card).hidden ? t('mirrorHidden') : mirrorOf(card).name)
  : roleOf(card.name, location.origin)?.role === 'separator' ? t('separatorCard') : card.name;
/** The due date a row shows and sorts by: a mirror's card's, or its own. */
const dueOf = card => mirrorOf(card) ? mirrorOf(card).due ?? null : card.due;
/** The labels a row shows and sorts by: a mirror's card's, or the board's own of its card. */
const labelsOf = card => { const shown = mirrorOf(card); return shown ? shown.labels ?? [] : held.board.labels.filter(label => card.labels?.includes(label.id)); };
/** The members a row shows and sorts by: a mirror's card's, or its own. */
const membersOf = card => mirrorOf(card) ? mirrorOf(card).members ?? [] : card.members ?? [];
/** The rows of the board's open cards the filter shows (#1390), in the board's order. */
const rowsOf = () => held.board.lists.flatMap((list, at) => list.cards.flatMap((card, index) => shown(card) ? [{ card, list, at, index }] : []));
/** The first label of a row by its name, and its first member's: null when it has none, so those rows go last. */
const firstLabel = row => labelsOf(row.card)[0]?.name ?? null;
const firstMember = row => { const id = membersOf(row.card)[0]; return id ? personOf(id).name : null; };
/** Each sortable column's value, compared up; no due date, label or member goes last whichever way the rows are sorted. */
const sorts = {
  name: row => nameOf(row.card),
  list: row => row.at,
  labels: row => firstLabel(row),
  members: row => firstMember(row),
  due: row => dueOf(row.card) ? Date.parse(dueOf(row.card)) : null,
};
function sorted(rows) {
  const sort = held.tableSort;
  if (!sort) return rows;
  const sign = sort.descending ? -1 : 1;
  const value = sorts[sort.column];
  const held_rows = rows.map((row, index) => ({ row, index, value: value(row) }));
  const present = held_rows.filter(one => one.value !== null && one.value !== undefined);
  const missing = held_rows.filter(one => one.value === null || one.value === undefined);
  const compare = typeof present[0]?.value === 'number' ? (one, other) => one.value - other.value : (one, other) => compareNames(one.value, other.value);
  return [...present.sort((one, other) => sign * compare(one, other) || one.index - other.index).map(one => one.row), ...missing.map(one => one.row)];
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
/** A card put at the end of a list by its row's List cell: as it moves on the board, with its undo and its refusal (moveCardTo). */
function moveRowToEnd(id, target) {
  // The card as the board has it now: a board read again while the popover was open has new objects in place of the old.
  const card = cardOf(id)?.card, from = card && held.board.lists.find(list => list.cards.includes(card));
  if (!from || !held.board.lists.includes(target)) return;
  const index = target === from ? target.cards.length - 1 : target.cards.length;
  if (moveCardTo(card, target, index)) say(t('rowMoved', nameOf(card), target.name, String(index + 1)));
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

/** A card added from the Add row: at the end of the list chosen, with no dates; the row stays open for the next. */
function addFromRow(name) {
  const list = held.board.lists.find(one => one.id === held.tableAddList) ?? held.board.lists[0];
  if (!list) return;
  held.tableAddList = list.id;
  const card = { id: `pending-${++held.pending}`, list: list.id, name, start: null, due: null, complete: false, repeat: null, reminder: null, description: '', members: [], labels: [],
    checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [], fields: {}, comments: 0 };
  list.cards.push(card);
  warnPast(list);
  // The draft is the card submitted; a card typed while its save waits stays in the input the redraw makes.
  held.tableDraft = '';
  focusNext('table-add-name');
  draw();
  write('POST', () => `lists/${list.id}/cards`, { name, at: 'end' }).then(made => {
    if (made) { saved(card, made, 'card'); if (!held.dragging) draw(); }
  });
}
/** The Add row of a Card: a card's name, its list, Add and Cancel, as Trello's add row in the table. */
function addCardRow(columns) {
  const name = el('input', { type: 'text', class: 'table-add-name', 'data-key': 'table-add-name', dir: 'auto', maxlength: '16384', placeholder: t('enterCardName'), 'aria-label': t('cardName'), value: held.tableDraft });
  name.addEventListener('input', () => { held.tableDraft = name.value; });
  const list = el('select', { 'aria-label': t('list'), 'data-key': 'table-add-list', onchange: event => { held.tableAddList = event.target.value; } },
    held.board.lists.map(one => el('option', { value: one.id, selected: one.id === held.tableAddList, dir: 'auto', text: one.name })));
  const close = () => { held.tableAdding = null; held.tableDraft = ''; focusNext('table-add'); draw(); };
  const add = () => {
    const typed = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!typed) { name.focus(); return; }
    addFromRow(typed);
  };
  name.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  return el('tr', { class: 'table-add-row' }, el('td'), el('td', { colspan: String(columns) },
    el('form', { class: 'table-add-form', onsubmit: event => { event.preventDefault(); add(); } }, name, list,
      el('button', { type: 'submit', class: 'view-button-ob primary', text: t('addCardButton') }),
      el('button', { type: 'button', class: 'view-close inline', 'aria-label': t('cancel'), title: t('cancel'), onclick: close }, viewIcon('close')))));
}
/** The Add row of a List (#2453): a list's name, Add list and Cancel; the list is made at the board's end, and the row stays open for the next. */
function addListRow(columns) {
  const name = el('input', { type: 'text', class: 'table-add-name', 'data-key': 'table-list-name', dir: 'auto', maxlength: '512', placeholder: t('enterListName'), 'aria-label': t('listName'), value: held.tableListDraft });
  name.addEventListener('input', () => { held.tableListDraft = name.value; });
  const close = () => { held.tableAdding = null; held.tableListDraft = ''; focusNext('table-add'); draw(); };
  const add = () => {
    const typed = name.value.trim();
    if (!typed) { name.focus(); return; }
    held.tableListDraft = '';
    // Said once the store has made it: a list refused is told by the write itself.
    addList(typed).then(made => { if (made) say(t('listAdded', typed)); });
    focusNext('table-list-name');
    draw();
  };
  name.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  return el('tr', { class: 'table-add-row' }, el('td'), el('td', { colspan: String(columns) },
    el('form', { class: 'table-add-form', onsubmit: event => { event.preventDefault(); add(); } }, name,
      el('button', { type: 'submit', class: 'view-button-ob primary', text: t('addListButton') }),
      el('button', { type: 'button', class: 'view-close inline', 'aria-label': t('cancel'), title: t('cancel'), onclick: close }, viewIcon('close')))));
}

/**
 * The floating Add and its menu (#2453), as Trello's Add menu of the table: a Card, which opens the Add row of a card, and a List,
 * which opens the Add row of a list (a board with no list offers the List alone).
 */
function addMenu() {
  const open = held.tableMenu;
  const pick = kind => { held.tableMenu = false; held.tableAdding = kind; focusNext(kind === 'card' ? 'table-add-name' : 'table-list-name'); draw(); };
  const fab = viewFab(t('viewAdd'), () => { held.tableMenu = !held.tableMenu; focusNext(held.tableMenu ? 'table-add-first' : 'table-add'); draw(); }, 'table-add');
  fab.setAttribute('aria-haspopup', 'menu');
  fab.setAttribute('aria-expanded', String(open));
  const kinds = [...held.board.lists.length ? [['card', 'card', 'columnCard']] : [], ['list', 'list', 'list']];
  const menu = open ? el('div', { class: 'views-menu table-add-menu', role: 'menu', 'aria-label': t('viewAdd') },
    kinds.map(([kind, icon, word], at) => el('button', { type: 'button', role: 'menuitem', class: 'views-item', 'data-key': at ? `table-add-${kind}` : 'table-add-first', 'data-add': kind,
      onclick: () => pick(kind) }, viewIcon(icon), el('span', { class: 'fill', text: t(word) })))) : null;
  return el('span', { class: 'table-add-place', onkeydown: event => {
    if (!open) return;
    const items = [...event.currentTarget.querySelectorAll('[role="menuitem"]')], at = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); held.tableMenu = false; focusNext('table-add'); draw(); }
    else if (at >= 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  } }, fab, menu);
}
/** A press outside the Add menu puts it away, without drawing the table again: the control pressed still gets its click. */
document.addEventListener('pointerdown', event => {
  if (!held.tableMenu || event.target.closest?.('.table-add-place')) return;
  held.tableMenu = false;
  const place = canvas.querySelector('.table-add-place');
  place?.querySelector('.table-add-menu')?.remove();
  place?.querySelector('.view-fab')?.setAttribute('aria-expanded', 'false');
});
/** The Table left for another view: its Add menu is put away. */
export function leaveTable() { held.tableMenu = false; }

/** The board as a table. */
export function drawTable() {
  const rows = sorted(rowsOf());
  const fields = fieldsShown();
  const sort = held.tableSort;
  const movable = canChange && !sort;
  const adding = canChange ? held.tableAdding : null;
  if (!held.tableAddList || !held.board.lists.some(one => one.id === held.tableAddList)) held.tableAddList = held.board.lists[0]?.id ?? null;
  const columns = 5 + fields.length;
  const head = (column, word) => el('th', { scope: 'col', 'aria-sort': sort?.column === column ? (sort.descending ? 'descending' : 'ascending') : 'none' },
    el('button', { type: 'button', class: 'table-th', 'data-key': `sort-${column}`, title: t('sortByColumn', t(word)), onclick: () => sortBy(column) },
      t(word), sort?.column === column ? viewIcon(sort.descending ? 'chevronUp' : 'chevronDown', 'th-arrow') : null));
  const table = rows.length || adding ? el('table', { class: 'board-table', id: 'board-table' },
    el('caption', { class: 'visually-hidden', text: t('tableCaption') }),
    el('colgroup', {}, el('col', { class: 'c-handle' }), el('col', { class: 'c-card' }), el('col', { class: 'c-list' }), el('col', { class: 'c-label' }), el('col', { class: 'c-member' }), el('col', { class: 'c-due' }),
      fields.map(() => el('col', { class: 'c-field' }))),
    el('thead', {}, el('tr', {},
      el('td', { class: 'row-handle-cell' }, el('span', { class: 'visually-hidden', text: t('moveRowHint') })),
      head('name', 'columnCard'), head('list', 'list'), head('labels', 'labels'), head('members', 'members'), head('due', 'dueDate'),
      fields.map(field => el('th', { scope: 'col' }, el('bdi', { text: field.name }))))),
    el('tbody', {}, rows.map(({ card, list }) => drawRow(card, list, fields, movable)), adding ? (adding === 'list' ? addListRow(columns) : addCardRow(columns)) : null)) : null;
  return el('div', { class: 'table-view' },
    viewClose(),
    table ? el('div', { class: 'table-scroll' }, table) : el('p', { class: 'empty table-empty', text: t('tableEmpty') }),
    el('div', { class: 'table-tools' },
      sort ? el('button', { type: 'button', class: 'view-button-ob', text: t('boardOrder'), onclick: () => { held.tableSort = null; draw(); } }) : null,
      canChange && !adding ? addMenu() : null));
}

function drawRow(card, list, fields, movable) {
  const name = nameOf(card);
  // A saved card is moved, a mirror too, as on the board; only a card of its own is marked complete.
  const onStore = !card.id.startsWith('pending-'), mine = !card.mirrorOf && onStore;
  const shown = mirrorOf(card);
  const complete = !shown && card.complete;
  const labels = labelsOf(card), members = membersOf(card), due = dueOf(card);
  const empty = () => el('span', { class: 'empty-dot', role: 'img', 'aria-label': t('emptyCell'), text: '·' });
  // A Member changes a saved card from its row's cells (#2453): a button that opens the cell's popover (table-cells.js). Its List
  // is a mirror's too, which moves as on the board; its Labels, Members and Due date are of the cards of their own. A Viewer, or a
  // card not yet saved, has the cell as it is drawn.
  const cell = (kind, popover, word, said, classes, content) => {
    if (!canChange || !onStore || (kind !== 'list' && card.mirrorOf)) return el('td', {}, el('span', { class: classes }, content));
    const key = `cell-${kind}-${card.id}`;
    return el('td', {}, el('button', { type: 'button', class: `${classes} table-cell-button`, 'data-key': key, 'aria-haspopup': 'dialog', 'aria-label': `${t(word, name)}: ${said}`,
      onclick: () => { if (!held.dragged) openCell(card, popover, key, kind === 'list' ? target => moveRowToEnd(card.id, target) : null); } }, content));
  };
  const row = el('tr', { class: complete ? 'complete' : undefined, 'data-row': card.id },
    el('td', { class: 'row-handle-cell' }, movable && onStore && el('button', { type: 'button', class: 'row-handle', 'data-key': `move-${card.id}`,
      'aria-label': t('moveRow', name), title: t('moveRowHint'), onpointerdown: event => dragRow(event, card, row),
      onkeydown: event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        stepRow(card, event.key === 'ArrowUp' ? -1 : 1);
      } }, viewIcon('grip'))),
    el('th', { scope: 'row' }, el('span', { class: 'row-card' },
      !card.mirrorOf && canChange && el('button', { type: 'button', role: 'checkbox', class: 'row-complete', 'data-key': `complete-${card.id}`, 'aria-checked': String(complete), disabled: !mine,
        'aria-label': t('markComplete', name), title: t(complete ? 'markIncomplete' : 'markCompleteShort'), onclick: () => { if (mine) toggleComplete(card); } }, viewIcon(complete ? 'checkCircle' : 'circle')),
      el('button', { type: 'button', class: 'row-name', 'data-key': `open-${card.id}`, dir: 'auto', text: name, disabled: shown?.hidden,
        onclick: () => { if (!held.dragged) open(card); } }),
      card.number && !card.mirrorOf ? el('span', { class: 'card-number', text: `#${card.number}` }) : null)),
    cell('list', 'rowList', 'cellList', list.name, 'table-cell', el('bdi', { text: list.name })),
    cell('labels', 'labels', 'cellLabels', labels.length ? labels.map(labelText).join(', ') : t('emptyCell'), 'table-cell labels-cell', labels.length ? labels.map(label => chip(label)) : empty()),
    cell('members', 'members', 'cellMembers', members.length ? members.map(id => personOf(id).name).join(', ') : t('emptyCell'), 'table-cell faces row-faces', members.length ? members.map(id => {
      const person = personOf(id);
      return el('span', { class: 'face small', role: 'img', title: person.name, 'aria-label': person.name, 'data-initials': initials(person.name) });
    }) : empty()),
    cell('due', 'dates', 'cellDue', due ? when(due) : card.start ? day(card.start) : t('emptyCell'), 'table-cell due-cell',
      due || card.start ? datesBadge({ start: shown ? null : card.start, due, complete: shown ? shown.complete : card.complete }) : empty()),
    fields.map(field => {
      const value = card.fields?.[field.id];
      if (value === undefined) return el('td', {}, el('span', { class: 'table-cell' }, empty()));
      if (field.kind === 'checkbox') return el('td', { class: 'row-field' }, el('span', { class: 'table-cell', role: 'img', 'aria-label': t('fieldTicked', field.name), text: '✓' }));
      return el('td', { class: 'row-field' }, el('span', { class: 'table-cell' }, el('bdi', { text: valueWords(field, value, { short: true }) })));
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
