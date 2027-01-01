import { boxes, canChange, canvas, fromButton, shortcutsOn, typing, within } from './shared.js';
import { cardOf, cardWindow, closeCard, drawCard, hovered, myself, openCard, toggleMember } from './card.js';
import { stepViewer } from './attachments.js';
import { toggleLabelNames } from './lists.js';
import { openQuick } from './quick-editor.js';
import { cardShortcut } from './shortcuts.js';
import { held } from './state.js';
import { shown } from './filter.js';
/** Whether a key writes one Latin letter, so it is read as that letter and not by its place. */
const latin = key => /^\p{Script=Latin}$/u.test(key ?? '');

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// The open card's keys (#1372, #1701): focus kept in it, and the keys that act on the card under the pointer or open.
export function keepFocusIn(event) {
  // With an attachment open in the viewer, the focus stays in the viewer.
  const box = cardWindow.querySelector(held.viewing ? '.viewer' : '.card-window') ?? cardWindow.querySelector('.card-window');
  const stops = [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
    .filter(one => !one.disabled && one.getClientRects().length && !one.closest('[aria-hidden="true"]'));
  if (!stops.length) { event.preventDefault(); return; }
  const first = stops[0], last = stops[stops.length - 1];
  if (event.shiftKey ? event.target === first || event.target === box : event.target === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
/** The open card's keys: Escape closes it, Space joins or leaves it, and the arrows go to the previous or next card of its list. */
export function cardKeys(event, card, list, archived = false) {
  if (event.key === 'Tab') return keepFocusIn(event);
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (held.viewing) { const was = `${held.viewing.from ?? 'open-'}${held.viewing.attachment}`; held.viewing = null; drawCard(); (cardWindow.querySelector(`[data-focus="${was}"]`) ?? cardWindow.querySelector('.card-window')).focus(); }
    else if (held.popover) { held.popover = null; held.popoverFor = null; held.editing = null; drawCard(); cardWindow.querySelector('.card-window').focus(); }
    else if (held.actionsOpen) { held.actionsOpen = false; drawCard(); cardWindow.querySelector('[data-focus="actions"]')?.focus(); }
    else closeCard();
    return;
  }
  if (held.viewing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); stepViewer(card, event.key === 'ArrowRight' ? 1 : -1); return; }
  // The person's setting turns the board's single-key shortcuts off (#1841); Tab and Escape still work.
  if (!shortcutsOn()) return;
  if (event.target.closest('input, textarea, select, .popover')) return;
  if (event.key === ' ' && canChange && !archived && !card.mirrorOf && event.target === event.currentTarget) { event.preventDefault(); toggleMember(card, myself); return; }
  // The letters and marks that act on a card (#1391, shortcuts.js), from the card or a button of it (#5455); Z and Shift+Z
  // are the board's, with a card open too.
  if (!archived && (event.target === event.currentTarget || fromButton(event, event.currentTarget)) && cardShortcut(event, card, list, { open: true })) { event.preventDefault(); return; }
  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
  // An archived card is out of its list: the arrows go nowhere from it, nor from among its comments.
  if (!step || archived || event.target.closest('.card-history')) return;
  // The cards the board's filter hides are passed over (#1390), the open card itself kept as the place to step from.
  const walked = list.cards.filter(one => one === card || shown(one));
  const next = walked[walked.indexOf(card) + step];
  event.preventDefault();
  if (next && !next.id.startsWith('pending-')) openCard(next.id, { replace: true });
}

// ---------- a Plan card's comments, its history and watching (#1376) ----------
// Under the open card, its history, newest first: its comments, and with Show details its other activity between
// them. Who may comment (the board's Members and Admins) writes in a box with a formatting bar, Markdown kept as it is
// typed (markdown.js draws it), and typing @ offers the board's members to mention. A comment is edited and deleted by
// its author, reacted to with emoji, replied to (the box opens mentioning its author) and linked to: its time is its
// address, c/<card>#comment-<id>, which opens the card at it. The history is read when the card opens and again when
// a change of the card comes on the board's socket. Watching the card, a list (its menu) or the board is the person's
// own; an eye marks what they watch.

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {

  // On the board: Space on a card front (with focus or under the pointer) joins or leaves it, and E opens its quick
  // editor; `;` shows or hides the labels' names on the fronts (#1378); the arrows go from a card
  // front with focus to the next or previous card of its list, and to the card at the same place in the list beside it.
  document.addEventListener('keydown', event => {
    if (held.opened || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !shortcutsOn()) return;
    // From a button too (#5455), but for Enter and Space; a box and a menu keep their keys.
    if (typing(event.target) || within(event.target, boxes) || within(event.target, 'button') && !fromButton(event)) return;
    const front = event.target.closest?.('[data-card]');
    // `;` shows the labels' names on every card front, or bars alone (#1378). The key's place is read too, so an Arabic
    // keyboard, which writes another letter there, works the same.
    // By its place only on a keyboard that writes no Latin letter there (Arabic): on AZERTY that key is M.
    if (event.key === ';' || (event.code === 'Semicolon' && !event.shiftKey && !latin(event.key))) { event.preventDefault(); toggleLabelNames(); return; }
    // E opens the quick editor of the card front with focus or under the pointer (#1378).
    if ((event.key === 'e' || event.key === 'E' || (event.code === 'KeyE' && !latin(event.key))) && !event.shiftKey && canChange) {
      // With cards selected together, E goes to what is done with them (#1391, as the reading records).
      const together = held.selected?.length ? document.querySelector('.bulk-bar button') : null;
      if (together) { event.preventDefault(); together.focus(); return; }
      const found = cardOf(front?.dataset.card ?? hovered);
      if (!found || found.card.id.startsWith('pending-')) return;
      event.preventDefault();
      openQuick(found.card.id);
      return;
    }
    if (event.key === ' ' && canChange) {
      const found = cardOf(front?.dataset.card ?? hovered);
      if (!found || found.card.id.startsWith('pending-') || found.card.mirrorOf) return;
      event.preventDefault();
      toggleMember(found.card, myself).then(() => {});
      return;
    }
    if (!front) return;
    const found = cardOf(front.dataset.card);
    if (!found) return;
    // The fronts drawn: the cards the board's filter hides are passed over (#1390).
    const lists = held.board.lists, at = lists.indexOf(found.list), drawn = list => list.cards.filter(shown), index = drawn(found.list).indexOf(found.card);
    let target = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') target = drawn(found.list)[index + (event.key === 'ArrowDown' ? 1 : -1)];
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const beside = lists[at + (event.key === 'ArrowRight' ? 1 : -1)];
      const cards = beside ? drawn(beside) : [];
      target = cards[Math.min(index, cards.length - 1)];
    } else return;
    event.preventDefault();
    if (target) canvas.querySelector(`[data-card="${target.id}"]`)?.focus();
  });
}
