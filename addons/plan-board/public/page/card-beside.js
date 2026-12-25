import { boardPage, canvas } from './shared.js';
import { cardWindow, closeCard } from './card.js';
import { held } from './state.js';

// The board beside the open card (#3810, #5170, design-reference-layout's side peek). While a card is open the page behind
// it is inert: no pointer, focus or reader reaches it. On a computer the board's head row stays usable, and beside the side
// peek the board does too: it scrolls, a press on another card opens that one where the open one stands, a press on a
// control closes the card and does what the control says, and a press on the bare board, or on the open card's own front,
// closes the card. Tab still goes round the card (card-keys.js). Open full, an attachment in the viewer, a phone, the quick
// editor and a Table cell's popover (.cell-host) keep the board out of reach; Share opened over the card from its comment's
// @ list (#2940, sharing.js showShare) is not behind it.

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

const wide = matchMedia('(min-width: 750px)');
/** Whether the open card leaves the board's head row in view: the side peek and Open full on a computer. */
const headFree = () => Boolean(cardWindow.querySelector(':scope > .card-back:not(.cell-host)')) && wide.matches;
/** Whether it is the side peek, with the board beside it to use. */
const boardFree = () => headFree() && !held.viewing && Boolean(cardWindow.querySelector(':scope > .card-back.is-peek'));

/** The page behind the open card put out of reach, or given back. */
export const boardInert = on => {
  const free = on ? [headFree() && '.board-head', boardFree() && '#canvas'].filter(Boolean) : [];
  for (const child of boardPage.children) if (child !== cardWindow && !child.matches('.share-blanket.over-card')) child.inert = on && !free.some(one => child.matches(one));
};
/** The open card stands under the board's head row, which stays in view (#3703, work-card.css). */
export const underHead = () => cardWindow.style.setProperty('--card-top', `${Math.max(0, document.querySelector('.board-head')?.getBoundingClientRect().bottom ?? 0)}px`);

/** What opens its card, in each view: a front, a bar, a day's entry, a row's name, a pin. A front's edit button opens the quick editor instead. */
const opensCard = target => target.closest('[data-card], .cal-open, .row-name, .map-pin') && !target.closest('.front-edit');

export function start() {
  // A window widened or narrowed with the card open frees or holds the board again, and the peek stands under its head.
  wide.addEventListener('change', () => { if (!held.opened || cardWindow.hidden) return; boardInert(true); underHead(); });

  // The card open as the press began, and where: a bar opens its card before the click comes (timeline.js), and a drag of a
  // card, a bar or the board's background is not a press on it.
  let down = null;
  document.addEventListener('pointerdown', event => { down = { opened: held.opened, x: event.clientX, y: event.clientY }; }, true);
  const besideCard = event => held.opened && !held.quick && !held.cell && headFree() && event.target.closest?.('.board-head, #canvas');
  document.addEventListener('click', event => {
    const place = besideCard(event);
    if (!place) return;
    if (place === canvas) {
      if (event.detail && down && (down.opened !== held.opened || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 3)) return;
      const own = event.target.closest('[data-card]')?.dataset.card === held.opened && !event.target.closest('button, a[href], input, label');
      if (own && !event.shiftKey) { event.stopPropagation(); closeCard(); return; }
      if (opensCard(event.target) && !event.shiftKey) return;
    }
    const pressed = event.target.closest('button, a[href], [tabindex]');
    closeCard();
    pressed?.focus();
  }, true);
  // A right-click opens the quick editor or a list's actions (right-click.js): the card is closed first, as for a control.
  canvas.addEventListener('contextmenu', event => { if (besideCard(event) && event.target.closest('[data-card], .list-head')) closeCard(); }, true);
  // Escape closes the card from the board too, where a press on it left the keyboard.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !besideCard(event) || !canvas.contains(event.target)) return;
    event.preventDefault(); closeCard();
  });
}
