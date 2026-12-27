import { held } from './state.js';

// A Plan card opened in a browser tab of its own (#5418): Ctrl or Cmd with a press, or a press of the wheel, on a card in
// any view opens its address in gtmworks. The board stays as it is: its place, its filter and the card open beside it, so
// these presses are taken on the window before anything else hears them. On a Mac, Ctrl with a press is a right-click
// there (right-click.js), and Shift still selects.

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

/** Whether a press asks for a new tab. */
export const asksNewTab = event => (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) && !event.shiftKey && !event.altKey;

/** The card's address in gtmworks: this page is the Add-on's own, served under it at `addon/`. */
const addressOf = id => new URL(`c/${id}`, document.baseURI).href.replace('/plan/addon/', '/plan/');

/**
 * Takes the presses asking for a new tab wherever `cardAt` names a card for what was pressed; anywhere else they do what
 * the page and the browser do with them.
 */
export function openInNewTabs(cardAt) {
  let down = null;
  const press = event => {
    const id = asksNewTab(event) && (event.type === 'click' ? event.button === 0 : event.button === 1) && cardAt(event.target);
    if (!id) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // A card carried and let go is no press. A key's click says no place (`detail` 0).
    if (held.dragged || (event.detail && down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 3)) return;
    window.open(addressOf(id), '_blank', 'noopener');
  };
  window.addEventListener('pointerdown', event => { down = { x: event.clientX, y: event.clientY }; }, true);
  window.addEventListener('click', press, true);
  window.addEventListener('auxclick', press, true);
  // The wheel pressed over a card would start the browser's scrolling by the pointer instead.
  window.addEventListener('mousedown', event => { if (event.button === 1 && cardAt(event.target)) event.preventDefault(); }, true);
}

// A card as each view draws it: a front or a Timeline bar, a Calendar entry and a card with no date, a Table row's name,
// a pin of the board's map. Its own controls (the complete box, the edit button, a link in its name) keep their presses.
const shown = '#canvas [data-card], [data-card-id], .row-name, .board-map .map-pin';
const controls = '.front-act, .front-edit, a, input, [role="checkbox"]';

/** The card a press on the board is on, or for a mirror the card it shows; none that is not saved yet or not theirs. */
function boardCard(target) {
  const pressed = !target.closest?.(controls) && target.closest?.(shown);
  if (!pressed) return null;
  const id = pressed.dataset.card ?? pressed.dataset.cardId ?? pressed.closest('[data-row]')?.dataset.row ?? pressed.dataset.key;
  const card = held.board?.lists.flatMap(list => list.cards).find(one => one.id === id);
  if (!card || card.id.startsWith('pending-')) return null;
  if (!card.mirrorOf) return card.id;
  return card.mirror && !card.mirror.hidden ? card.mirror.id : null;
}

export function start() { openInNewTabs(boardCard); }
