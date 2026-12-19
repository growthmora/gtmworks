import { el, t } from './shared.js';
import { icon } from '../card-icons.js';
import { held } from './state.js';

// The open card's two sizes (#3703, design-reference-layout's card window): a side peek beside the board, 600 px at the
// window's end, or Open full, over the whole board with the comments in a column of their own. The person's choice is
// kept in this browser, as the checklists' hidden items are; a phone always draws the card whole (work-card.css).
const sizeKey = 'plan-board:card-size';
Object.assign(held, { cardFull: (() => { try { return localStorage.getItem(sizeKey) === 'full'; } catch { return false; } })() });

/** The class the open card's window carries for its size. */
export const cardSize = () => (held.cardFull ? ' is-full' : ' is-peek');

/** The head's Open full / Side peek button; `draw` draws the card again and `focus` puts the keyboard back on the button. */
export function sizeButton(draw, focus) {
  return el('button', { type: 'button', class: 'card-tool card-size', 'data-focus': 'card-size', 'aria-pressed': String(held.cardFull),
    title: held.cardFull ? t('sidePeekTitle') : t('openFullTitle'),
    onclick: () => {
      held.cardFull = !held.cardFull;
      try { localStorage.setItem(sizeKey, held.cardFull ? 'full' : 'peek'); } catch { /* kept for this page alone */ }
      draw(); focus();
    } }, icon(held.cardFull ? 'shrink' : 'expand'), el('span', { class: 'card-size-label', text: held.cardFull ? t('sidePeek') : t('openFull') }));
}
