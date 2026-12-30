import { canvas, el, t } from './shared.js';
import { cardWindow, drawCard } from './card.js';
import { boardInert } from './card-beside.js';
import { drawPopover } from './card-popovers.js';
import { placePopover } from './popover-place.js';
import { firstIn } from './popover-parts.js';
import { held } from './state.js';
import { drawIn } from './draw-in.js';

// The Table's cells that change their card (#2453, spec #2350): a row's List, Labels, Members and Due date each open a
// popover under the cell. They are the open card's own popovers (card-popovers.js: its labels, its members, its Dates),
// drawn by the card's own drawing with the card behind them left shut, so a change is saved, drawn and shown to others as
// it is from the card; the List's is the board's lists, to put the card at the end of one (table-view.js moves it). While
// one is open the Table behind it is out of reach, as it is behind the open card, and a press outside puts it away.
/** The Add-on's popovers a cell opens, and the card they are about, with the cell they stand under: `held.cell`, null while none is open. */
Object.assign(held, { cell: null });

/** A cell's popover opened for `card` under the control with this `data-key`; `move` puts the card at the end of a list (the List cell's). */
export function openCell(card, popover, key, move = null) {
  if (card.id.startsWith('pending-')) return;
  held.opened = card.id; held.cell = { key, move };
  held.popover = popover; held.popoverFor = null; held.popoverFrom = null; held.editing = null; held.search = ''; held.actionsOpen = false;
  held.viewing = null; held.quick = false; held.quickDraft = null; held.drawnCard = null;
  drawCard();
  const shown = cardWindow.querySelector('.popover');
  if (shown) firstIn(shown).focus();
}

/** A cell's popover put away: the Table is reachable again, the keyboard back on the cell that opened it. */
export function endCell() {
  const key = held.cell?.key;
  held.cell = null; held.opened = null; held.popover = null; held.popoverFor = null; held.editing = null; held.search = '';
  cardWindow.classList.remove('is-cell');
  cardWindow.hidden = true;
  cardWindow.replaceChildren();
  boardInert(false);
  if (key) canvas.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

/**
 * The open cell's popover, drawn in the card window's place and stood under its cell: the card's own drawing calls it
 * while a cell is open. A popover the card put away (a change that closes it, a move, a card that went) ends the cell.
 */
export function drawCell(card, list) {
  const shown = drawPopover(card, list);
  const anchor = canvas.querySelector(`[data-key="${CSS.escape(held.cell.key)}"]`);
  if (!shown || !anchor) { endCell(); return; }
  // What the person was doing in the popover goes on in the one drawn in its place: the focused control, a search's caret.
  const kept = cardWindow.querySelector('.popover input[type="search"]');
  const keptAt = kept && kept === document.activeElement ? [kept.selectionStart, kept.selectionEnd] : null;
  const focusedIn = cardWindow.contains(document.activeElement);
  const focused = focusedIn ? document.activeElement.dataset.focus ?? null : null;
  const close = () => endCell();
  const host = el('div', { class: 'card-back cell-host', 'data-open-cell': card.id, onkeydown: event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab') return;
    // Tab goes round the popover, as it does round the open card.
    const stops = [...host.querySelectorAll('button, input, select, textarea, a[href]')].filter(one => !one.disabled && one.getClientRects().length);
    if (!stops.length) { event.preventDefault(); return; }
    const first = stops[0], last = stops[stops.length - 1];
    if (event.shiftKey ? event.target === first : event.target === last) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  } }, shown);
  cardWindow.classList.add('is-cell');
  // A search being typed in stays, with the popover around it.
  const drawn = drawIn(cardWindow, host), popover = drawn.firstElementChild;
  cardWindow.hidden = false;
  boardInert(true);
  placePopover(popover, anchor, matchMedia('(max-width: 749px)').matches);
  const searchInput = drawn.querySelector('.popover input[type="search"]');
  if (searchInput && keptAt) { searchInput.focus(); searchInput.setSelectionRange(...keptAt); }
  else if (focused) drawn.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus();
  // A control with no key of its own (the popover's Close) is drawn again: the keyboard stays in the popover.
  else if (focusedIn) drawn.querySelector('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')?.focus();
}

/** The List cell's popover: the board's lists, the card's own marked, each putting the card at its end. */
export function drawRowListPopover(card, list, shell) {
  return shell(t('moveCard'), el('ul', { class: 'picks' }, held.board.lists.map(one => el('li', {},
    el('button', { type: 'button', 'data-focus': `list-${one.id}`, 'aria-pressed': String(one === list), onclick: () => { const move = held.cell?.move; endCell(); move?.(one); } },
      el('bdi', { text: one.name }), one === list ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null)))));
}
