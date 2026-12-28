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
/** The boxes a touch screen brings its keyboard up for. */
const typedIn = 'textarea:not([readonly]), input:not([readonly], [type="checkbox"], [type="radio"])';
/**
 * Where a popover just opened puts the keyboard (#5455): on what it marks `data-first`, else its first field, else its
 * first button, never the head's nor one that deletes. On a touch screen a field would bring the keyboard up by itself,
 * so there, as where the popover has nothing else, it goes to the head.
 */
export function firstIn(popover) {
  const body = popover.querySelector('.popover-body');
  // Not the file input behind a button, nor a day of the calendar outside its one tab stop.
  const first = selector => [...body.querySelectorAll(selector)].find(one => !one.disabled && one.tabIndex >= 0 && one.getClientRects().length);
  const found = body.querySelector('[data-first]') ?? first('input, select, textarea') ?? first('button:not(.danger)');
  return found && !(matchMedia('(pointer: coarse)').matches && found.matches(typedIn)) ? found : popover.querySelector('input, select, button');
}
