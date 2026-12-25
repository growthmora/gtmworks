import { el, t } from './shared.js';
import { icon } from '../card-icons.js';

// The parts every popover of the open card shares (#2356): its 48 px head, a grid of the back button, the centred title
// and the close button, as Trello draws it, and the foot a form ends in.
/** A popover's head: the title between a back button (when `back` is given) and the close button. */
export function popoverHead(title, close, back = null) {
  return el('div', { class: 'popover-head' },
    back ? el('button', { type: 'button', class: 'back', 'aria-label': t('back'), 'data-focus': 'popover-back', onclick: back }, icon('chevLeft')) : el('span', { 'aria-hidden': 'true' }),
    el('h3', { text: title }),
    el('button', { type: 'button', class: 'close', 'aria-label': t('close'), 'data-focus': 'popover-close', onclick: close }, icon('close')));
}
