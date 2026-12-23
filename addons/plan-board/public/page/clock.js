import { heads } from './board-menu.js';
import { shownNow } from './filter.js';
import { followClock, today } from './follow-clock.js';
import { dueState } from './front-parts.js';
import { ageOf, draw } from './lists.js';
import { held } from './state.js';

/** When this area starts: once the filter is there, whose cards the clock changes too (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['filter'] };

// The board as time passes (#1878, #4191): which cards a due-date or activity filter shows, each card's due date gone by or
// coming up, on its front, in every view and in the Dashboard's counts, how old an aging card looks, and which day is today
// on the Calendar and the Timeline.
/** What the clock decides on the board now. */
const boardNow = () => {
  const cards = (held.board?.lists ?? []).flatMap(list => list.cards), aging = held.board?.settings?.cardAging;
  return [today(), shownNow(), ...cards.map(card => `${dueState(card.mirrorOf ? card.mirror ?? {} : card)}${aging && aging !== 'off' ? ageOf(card.touched) : ''}`)].join();
};

/** What this area sets going once every area of the page is read: the board drawn again when the clock has changed it. */
export function start() {
  // Not while a card or list is dragged or a list renamed: a later minute draws it (#1888). The open card's window is left
  // as it is: a title being written there is the person's (#1888).
  heads.push(followClock(boardNow, () => { if (!held.board || held.dragging || held.renaming != null) return false; draw(undefined, { keepCard: true }); }));
}
