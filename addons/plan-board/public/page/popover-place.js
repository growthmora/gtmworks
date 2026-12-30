import { held } from './state.js';

// Where the open card's popovers stand (#2356): Trello's rule, as the board menu and the filter already follow it. A
// popover's start edge is its button's (mirrored in Arabic: the popover's end edge on the button's), kept 4 px inside
// the window, and its top is 8 px under the button, or, when it would run past the window's foot, moved up to stand
// 4 px above it. On a narrow screen the popover fills the page's width, and only its top is the rule's.
/** Puts `shown`, a fixed popover, under `trigger`. */
export function placePopover(shown, trigger, narrow = false) {
  const at = trigger.getBoundingClientRect(), height = shown.offsetHeight;
  // A narrow screen stretches a popover across the card, except the actions menu and its panels, which keep their 232 and 304 width, clamped (#2357).
  if (!narrow || shown.matches('.card-menu-popover, .action-panel')) {
    const width = shown.offsetWidth, left = at.left;
    shown.style.left = `${Math.min(Math.max(4, left), document.documentElement.clientWidth - width - 4)}px`;
  }
  // A popover of the card's floating bar (#2551) stands 8 px above it, as the reference draws it.
  if (trigger.closest('.card-nav')) { shown.style.top = `${Math.max(4, at.top - 8 - height)}px`; return; }
  // The sticky band's Add (#2569) is measured while the band still rises into view (translateY(-8px) until `is-on`, card.css):
  // the popover stands 8 px under where the button comes to rest, so the distance still to travel is added.
  const band = trigger.closest('.card-sticky'), rising = band ? -new DOMMatrix(getComputedStyle(band).transform).m42 : 0;
  const top = at.bottom + rising + 8;
  shown.style.top = `${top + height > innerHeight - 4 ? Math.max(4, innerHeight - 4 - height) : Math.max(4, top)}px`;
}

/**
 * Stands the open card's popover under its button (`box` the open card's window), when it is the card's back. Called as
 * the card is drawn, and again when a popover's content grows after it was placed, as Attachment's Recent does once it is
 * read (#2905), so a taller popover is moved up rather than running past the window's foot. Answers whether it stood one.
 * @param {Element} box
 */
export function placeCardPopover(box) {
  const shown = box.querySelector('.popover'), trigger = shown && popoverTrigger(box);
  if (!shown || !trigger || !box.classList.contains('card-back')) return false;
  placePopover(shown, trigger, matchMedia('(max-width: 749px)').matches);
  return true;
}

/** The panels the actions menu opens (#2357), each with a back arrow to it and under the ⋯ that opened the menu. */
export const menuPanels = ['move', 'copy', 'fromTemplate', 'mirror', 'merge', 'piece', 'share'];
/** Whether the popover open is a panel the actions menu opened: `held.fromMenu` is only read for these, so a stale one never moves another popover. */
export const fromMenu = () => Boolean(held.fromMenu) && menuPanels.includes(held.popover);

/** The button a popover of the open card stands under: the part it is about, the button that opened it, or else Add. */
const stands = { move: 'list', copy: 'actions', fromTemplate: 'actions', mirror: 'actions', merge: 'actions', piece: 'actions', share: 'actions', delete: 'actions', stickers: 'nav-pu', cardPowerUps: 'nav-pu', cardAutomation: 'nav-auto' };
export function popoverTrigger(box) {
  const focus = name => box.querySelector(`[data-focus="${name}"]`);
  // The actions menu stands under the band's ⋯, and so does each panel it opens, Move too (which stands under the list chip when the chip opened it).
  if (!held.popover && held.actionsOpen) return focus('actions');
  if (fromMenu()) return focus('actions');
  // Delete asked from the archived card's banner stands under that button; from the menu it stands under the ⋯ (#2357).
  if (held.popover === 'delete' && !held.fromMenu) return focus('delete-banner') ?? focus('actions');
  // An attachment's edit or delete popover stands under the button on its row that opened it.
  if (held.popover === 'attachment' && held.editing) return focus(`${held.editing.deleting ? 'delete' : 'edit'}-${held.editing.id}`);
  if (held.popoverFor) return box.querySelector(`[data-anchor="${held.popover}:${held.popoverFor}"]`);
  // Add's own button, or the sticky one the card's band keeps in view when the first has scrolled up out of sight: above the
  // window, or, in the side peek whose body scrolls under the board's head (#3703), up under the band.
  const add = () => {
    const first = focus('add-action'), band = box.querySelector('.card-sticky.is-on');
    const out = first && first.getBoundingClientRect().bottom < (band ? band.getBoundingClientRect().bottom : 0);
    return out ? focus('add-s') ?? first : first;
  };
  // Add's own menu too (#2569): opened from the sticky band, it stands under the band's Add, not under the one scrolled away.
  if (held.popover === 'add' || held.popoverFrom === held.popover) return add();
  return focus(`${held.popover}-action`) ?? focus(held.popover) ?? focus(stands[held.popover]) ?? add();
}
/** The quick editor's popovers (fronts.css) stand on the side of their window their button is on, the one that lets the button close them again. */
export function sideOf(shown, trigger, within) {
  const card = within.getBoundingClientRect(), at = trigger.getBoundingClientRect();
  shown.dataset.side = at.left + at.width / 2 < card.left + card.width / 2 ? 'end' : 'start';
}
