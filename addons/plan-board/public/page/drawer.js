import { api, between, colourOf, colourWords, el, failedWith, locale, say, t } from './shared.js';

// The Drawer (#1394, spec #1365 story 83): the person's own private place for Plan cards that have no board yet, a panel
// of the split screen (split.js). A card is added at its top from the composer, Enter adding it and keeping the composer
// open for the next; the cards are filtered by a word of their name or of a label's; and a card is moved to a board and a
// list the person may change, at the top or the bottom of the list. A card's name opens it at its own address, as any
// Plan card opens. Its owner alone sees it (store/drawer.mjs).

/** The Drawer as last read: its list, its cards and its labels. */
let held = null;
let panel = null;
/** The card whose move form is open, and the filter typed. */
let moving = null, filter = '';
/** The read a change of the Drawer asked for, and whether one waits for a move form to close. */
let changed = null, afterMove = false;
/** The boards a card may be moved to, read when a move form opens. */
let boards = null;
/** The read of the Drawer under way, which a card typed before the first read lands waits for. */
let reading = null, reads = 0;

// A label as the board draws it: its colour, and its name or, unnamed, its colour's words for a screen reader.
const chipOf = label => {
  const colour = colourOf(label.colour);
  return el('span', { class: `chip label pattern-${colour?.hue}`, dir: 'auto', style: colour ? `--label: ${colour.value}; --ink: ${colour.ink}` : undefined, title: label.name || undefined },
    label.name || el('span', { class: 'visually-hidden', text: colourWords(label.colour) }));
};
const labelName = id => held.labels.find(label => label.id === id)?.name ?? '';
/** A card's name as the board shows it: a mirror's is its card's, or that its card is hidden (lists.js). */
const nameOf = card => card.mirrorOf ? (card.mirror?.hidden !== false ? t('mirrorHidden') : card.mirror.name) : card.name;
const matches = card => {
  const words = filter.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const said = [nameOf(card) ?? '', ...card.labels.map(labelName)].join(' ').toLocaleLowerCase();
  return words.every(word => said.includes(word));
};
const dueOf = due => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(due));

/** The Drawer read again and drawn. */
export function readDrawer() {
  // Only the last read asked for is drawn: one that set out earlier and comes back later is not drawn over it.
  const mine = ++reads;
  reading = (async () => {
    try { const read = await api('GET', 'me/drawer'); if (mine === reads) { held = read; draw(); } }
    catch (error) { if (mine === reads) { panel.querySelector('.drawer-cards').replaceChildren(el('p', { class: 'empty', text: t('loadFailed') })); say(failedWith(error)); } }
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
  const count = panel.querySelector('.drawer-count');
  count.textContent = filter.trim() ? t('drawerShown', String(shown.length), String(held.cards.length)) : '';
  panel.querySelector('.drawer-cards').replaceChildren(!held.cards.length ? el('p', { class: 'empty', text: t('drawerEmpty') })
    : !shown.length ? el('p', { class: 'empty', text: t('drawerNoMatch') })
      : el('ul', { class: 'drawer-list', 'aria-label': t('drawerTitle') }, shown.map(drawCard)));
}

function drawCard(card) {
  const labels = card.labels.map(id => held.labels.find(label => label.id === id)).filter(Boolean);
  const item = el('li', { class: 'drawer-card', 'data-card': card.id },
    el('a', { href: `c/${card.id}`, class: 'drawer-card-name', dir: 'auto', text: nameOf(card) }),
    labels.length ? el('span', { class: 'drawer-labels' }, labels.map(chipOf)) : null,
    card.due ? el('span', { class: 'drawer-due', text: dueOf(card.due) }) : null,
    el('button', { type: 'button', class: 'drawer-move-button', 'aria-label': t('drawerMoveNamed', nameOf(card)), 'aria-expanded': String(moving === card.id), text: t('drawerMove'),
      onclick: () => { moving = moving === card.id ? null : card.id; draw(); if (moving) panel.querySelector(`#drawer-move-board-${card.id}`)?.focus(); else moveClosed(); } }));
  if (moving === card.id) item.append(moveForm(card));
  return item;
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
  const readLists = async () => {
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
  };
  boardSelect.addEventListener('change', readLists);
  (async () => {
    // Read each time the form opens: a board made or joined since is one to move to.
    try { boards = (await api('GET', 'boards')).filter(board => !board.closed && (board.role === 'admin' || board.role === 'member')); }
    catch (error) { note.textContent = failedWith(error); return; }
    if (!boards.length) { note.textContent = t('drawerNoBoards'); submit.disabled = true; return; }
    boardSelect.replaceChildren(...boards.map(board => el('option', { value: board.id, text: board.name })));
    await readLists();
  })();
  const form = el('form', { class: 'drawer-move', 'aria-label': t('drawerMoveNamed', nameOf(card)), onsubmit: async event => {
    event.preventDefault();
    const list = lists.find(one => one.id === listSelect.value);
    if (!list) return;
    const positions = list.cards.map(one => one.position);
    const position = where.value === 'top' ? between(undefined, positions[0]) : between(positions[positions.length - 1], undefined);
    submit.disabled = true;
    try {
      await api('PATCH', `cards/${card.id}`, { board: boardSelect.value, list: list.id, position });
      moving = null;
      afterMove = false;
      say(t('drawerMoved', nameOf(card), boards.find(board => board.id === boardSelect.value)?.name ?? ''));
      await readDrawer();
      panel.querySelector('.drawer-composer input')?.focus();
    } catch (error) { note.textContent = failedWith(error); submit.disabled = false; }
  } },
  el('label', { for: boardSelect.id, text: t('drawerMoveBoard') }), boardSelect,
  el('label', { for: listSelect.id, text: t('list') }), listSelect,
  el('label', { for: where.id, text: t('position') }), where,
  el('div', { class: 'row' }, submit, el('button', { type: 'button', text: t('cancel'), onclick: () => { moving = null; draw(); moveClosed(); } })), note);
  return form;
}

/** The Drawer's panel, drawn into `into`, and read whenever the panel is opened. */
export function startDrawer(into) {
  panel = into;
  const input = el('input', { id: 'drawer-new', type: 'text', dir: 'auto', maxlength: '16384', autocomplete: 'off', required: true });
  const composer = el('form', { class: 'drawer-composer', onsubmit: async event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    if (!held) await reading;
    if (!held) return;
    input.value = '';
    try { await api('POST', `lists/${held.list}/cards`, { name, at: 'top' }); await readDrawer(); }
    // A card that could not be added is put back to try again, unless the next one is being typed.
    catch (error) { if (!input.value) input.value = name; say(failedWith(error)); }
    input.focus();
  } }, el('label', { for: input.id, text: t('drawerAdd') }), el('div', { class: 'row' }, input, el('button', { type: 'submit', text: t('drawerAddButton') })));
  const search = el('input', { id: 'drawer-filter', type: 'search', dir: 'auto', autocomplete: 'off',
    oninput: () => { filter = search.value; if (held) draw(); } });
  panel.append(el('h2', { id: 'drawer-title', text: t('drawerTitle') }), el('p', { class: 'note', text: t('drawerSaid') }), composer,
    el('label', { for: search.id, text: t('drawerFilter') }), search, el('p', { class: 'note drawer-count', 'aria-live': 'polite' }),
    el('div', { class: 'drawer-cards' }, el('p', { class: 'empty', text: '…' })));
}
