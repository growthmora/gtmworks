import { api, between, canChange, canvas, failedWith, rtl, say, t, visitor } from './shared.js';
import { boardId, write } from './board.js';
import { draw, warnPast } from './lists.js';
import { archiveCard, cardOf, cardWindow, closeCard, hovered, openCard, openPopover, toggleLabel, vote } from './card.js';
import { watchCard } from './comments.js';
import { openComposer } from './list-menu.js';
import { closeBoardMenu, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { held } from './state.js';

// The board's keyboard shortcuts (#1391, spec #1365 story 77), beside the ones each area keeps (card-keys.js: the arrows,
// Space, E and `;`; app.js: ?). A letter is read by its key's place on the keyboard as well as by what it writes, so an
// Arabic keyboard, which writes other letters there, works the same.
//
// On the Plan card with focus, under the pointer or open: C archives it, D opens its dates, L its labels, M its members,
// S watches it or stops, T edits its title, V votes for it, N adds a card after it, `,` and `.` move it to the end of the
// list beside it on the left or the right (with Shift, `<` and `>`, to the top), 1 to 9 put the board's labels on it or
// take them off, and R repeats the person's last change on it. On the board: J and K go to the next or previous card, B
// opens the boards page, W the board menu, Z undoes the person's last change and Shift+Z does it again.
//
// Undo, redo and repeat are the store's (store/undo.mjs), read from the activity record: each is a write of its own,
// one after the page's other writes, whose change comes back on the board's socket and is put on the board like anyone's.

/** The letter, digit or mark a key stands for, by its place on the keyboard or else by what it writes. */
export function keyOf(event) {
  if (/^Key[A-Z]$/.test(event.code ?? '')) return event.code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(event.code ?? '')) return event.code.slice(5);
  if (event.code === 'Comma') return ',';
  if (event.code === 'Period') return '.';
  const key = event.key?.length === 1 ? event.key.toLowerCase() : event.key;
  return { '<': ',', '>': '.' }[key] ?? key;
}

/** Z, Shift+Z or R: an undo, a redo or a repeat, after every write of the page before it, and what it did said. */
export function undoAct(path, body = {}) {
  if (!canChange || held.since === undefined) return;
  const said = { undo: 'undone', redo: 'redone', repeat: 'repeated' }[path];
  held.writes = held.writes.then(() => api('POST', `boards/${boardId}/${path}`, { since: held.since, ...body })
    .then(() => say(t(said)), error => say(failedWith(error))));
}

/** A card moved to the end of the list beside its own (`toward` one on or back), or to its top. */
function moveBeside(card, list, toward, top) {
  const lists = held.board.lists, beside = lists[lists.indexOf(list) + toward];
  if (!beside || card.id.startsWith('pending-')) return;
  const before = top ? undefined : beside.cards.at(-1), after = top ? beside.cards[0] : undefined;
  list.cards.splice(list.cards.indexOf(card), 1);
  card.list = beside.id;
  if (top) beside.cards.unshift(card); else beside.cards.push(card);
  warnPast(beside);
  draw();
  write('PATCH', () => `cards/${card.id}`, () => ({ list: beside.id, position: between(before?.position, after?.position) }))
    .then(made => { if (made) card.position = made.position; });
  if (!held.opened) canvas.querySelector(`[data-card="${card.id}"]`)?.focus();
}

/** The card's title, ready to type over, in the card opened whole. */
function editTitle(card) {
  if (held.opened !== card.id || held.quick) openCard(card.id);
  const title = cardWindow.querySelector('textarea#card-title');
  if (title) { title.focus(); title.select(); }
}

/**
 * A shortcut that acts on one Plan card: the one open, or on the board the one with focus or under the pointer.
 * @returns {boolean} whether the key was one of them, and did what it does
 */
export function cardShortcut(event, card, list, { open = false } = {}) {
  const key = keyOf(event);
  if (!card || card.id.startsWith('pending-')) return false;
  if (key === 's' && !event.shiftKey && !visiting) { watchCard(card); return true; }
  if (!canChange) return false;
  const mirror = Boolean(card.mirrorOf);
  const popover = name => { if (!open) openCard(card.id); openPopover(name); };
  switch (event.shiftKey ? `shift+${key}` : key) {
    case 'c': archiveCard(card); if (open) closeCard(); return true;
    case 'd': if (mirror) return false; popover('dates'); return true;
    case 'l': if (mirror) return false; popover('labels'); return true;
    case 'm': if (mirror) return false; popover('members'); return true;
    case 't': if (mirror) return false; editTitle(card); return true;
    case 'v': if (mirror || !held.board.voting) return false; vote(card); return true;
    case 'n': if (open) closeCard(); openComposer(list.id, card.id); return true;
    case 'r': undoAct('repeat', { card: card.id }); return true;
    case ',': case '.': case 'shift+,': case 'shift+.':
      if (open) return false;
      // `<` and `>` are Shift with `,` and `.` on most keyboards, and keys of their own on some.
      moveBeside(card, list, (key === '.') !== rtl ? 1 : -1, event.shiftKey || event.key === '<' || event.key === '>');
      return true;
    default:
      if (/^[1-9]$/.test(key) && !event.shiftKey && !mirror) {
        const label = held.board.labels[Number(key) - 1];
        if (!label) return false;
        toggleLabel(card, label);
        return true;
      }
      return false;
  }
}

/** The keys of the whole board, and the card keys for the card front with focus or under the pointer. */
export function start() {
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !held.board) return;
    const key = keyOf(event);
    // W closes the board menu from inside it too, as long as nothing is being typed there.
    if (key === 'w' && !event.shiftKey && held.menuOpen && event.target instanceof HTMLElement && event.target.closest('#board-menu') && !event.target.closest('input, textarea, select, [contenteditable]')) {
      event.preventDefault(); closeBoardMenu(); return;
    }
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
    // Z and Shift+Z, with a card open or not, and from a button that has the focus.
    if (key === 'z' && canChange) { event.preventDefault(); undoAct(event.shiftKey ? 'redo' : 'undo'); return; }
    if (event.target instanceof HTMLElement && event.target.closest('button, .popover')) return;
    if (held.opened) return;
    const front = event.target.closest?.('[data-card]');
    const found = cardOf(front?.dataset.card ?? hovered);
    if (found && cardShortcut(event, found.card, found.list)) { event.preventDefault(); return; }
    if (event.shiftKey) return;
    if (key === 'b' && !visitor) { event.preventDefault(); location.assign(new URL('./', document.baseURI)); return; }
    if (key === 'w') { event.preventDefault(); if (held.menuOpen) closeBoardMenu(); else showPanel('menu'); return; }
    if (key === 'j' || key === 'k') {
      event.preventDefault();
      // Within its list, as the arrows go; from no card, to the first card of the board.
      const next = found ? found.list.cards[found.list.cards.indexOf(found.card) + (key === 'j' ? 1 : -1)] : null;
      (next ? canvas.querySelector(`[data-card="${next.id}"]`) : found ? null : canvas.querySelector('[data-card]'))?.focus();
    }
  });
}
