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
    const width = shown.offsetWidth, left = document.documentElement.dir === 'rtl' ? at.right - width : at.left;
    shown.style.left = `${Math.min(Math.max(4, left), document.documentElement.clientWidth - width - 4)}px`;
  }
  // A popover of the card's floating bar (#2551) stands 8 px above it, as the reference draws it.
  if (trigger.closest('.card-nav')) { shown.style.top = `${Math.max(4, at.top - 8 - height)}px`; return; }
  const top = at.bottom + 8;
  shown.style.top = `${top + height > innerHeight - 4 ? Math.max(4, innerHeight - 4 - height) : Math.max(4, top)}px`;
}

// A popover whose content comes after it is drawn (Attachment's Recent, read when it opens, #2905) grows where it stood:
// it is placed again at each change of its size, so its foot never runs past the window's. One popover is kept at a time.
let resized = null, kept = null;
/** Puts `shown` under `trigger` as placePopover does, and again whenever its size changes while it is open; null stops. */
export function keepPlaced(shown, trigger = null, narrow = false) {
  resized?.disconnect();
  kept = shown && (() => { if (shown.isConnected) placePopover(shown, trigger, narrow); });
  if (!kept) return;
  // Placed now, not at the observer's first call a frame later: the redraw focuses a control inside it next, and an
  // unplaced popover would have the card scrolled to show it, moving the button it stands under.
  kept();
  resized ??= new ResizeObserver(() => kept?.());
  resized.observe(shown);
}
/** Places the kept popover again now, for a part that has just changed its content: the observer's call comes only at the next frame. */
export const placeKept = () => kept?.();

/** The panels the actions menu opens (#2357), each with a back arrow to it and under the ⋯ that opened the menu. */
export const menuPanels = ['move', 'copy', 'fromTemplate', 'mirror', 'merge', 'share'];
/** Whether the popover open is a panel the actions menu opened: `held.fromMenu` is only read for these, so a stale one never moves another popover. */
export const fromMenu = () => Boolean(held.fromMenu) && menuPanels.includes(held.popover);

/** The button a popover of the open card stands under: the part it is about, the button that opened it, or else Add. */
const stands = { move: 'list', copy: 'actions', fromTemplate: 'actions', mirror: 'actions', merge: 'actions', share: 'actions', delete: 'actions', stickers: 'nav-pu', cardPowerUps: 'nav-pu', cardAutomation: 'nav-auto' };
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
  // Add's own button, or the sticky one the card's band keeps in view when the first has scrolled out above the window.
  const add = () => { const first = focus('add-action'); return first && first.getBoundingClientRect().bottom < 0 ? focus('add-s') ?? first : first; };
  if (held.popoverFrom === held.popover) return add();
  return focus(`${held.popover}-action`) ?? focus(held.popover) ?? focus(stands[held.popover]) ?? add();
}
/** The quick editor's popovers (fronts.css) stand on the side of their window their button is on, the one that lets the button close them again. */
export function sideOf(shown, trigger, within) {
  const card = within.getBoundingClientRect(), at = trigger.getBoundingClientRect();
  shown.dataset.side = at.left + at.width / 2 < card.left + card.width / 2 === (document.documentElement.dir === 'rtl') ? 'start' : 'end';
}
