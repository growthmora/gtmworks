import { api, between, colourOf, colourWords, el, failedWith, locale, placedAmong, say, t } from './shared.js';
import { datesBadge } from './front-parts.js';
import { icon } from './plan-icons.js';
import { nameOf, sourcesRing, startMore } from './inbox.js';
import { held as page } from './state.js';
import { readPlanner } from './planner.js';
import { hold, reading as busyWhile, region } from './settled.js';

// The Drawer (#1394, spec #1365 story 83; #2359 draws it as Trello's Inbox): the person's own private place for Plan cards
// that have no board yet, a panel of the split screen (split.js). A card is added from the "Add a card" composer, Enter
// adding it and keeping the composer open for the next; the cards are filtered by a word of their name or of a label's and
// by whether they have a due date, from the filter popover; and a card is moved to a board and a list the person may
// change, at the top or the bottom of the list. A card's name opens it at its own address, as any Plan card opens. Its
// owner alone sees it (store/drawer.mjs). Its "More" menu (email to the Drawer, archived cards, a web page) and the empty
// Drawer's sources are inbox.js's (#2596). A card is also dragged (#2597): onto a list of the board beside the panel, which
// moves it there as the move form does, or onto a day of the Planner, which gives it that due date; a move the store
// refuses leaves it where it was. The move form stays the way to move it with the keyboard or a screen reader.

/** The Drawer as last read: its list, its cards and its labels. */
let held = null;
let panel = null;
/** The card whose move form is open, and the filter typed. */
let moving = null;
const filter = { keyword: '', due: new Set() };
/** Whether the composer is open, whether the filter popover is, and its button. */
let composing = false, filtering = false, filterButton = null, filterBox = null;
/** What the composer holds: kept while it is closed or its textarea is drawn again, and put back after a failed add. */
let draft = '';
/** The read a change of the Drawer asked for, and whether one waits for a move form to close. */
let changed = null, afterMove = false;
/** The boards a card may be moved to, read when a move form opens. */
let boards = null;
/** The read of the Drawer under way, which a card typed before the first read lands waits for. */
let reading = null, reads = 0;

// A label as the board draws it: its colour, and its name or, unnamed, its colour's words for a screen reader.
const labelName = id => held.labels.find(label => label.id === id)?.name ?? '';
const matches = card => {
  const words = filter.keyword.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const said = [nameOf(card) ?? '', ...card.labels.map(labelName)].join(' ').toLocaleLowerCase();
  if (!words.every(word => said.includes(word))) return false;
  return !filter.due.size || filter.due.has(card.due ? 'has' : 'none');
};

/** The Drawer read again and drawn. */
export function readDrawer() {
  // Only the last read asked for is drawn: one that set out earlier and comes back later is not drawn over it.
  // The panel is busy while it is open (#2890).
  const mine = ++reads, done = hold('drawer');
  reading = (async () => {
    try { const read = await api('GET', 'me/drawer'); if (mine === reads) { held = read; draw(); } }
    catch (error) { if (mine === reads) { panel.querySelector('.drawer-cards').replaceChildren(el('p', { class: 'empty', text: t('loadFailed') })); say(failedWith(error)); } }
    finally { done(); }
  })();
  return reading;
}

/**
 * The Drawer read again after a change of its board beside its panel: one act's changes are read once, and a move form
 * open is kept as it is until it closes, so its chosen board, list and place are not drawn away (#1815).
 */
export function drawerChanged() {
  if (!panel || panel.hidden) return;
  if (moving) { afterMove = true; return; }
  if (changed) return;
  changed = setTimeout(() => {
    changed = null;
    if (moving) { afterMove = true; return; }
    readDrawer();
  }, 200);
}
/** A move form closed: the Drawer read again if a change waited for it. */
function moveClosed() {
  if (!afterMove) return;
  afterMove = false;
  drawerChanged();
}

function draw() {
  const shown = held.cards.filter(matches);
  const count = panel.querySelector('.drawer-shown');
  count.textContent = filter.keyword.trim() || filter.due.size ? t('drawerShown', String(shown.length), String(held.cards.length)) : '';
  panel.querySelector('.drawer-cards').replaceChildren(!held.cards.length ? emptyState()
    : !shown.length ? el('p', { class: 'empty', text: t('drawerNoMatch') })
      : el('ul', { class: 'drawer-list', 'aria-label': t('drawerTitle') }, shown.map(drawCard)));
}

/** The empty Drawer: its title and purpose, and the ways to put a card in it (inbox.js sourcesRing, #2596). */
function emptyState() {
  return el('div', { class: 'drawer-empty' }, el('h3', { text: t('drawerEmpty') }), el('p', { text: t('drawerSaid') }), sourcesRing());
}

/** A label as a card front's bar: its colour, named for a screen reader when it has a name. */
function labelBar(label) {
  const colour = colourOf(label.colour);
  return el('li', {}, el('span', { class: `label-bar pattern-${colour.hue}`, role: 'img', title: label.name || undefined,
    'aria-label': label.name || colourWords(label.colour), style: colour ? `--label: ${colour.value}` : undefined }));
}

/** A card front's badge: its icon and, in the words of its own label, what it counts. */
const badge = (label, iconName, count) => el('span', { class: 'badge', role: 'img', 'aria-label': label, title: label },
  icon(iconName), count === undefined ? null : el('span', { 'aria-hidden': 'true', text: String(count) }));

/** A card's front as Trello's Inbox draws it: its labels, its name, its due date, its badges and the pencil to a board. */
function drawCard(card) {
  const labels = card.labels.map(id => held.labels.find(label => label.id === id)).filter(Boolean);
  const due = datesBadge({ start: card.start, due: card.due, complete: card.complete });
  const items = (card.checklists ?? []).flatMap(checklist => checklist.items);
  const done = items.filter(item => item.checked).length;
  const badges = [
    due,
    card.description ? badge(t('hasDescription'), 'lines') : null,
    card.comments > 0 ? badge(t('commentsBadge', String(card.comments)), 'chat', card.comments) : null,
    card.attachments?.length ? badge(t('attachmentsBadge', String(card.attachments.length)), 'clip', card.attachments.length) : null,
    items.length ? badge(t('checklistBadge', String(done), String(items.length)), 'listCheck', `${done}/${items.length}`) : null,
  ].filter(Boolean);
  const name = nameOf(card);
  const item = el('li', { class: 'drawer-card', 'data-card': card.id, onpointerdown: event => carry(event, item, card) },
    labels.length ? el('ul', { class: 'drawer-labels' }, labels.map(labelBar)) : null,
    el('a', { href: `c/${card.id}`, class: 'drawer-card-name', dir: 'auto', draggable: 'false', text: name }),
    badges.length ? el('span', { class: 'drawer-badges' }, badges) : null,
    el('button', { type: 'button', class: 'drawer-card-move', 'aria-label': t('drawerMoveNamed', name), 'aria-expanded': String(moving === card.id), title: t('drawerMove'),
      onclick: () => { moving = moving === card.id ? null : card.id; draw(); if (moving) panel.querySelector(`#drawer-move-board-${card.id}`)?.focus(); else moveClosed(); } }, icon('move')));
  if (moving === card.id) item.append(moveForm(card));
  return item;
}

/**
 * A card carried from the Drawer (#2597), as Trello's Inbox card is: pressed and moved 5 px it is picked up, a copy of it
 * follows the pointer, and the list of the board or the Planner's day under the pointer is ringed. Let go over a list, it
 * is moved there among the list's cards where it was let go; over a day, it is given that date, at its own time of day or
 * at noon. Let go anywhere else, or refused by the store, it stays in the Drawer.
 */
function carry(event, item, card) {
  // A finger's press scrolls the Drawer: the move form is its way to move a card (the board's hold to pick up, touch-drag.js,
  // is the board page's, and the Drawer is drawn on Home too).
  if (event.button !== 0 || event.pointerType === 'touch' || moving || event.target.closest('button, select, input, textarea, form')) return;
  const startX = event.clientX, startY = event.clientY;
  let ghost = null, target = null, offsetX = 0, offsetY = 0;
  const mark = next => {
    if (target === next) return;
    target?.classList.remove('inbox-drop-target');
    target = next;
    target?.classList.add('inbox-drop-target');
  };
  const under = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    return hit?.closest('#board-panel:not([hidden]) #canvas .list[data-list]') ?? hit?.closest('#planner-panel:not([hidden]) .planner-day[data-day]') ?? null;
  };
  const move = moved => {
    if (moved.pointerId !== event.pointerId) return;
    if (!ghost) {
      if (Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) return;
      if (!item.isConnected) { stop(); return; }
      const box = item.getBoundingClientRect();
      offsetX = startX - box.left; offsetY = startY - box.top;
      ghost = item.cloneNode(true);
      ghost.classList.add('drawer-ghost');
      ghost.removeAttribute('data-card');
      ghost.style.width = `${box.width}px`;
      document.body.append(ghost);
      item.classList.add('is-drag-src');
      document.body.classList.add('dragging');
    }
    moved.preventDefault();
    ghost.style.transform = `translate(${moved.clientX - offsetX}px, ${moved.clientY - offsetY}px) rotate(2deg)`;
    mark(under(moved.clientX, moved.clientY));
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('keydown', escape, true);
  };
  // Escape puts the card down where it was picked up, as a cancelled drag does.
  const escape = pressed => { if (pressed.key === 'Escape' && ghost) { pressed.preventDefault(); pressed.stopPropagation(); end({ pointerId: event.pointerId, type: 'pointercancel' }); } };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    stop();
    if (!ghost) return;
    ghost.remove();
    item.classList.remove('is-drag-src');
    document.body.classList.remove('dragging');
    const dropped = target;
    mark(null);
    // The click that ends a drag on the card's name does not also open it; one that never comes is not waited for.
    const swallow = click => { click.preventDefault(); click.stopPropagation(); };
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
    if (ended.type === 'pointercancel' || !dropped) return;
    if (dropped.dataset.list) dropOnList(card, dropped, ended.clientY);
    else dropOnDay(card, dropped.dataset.day);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('keydown', escape, true);
}

/** A card let go over a list of the board beside the Drawer: moved there, between the cards drawn above and below where it was let go. */
async function dropOnList(card, listElement, y) {
  const board = document.getElementById('board')?.dataset.board;
  const list = page.board?.lists.find(one => one.id === listElement.dataset.list);
  if (!board || !list) return;
  const fronts = [...listElement.querySelectorAll('[data-cards] .card[data-card]')];
  const next = fronts.find(front => { const box = front.getBoundingClientRect(); return y < box.top + box.height / 2; });
  const found = next ? list.cards.findIndex(one => one.id === next.dataset.card) : -1;
  const index = found === -1 ? list.cards.length : found;
  // Between its saved neighbours: a card still being added has no position yet and anchors nothing (shared.js neighboursAmong).
  const among = [...list.cards];
  among.splice(index, 0, card);
  try {
    // Made from the Drawer (#3074): a card another tab moved out of it since is refused, not moved from where it is now.
    await api('PATCH', `cards/${card.id}`, { board, list: list.id, position: placedAmong(among, index)(), onBoard: held.board });
    say(t('drawerMoved', nameOf(card), page.board.name ?? ''));
  } catch (error) { say(leftWith(card, error)); }
  await readDrawer();
}
/** What the Drawer says of a change it was refused: a card moved out of it since (409 cardMoved, #3074) is named. */
const leftWith = (card, error) => error?.reason === 'cardMoved' ? t('drawerCardLeft', nameOf(card)) : failedWith(error);

/** A card let go over a day of the Planner: given that due date, at the time of day it was due or at noon. */
async function dropOnDay(card, date) {
  const [year, month, dayOf] = date.split('-').map(Number);
  const due = card.due ? new Date(card.due) : null;
  const at = new Date(year, month - 1, dayOf, due ? due.getHours() : 12, due ? due.getMinutes() : 0);
  try {
    // The due date the Drawer showed goes with the change: the store ignores one made for an occurrence the card has moved
    // on from since (#1881), and answers the card as it is, so a date not taken is told as one not saved.
    // It is the Drawer's card the date goes on (#3074): one moved to a shared board in another tab during the drag is
    // refused (409 cardMoved), its date not set there, and the Drawer says so and reads itself again.
    const made = await api('PATCH', `cards/${card.id}`, { due: card.due ?? null, dates: { start: card.start ?? null, due: at.toISOString(), repeat: card.repeat ?? null,
      reminder: card.reminder ?? null, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }, onBoard: held.board });
    say(made?.due === at.toISOString() ? t('drawerDueSet', nameOf(card), new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(at)) : t('saveFailed'));
  } catch (error) { say(leftWith(card, error)); }
  await Promise.all([readDrawer(), readPlanner()]);
}

/** The form that moves a card to a board, a list and the top or bottom of it. */
function moveForm(card) {
  const boardSelect = el('select', { id: `drawer-move-board-${card.id}`, name: 'board' });
  const listSelect = el('select', { id: `drawer-move-list-${card.id}`, name: 'list' });
  const where = el('select', { id: `drawer-move-at-${card.id}`, name: 'at' },
    el('option', { value: 'top', text: t('drawerMoveTop') }), el('option', { value: 'bottom', text: t('drawerMoveBottom') }));
  const submit = el('button', { type: 'submit', text: t('move') });
  const note = el('p', { class: 'note', role: 'status' });
  let lists = [], asked = 0;
  // The lists of the board chosen last: a board chosen before it whose lists come back later is not drawn over them.
  // Each read of the move form is the Drawer's, busy until it is drawn (#2890).
  const readLists = () => busyWhile('drawer', async () => {
    const mine = ++asked;
    listSelect.replaceChildren();
    lists = [];
    if (!boardSelect.value) return;
    let read;
    try { read = (await api('GET', `boards/${boardSelect.value}`)).lists; }
    catch (error) { if (mine === asked) note.textContent = failedWith(error); return; }
    if (mine !== asked) return;
    lists = read;
    listSelect.replaceChildren(...lists.map(list => el('option', { value: list.id, text: list.name })));
    note.textContent = lists.length ? '' : t('drawerNoLists');
    submit.disabled = !lists.length;
  });
  boardSelect.addEventListener('change', readLists);
  void busyWhile('drawer', async () => {
    // Read each time the form opens: a board made or joined since is one to move to.
    try { boards = (await api('GET', 'boards')).filter(board => !board.closed && (board.role === 'admin' || board.role === 'member')); }
    catch (error) { note.textContent = failedWith(error); return; }
    if (!boards.length) { note.textContent = t('drawerNoBoards'); submit.disabled = true; return; }
    boardSelect.replaceChildren(...boards.map(board => el('option', { value: board.id, text: board.name })));
    await readLists();
  });
  const form = el('form', { class: 'drawer-move', 'aria-label': t('drawerMoveNamed', nameOf(card)), onsubmit: async event => {
    event.preventDefault();
    const list = lists.find(one => one.id === listSelect.value);
    if (!list) return;
    const positions = list.cards.map(one => one.position);
    const position = where.value === 'top' ? between(undefined, positions[0]) : between(positions[positions.length - 1], undefined);
    submit.disabled = true;
    try {
      await api('PATCH', `cards/${card.id}`, { board: boardSelect.value, list: list.id, position, onBoard: held.board });
      moving = null;
      afterMove = false;
      say(t('drawerMoved', nameOf(card), boards.find(board => board.id === boardSelect.value)?.name ?? ''));
      await readDrawer();
      // The composer's textarea if it is open, or the button that opens it: focus always has a place to land.
      (panel.querySelector('.drawer-add textarea') ?? panel.querySelector('.drawer-add button'))?.focus();
    } catch (error) {
      // Moved out of the Drawer in another tab since the form opened (#3074): said, and the Drawer read again without it.
      if (error?.reason === 'cardMoved') {
        moving = null; afterMove = false; say(leftWith(card, error)); await readDrawer();
        // The form went with the read: focus lost with it lands as on success, and focus the person moved meanwhile stays.
        if (!document.activeElement || document.activeElement === document.body) (panel.querySelector('.drawer-add textarea') ?? panel.querySelector('.drawer-add button'))?.focus();
        return;
      }
      note.textContent = failedWith(error); submit.disabled = false;
    }
  } },
  el('label', { for: boardSelect.id, text: t('drawerMoveBoard') }), boardSelect,
  el('label', { for: listSelect.id, text: t('list') }), listSelect,
  el('label', { for: where.id, text: t('position') }), where,
  el('div', { class: 'row' }, submit, el('button', { type: 'button', class: 'cancel', text: t('cancel'), onclick: () => { moving = null; draw(); moveClosed(); } })), note);
  return form;
}

/** The composer: Trello's "Add a card" button, and the textarea it becomes. */
function drawComposer() {
  const area = panel.querySelector('.drawer-add');
  if (!composing) {
    area.replaceChildren(el('button', { type: 'button', text: t('addCard'), onclick: openComposer }));
    return;
  }
  const input = el('textarea', { id: 'drawer-new', dir: 'auto', maxlength: '16384', required: true, 'aria-label': t('drawerAdd') });
  input.value = draft;
  input.addEventListener('input', () => { draft = input.value; });
  const ok = async () => {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    if (!held) await reading;
    if (!held) return;
    input.value = '';
    draft = '';
    try { await api('POST', `lists/${held.list}/cards`, { name, at: 'top' }); await readDrawer(); }
    // A card that could not be added is put back to try again in whatever composer is open now, unless the next one is
    // being typed; a composer closed and opened again shows it too (its textarea was drawn from the draft).
    catch (error) {
      draft = name;
      const current = panel.querySelector('.drawer-add textarea');
      if (current && !current.value) current.value = name;
      if (current) draft = current.value;
      say(failedWith(error));
    }
    (panel.querySelector('.drawer-add textarea') ?? input).focus();
  };
  const form = el('form', { class: 'composer', onsubmit: event => { event.preventDefault(); ok(); } },
    input, el('div', { class: 'composer-actions' }, el('button', { type: 'submit', class: 'primary', text: t('drawerAddButton') }),
      el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('cancel'), onclick: closeComposer }, icon('close'))));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); ok(); }
    if (event.key === 'Escape') { event.stopPropagation(); closeComposer(); }
  });
  area.replaceChildren(form);
  input.focus();
}
function openComposer() { composing = true; drawComposer(); }
function closeComposer() {
  draft = panel.querySelector('.drawer-add textarea')?.value ?? draft;
  composing = false;
  drawComposer();
  panel.querySelector('.drawer-add button')?.focus();
}

/** The filter popover: a word of a name or a label, and whether a card has a due date. */
function drawFilter() {
  filterBox.hidden = !filtering;
  filterButton.setAttribute('aria-expanded', String(filtering));
  if (filtering) filterBox.querySelector('input[type="search"]')?.focus();
}
function startFilter() {
  const keyword = el('input', { id: 'drawer-keyword', type: 'search', dir: 'auto', autocomplete: 'off', value: filter.keyword });
  keyword.addEventListener('input', () => { filter.keyword = keyword.value; if (held) draw(); });
  const check = (value, label) => {
    const box = el('input', { type: 'checkbox', checked: filter.due.has(value), onchange: () => { if (box.checked) filter.due.add(value); else filter.due.delete(value); if (held) draw(); } });
    return el('label', { class: 'check' }, box, el('span', { text: label }));
  };
  filterBox.append(
    el('div', { class: 'inbox-filter-head' }, el('h3', { text: t('filterTitle') }),
      el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('close'), onclick: () => { filtering = false; drawFilter(); filterButton.focus(); } }, icon('close'))),
    el('div', { class: 'field' }, el('label', { for: keyword.id, class: 'field-label', text: t('drawerFilter') }), keyword),
    check('has', t('inboxHasDue')), check('none', t('inboxNoDue')));
  filterButton.addEventListener('click', event => { event.stopPropagation(); filtering = !filtering; drawFilter(); });
  document.addEventListener('pointerdown', event => { if (filtering && !filterBox.contains(event.target) && !filterButton.contains(event.target)) { filtering = false; drawFilter(); } });
  filterBox.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); filtering = false; drawFilter(); filterButton.focus(); } });
}

/** The Drawer's panel, drawn into `into`, and read whenever the panel is opened. */
export function startDrawer(into) {
  panel = into;
  region('drawer', () => panel);
  filterButton = el('button', { type: 'button', class: 'pane-icon', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': t('filterTitle'), title: t('filterTitle') }, icon('filter'));
  filterBox = el('div', { class: 'inbox-filter', role: 'dialog', 'aria-label': t('filterTitle'), hidden: true });
  const cards = el('div', { class: 'drawer-cards' }, el('p', { class: 'empty', text: '…' }));
  const head = el('div', { class: 'pane-head' }, el('h2', { id: 'drawer-title' }, icon('inbox'), el('span', { text: t('drawerTitle') })), filterButton);
  panel.append(
    head,
    filterBox,
    el('div', { class: 'drawer-add' }),
    el('p', { class: 'drawer-shown', 'aria-live': 'polite' }),
    cards,
    el('p', { class: 'drawer-foot' }, icon('lock'), el('span', { text: t('inboxPrivate') })));
  startFilter();
  // Its list as the "Add a web page" panel adds to it: waits for the first read.
  startMore(panel, head, { read: readDrawer, list: async () => { if (!held) await reading; if (!held) throw new Error('loadFailed'); return held.list; } });
  drawComposer();
}
