import { api, boardPage, canChange, canvas, colourOf, el, failedWith, moveOf, notice, placedAmong, putBack, say, shortcutsOn, t, visitor } from './shared.js';
import { boardId, current, currentList, listOf, write } from './board.js';
import { draw, warnPast } from './lists.js';
import { archiveCard, cardOf, cardWindow, closeCard, hovered, openCard, openPopover, saveCard, toggleLabel, vote } from './card.js';
import { mentionFromKey, watchCard } from './comments.js';
import { openComposer } from './list-menu.js';
import { closeBoardMenu, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { undoable } from './undo-kinds.js';
import { held } from './state.js';
import { clearFilter, filterMine, openFilter, shown } from './filter.js';
import { focusSearch } from './search.js';
import { keyOf } from '../key-of.mjs';

/** When this area starts: with the board's own parts, after the card keys, which take theirs first (../../areas.mjs pageAreas). */
export const starts = { when: 'board', after: ['card-keys'] };

// The board's keyboard shortcuts (#1391, spec #1365 story 77), as the REA reading's shortcuts page lists them, beside the
// ones each area keeps (card-keys.js: the arrows, Space, E and `;`; bulk.js: Shift with a press; comments.js: `@` and
// Ctrl+Enter; drag.js: Shift with the wheel; app.js: ?). A letter is read by its key's place on the keyboard as well as by
// what it writes, so an Arabic keyboard, which writes other letters there, works the same.
//
// On the Plan card with focus, under the pointer or open: C archives it, D opens its dates, L its labels and M its
// members, 1 to 9 and 0 put on or take off a label of that colour, S watches it or stops, T edits its title, V votes, N
// adds a card after it, `,` and `.` move it to the end of the list on its left or right and `<` and `>` to its top, R does
// the person's last change again on it, and on the open card `-` adds a checklist and J and K go to the next and previous
// card. On the board: J and K go down and up a list, N adds a card to the empty list under the pointer, B finds a board
// by its name, `]` opens or closes the board menu, Z undoes the person's last change and Shift+Z makes it again.
// Ctrl (or Cmd) with C or X copies or cuts the card under the pointer, and with V pastes it into the list under the
// pointer, on this board or another; text or a link pasted there makes a card, and a link pasted on the open card is
// attached to it. F opens the board's filter with its keyword box focused, `/` puts the focus in the search box in the
// header, Q shows only the person's own cards or all again, and X clears the filter (#1390's filter and search, #1877).
// A key is read as keyOf (../key-of.mjs) reads it.
//
// Undo, redo and repeat are the store's (store/undo.mjs), read from the activity record: each is a write of its own,
// one after the page's other writes, whose change comes back on the board's socket and is put on the board like anyone's.
// Once a change of the person's own that Z undoes comes back, a notice offers to undo it, as recorded.

/** Whether the focus is where text is typed, so a key writes there and is no shortcut. */
const typing = target => target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]'));

/**
 * A write whose change comes back on the socket as anyone's would, put on the board from there: after every write of
 * the page before it, with what it did said, or why not. @returns {Promise<boolean>} whether it was done
 */
function asAnyone(method, path, body, said) {
  const done = held.writes.then(() => api(method, path, typeof body === 'function' ? body() : body).then(() => { if (said) say(said); return true; }, error => { notice(failedWith(error)); return false; }));
  held.writes = done;
  return done;
}
/** Z, Shift+Z or R: an undo, a redo or a repeat, read from the acts made since the page first read the board. */
export function undoAct(path, body = {}) {
  if (!canChange || held.since === undefined) return;
  hideFlag();
  asAnyone('POST', `boards/${boardId}/${path}`, { since: held.since, ...body }, t({ undo: 'undone', redo: 'redone', repeat: 'repeated' }[path]));
}

// ---------- the notice that offers to undo ----------
const flag = el('div', { class: 'undo-flag', role: 'status', hidden: true },
  el('span', { text: t('pressZToUndo') }), el('button', { type: 'button', text: t('undo'), onclick: () => undoAct('undo') }));
let flagTimer = 0;
/** The act the notice is for: its time (an act's entries share it), its first entry, and whether Z undoes it. */
let offered = null;
function hideFlag() { clearTimeout(flagTimer); flag.hidden = true; }
/**
 * A change came back on the socket. An act of the person's own that Z undoes whole is offered to undo, for a few
 * seconds; one with an entry Z does not undo (an upload that is also the cover) is not, and the notice goes once the
 * act it is for is undone. An undo's or a redo's own entries are never offered: Z passes over them.
 */
export function noticed(entry, own) {
  if (!canChange || !entry) return;
  if (entry.undo) { if (offered && entry.reverses === offered.key) { offered.whole = false; hideFlag(); } return; }
  if (!own) return;
  if (offered?.at === entry.at) { if (!undoable.includes(entry.kind)) { offered.whole = false; hideFlag(); } return; }
  offered = { at: entry.at, key: entry.id, whole: undoable.includes(entry.kind) };
  if (!offered.whole) return;
  flag.hidden = false;
  clearTimeout(flagTimer);
  flagTimer = setTimeout(hideFlag, 8000);
}

/** A card moved to the end of the list beside its own (`toward` one on or back), or to its top. */
function moveBeside(card, list, toward, top) {
  const lists = held.board.lists, beside = lists[lists.indexOf(list) + toward];
  if (!beside || card.id.startsWith('pending-')) return;
  list.cards.splice(list.cards.indexOf(card), 1);
  card.list = beside.id;
  if (top) beside.cards.unshift(card); else beside.cards.push(card);
  warnPast(beside);
  draw();
  // The position is worked out when the write's turn comes, from the nearest neighbour saved on each side by then; a
  // move the store refuses puts the card back, so a later move anchors on saved ones (#1908).
  const placed = placedAmong(beside.cards, top ? 0 : beside.cards.length - 1);
  const owns = moveOf(card);
  write('PATCH', () => `cards/${card.id}`, () => ({ list: beside.id, position: placed() }))
    .then(made => {
      // The card and lists the board holds by the time the answer comes (#3082).
      const now = current(card);
      if (made) now.position = made.position;
      else if (owns()) { putBack(now, currentList(list).cards, currentList(beside).cards); now.list = list.id; draw(); }
    });
  if (!held.opened) canvas.querySelector(`[data-card="${card.id}"]`)?.focus();
}

/** The card's title, ready to type over, in the card opened whole. */
function editTitle(card) {
  if (held.opened !== card.id || held.quick) openCard(card.id);
  const title = cardWindow.querySelector('textarea#card-title');
  if (title) { title.focus(); title.select(); }
}

/** The number keys, each the label colour the reading gives it. */
const hueOfKey = { 1: 'green', 2: 'yellow', 3: 'orange', 4: 'red', 5: 'purple', 6: 'blue', 7: 'sky', 8: 'lime', 9: 'pink', 0: 'black' };

/**
 * A shortcut that acts on one Plan card: the one open, or on the board the one with focus or under the pointer.
 * @returns {boolean} whether the key was one of them, and did what it does
 */
export function cardShortcut(event, card, list, { open = false } = {}) {
  const key = keyOf(event);
  if (!card || card.id.startsWith('pending-')) return false;
  if (key === 's' && !event.shiftKey && !visiting) { watchCard(card); return true; }
  // `@` opens the card's comment box with a mention begun (#3702); by what the key types, on any keyboard.
  if (event.key === '@' && !visiting) { if (!open) openCard(card.id); requestAnimationFrame(() => mentionFromKey()); return true; }
  // J and K go through the cards of the open card's list, as its arrows do.
  if (open && !event.shiftKey && (key === 'j' || key === 'k')) {
    const walked = list.cards.filter(one => one === card || shown(one));
    const next = walked[walked.indexOf(card) + (key === 'j' ? 1 : -1)];
    if (next && !next.id.startsWith('pending-')) openCard(next.id, { replace: true });
    return true;
  }
  if (!canChange) return false;
  const mirror = Boolean(card.mirrorOf);
  const popover = name => { if (!open) openCard(card.id); openPopover(name); };
  switch (event.shiftKey ? `shift+${key}` : key) {
    case 'c': archiveCard(card); if (open) closeCard(); return true;
    case 'd': if (mirror) return false; popover('dates'); return true;
    case 'l': if (mirror) return false; popover('labels'); return true;
    case 'm': if (mirror) return false; popover('members'); return true;
    case '-': if (!open || mirror) return false; popover('checklist'); return true;
    case 't': if (mirror) return false; editTitle(card); return true;
    case 'v': if (mirror || !held.board.features?.voting) return false; vote(card); return true;
    case 'n': if (open) closeCard(); openComposer(list.id, card.id); return true;
    case 'r': undoAct('repeat', { card: card.id }); return true;
    case ',': case '.': case 'shift+,': case 'shift+.':
      if (open) return false;
      // To the top for `<` and `>`, by what the key types, not by Shift: on AZERTY `.` itself is typed with Shift.
      moveBeside(card, list, key === '.' ? 1 : -1, event.key === '<' || event.key === '>');
      return true;
    default: {
      if (!(key in hueOfKey) || event.shiftKey || mirror) return false;
      // The board's first label of that colour, in any of its shades.
      const label = held.board.labels.find(one => colourOf(one.colour).hue === hueOfKey[key]);
      if (label) toggleLabel(card, label);
      return true;
    }
  }
}

// ---------- B: a board found by its name ----------
// The search box keeps the focus, and names the board Enter opens to a screen reader (aria-activedescendant).
const search = el('input', { type: 'search', dir: 'auto', role: 'combobox', 'aria-expanded': 'true', 'aria-autocomplete': 'list', 'aria-controls': 'board-finder-list',
  'aria-label': t('findBoard'), placeholder: t('findBoard') });
const found = el('ul', { class: 'picks', id: 'board-finder-list', role: 'listbox', 'aria-label': t('planBoards') });
const finder = el('div', { class: 'board-finder', role: 'dialog', 'aria-label': t('findBoard'), hidden: true }, search, found);
let boards = [], active = 0, kept = null;
const shownBoards = () => boards.filter(board => board.name.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
function drawFinder() {
  const shown = shownBoards();
  active = Math.min(active, Math.max(shown.length - 1, 0));
  found.replaceChildren(...(shown.length ? shown.map((board, index) => el('li', { id: `board-option-${board.id}`, role: 'option', 'aria-selected': String(index === active), class: index === active ? 'active' : undefined },
    el('a', { href: `b/${board.id}`, tabindex: '-1' }, el('bdi', { text: board.name })))) : [el('li', { class: 'empty', text: t('noMatches') })]));
  if (shown[active]) search.setAttribute('aria-activedescendant', `board-option-${shown[active].id}`); else search.removeAttribute('aria-activedescendant');
}
function openFinder() {
  kept = document.activeElement;
  finder.hidden = false;
  search.value = ''; active = 0; boards = [];
  drawFinder();
  search.focus();
  api('GET', 'boards').then(read => { boards = read.filter(board => !board.template); drawFinder(); }, () => {});
}
function closeFinder() { finder.hidden = true; (kept?.isConnected ? kept : null)?.focus(); }
search.addEventListener('input', () => { active = 0; drawFinder(); });
search.addEventListener('keydown', event => {
  const shown = shownBoards();
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeFinder(); }
  else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && shown.length) {
    event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; drawFinder();
  } else if (event.key === 'Enter' && !event.isComposing && shown[active]) { event.preventDefault(); location.assign(new URL(`b/${shown[active].id}`, document.baseURI)); }
});
finder.addEventListener('focusout', event => { if (!finder.contains(event.relatedTarget)) finder.hidden = true; });

// ---------- Ctrl or Cmd with C, X and V ----------
// The card copied or cut is kept in this browser, so it is pasted on another board's page too, and its link is what the
// clipboard holds: pasted anywhere else, it is the card's address.
const clipboardKey = 'plan-board-card-clipboard';
const keptCard = () => { try { return JSON.parse(localStorage.getItem(clipboardKey) || 'null'); } catch { return null; } };
let hoveredList = null;
/** The link of the cut card whose move is on its way. */
let cutMoving = null;
/** The card a copy or cut takes: the one with focus, or under the pointer. */
const cardHere = target => cardOf(target?.closest?.('[data-card]')?.dataset.card ?? hovered);

function copied(event) {
  if (!held.board || held.opened || typing(event.target) || String(getSelection() ?? '')) return;
  const here = cardHere(event.target);
  if (!here || here.card.id.startsWith('pending-')) return;
  const cut = event.type === 'cut';
  if (cut && !canChange) return;
  const link = new URL(`c/${here.card.id}`, document.baseURI).href;
  event.clipboardData?.setData('text/plain', link);
  event.preventDefault();
  try { localStorage.setItem(clipboardKey, JSON.stringify({ card: here.card.id, name: here.card.name, cut, link })); } catch {}
  say(t(cut ? 'cardCut' : 'cardCopied'));
}
function pasted(event) {
  // A Table cell's popover (table-cells.js) has no card open behind it to paste a link to.
  if (!held.board || !canChange || held.cell || typing(event.target)) return;
  const text = event.clipboardData?.getData('text/plain')?.trim();
  if (!text) return;
  // On the open card, a link is attached to it (its files are attachments.js's own).
  if (held.opened) {
    const open = cardOf(held.opened)?.card;
    if (!open || open.mirrorOf || event.clipboardData.files?.length) return;
    let url = null;
    try { const read = new URL(text); if (read.protocol === 'http:' || read.protocol === 'https:') url = read.href; } catch {}
    if (!url) return;
    event.preventDefault();
    saveCard(open, '/attachments', 'POST', { url, name: '' }).then(made => (made ? say(t('linkAttached')) : notice(t('linkInvalid'))));
    return;
  }
  const list = listOf(hoveredList ?? cardHere(event.target)?.list.id);
  if (!list || list.id.startsWith('pending-')) return;
  event.preventDefault();
  // After the last card saved when the write's turn comes: a card still being added, or whose add was refused, is none (#2279).
  const after = placedAmong(list.cards, list.cards.length);
  const end = () => ({ list: list.id, position: after() });
  const card = keptCard();
  if (card && card.link === text) {
    if (card.cut) {
      // Pasted again while its move is on its way, it is not sent twice.
      if (cutMoving === card.link) return;
      cutMoving = card.link;
      asAnyone('PATCH', `cards/${card.card}`, () => ({ board: boardId, ...end() }), t('cardPasted')).then(moved => {
        cutMoving = null;
        // Moved once: the clipboard holds its link from then on, as any copied link. A move refused keeps the cut, to
        // paste again; a card cut meanwhile is kept.
        const now = keptCard();
        if (moved && now?.cut && now.link === card.link) try { localStorage.removeItem(clipboardKey); } catch {}
      });
    } else asAnyone('POST', `cards/${card.card}/copy`, () => ({ name: card.name, board: boardId, ...end(), keep: ['checklists', 'labels', 'members', 'attachments', 'comments', 'stickers', 'fields'] }), t('cardPasted'));
    return;
  }
  // Text or a link copied elsewhere: a card named by it, its lines joined, at the end of the list.
  asAnyone('POST', `lists/${list.id}/cards`, { name: text.replace(/\s*[\r\n]+\s*/g, ' ').slice(0, 16384), at: 'end' }, t('cardPasted'));
}

/** The keys of the whole board, and the card keys for the card front with focus or under the pointer. */
export function start() {
  boardPage.append(finder);
  // Outside the board, which an open card makes inert, and over the card: Undo works with a card open too.
  document.body.append(flag);
  canvas.addEventListener('pointerover', event => { hoveredList = event.target.closest?.('[data-list]')?.dataset.list ?? null; });
  canvas.addEventListener('pointerleave', () => { hoveredList = null; });
  document.addEventListener('copy', copied);
  document.addEventListener('cut', copied);
  document.addEventListener('paste', pasted);
  // Right-click on a card of the selection goes to what is done with the cards selected, as E does (right-click.js).
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !held.board || typing(event.target) || !shortcutsOn()) return;
    const key = keyOf(event);
    // Z and Shift+Z, with a card open or not, and from a button that has the focus.
    if (key === 'z' && canChange) { event.preventDefault(); undoAct(event.shiftKey ? 'redo' : 'undo'); return; }
    // `]` closes the board menu from inside it too.
    if (key === ']' && !event.shiftKey && !held.opened) { event.preventDefault(); if (held.menuOpen) closeBoardMenu(); else showPanel('menu'); return; }
    if (held.opened || event.target instanceof HTMLElement && event.target.closest('button, .popover, #board-menu')) return;
    const front = event.target.closest?.('[data-card]');
    const here = cardOf(front?.dataset.card ?? hovered);
    if (here && cardShortcut(event, here.card, here.list)) { event.preventDefault(); return; }
    // `/` with Shift too: some keyboards write it with Shift (QWERTZ).
    // A visitor's page has no search box (pages.mjs).
    if (key === '/' && !visitor) { event.preventDefault(); focusSearch(); return; }
    if (event.shiftKey) return;
    if (key === 'b' && !visitor) { event.preventDefault(); openFinder(); return; }
    if (key === 'f') { event.preventDefault(); openFilter(); return; }
    if (key === 'q' && !visitor) { event.preventDefault(); filterMine(); return; }
    if (key === 'x') { event.preventDefault(); clearFilter(); return; }
    // N on an empty list under the pointer adds a card to it.
    if (key === 'n' && canChange && !here && listOf(hoveredList)) { event.preventDefault(); openComposer(hoveredList, 'end'); return; }
    if (key === 'j' || key === 'k') {
      event.preventDefault();
      // Within its list, as the arrows go; from no card, to the first card of the board.
      const walked = here?.list.cards.filter(one => one === here.card || shown(one));
      const next = here ? walked[walked.indexOf(here.card) + (key === 'j' ? 1 : -1)] : null;
      (next ? canvas.querySelector(`[data-card="${next.id}"]`) : here ? null : canvas.querySelector('[data-card]'))?.focus();
    }
  });
}
