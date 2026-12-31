import { readOrder } from './read-order.js';
import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { showPanel } from './board-menu.js';
import { cardOf, myself, openCard } from './card.js';
import { platformsBadge } from './content-parts.js';
import { shown } from './filter.js';
import { datesBadge } from './front-parts.js';
import { when } from './activity-words.js';
import { drawShownView } from './lists.js';
import { namesSchedule, scheduled, scheduleList } from './schedule.js';
import { busyOf, reading, region } from './settled.js';
import { viewBar, viewClose } from './views.js';
import { held } from './state.js';

// Focus (#5556), a view of a board that has a content reviewer: the board's own cards by whom they wait for. What waits for
// the reviewer, what was sent back, what is on hold and what was refused come from the reviewer's own submissions and
// answers (../../store/focus.mjs), so the number here is the number in their feed; the schedule's cards are read from the
// board the page holds. It moves no card and answers nothing: a card opens at its address, and the reviewer's section opens
// their feed. The board's Filter narrows the cards listed and never a section's count.
/** The sections opened by the person that are closed until then. */
Object.assign(held, { focusOpen: new Set() });
/** What was last read, for the board and the turn it was read in; `failed` when the read did not come. */
let kept = { board: null, turn: -1, read: null, failed: false }, turn = 0;
const reads = readOrder();
region('focus', () => document.querySelector('#canvas .focus-view'));
/** Whether a board can show its Focus: it has a content reviewer. */
export const focusShown = () => Boolean(held.board?.content?.reviewer);

const isShown = () => held.view === 'focus' && focusShown();
const read = () => reading('focus', async () => {
  const mine = kept = { board: held.board, turn, read: kept.read, failed: false };
  try {
    const taken = await reads.take(() => api('GET', `boards/${boardId}/focus`), { anew: true });
    if (!taken || kept !== mine) return;
    mine.read = taken.answer;
  } catch { if (kept !== mine) return; mine.failed = true; }
  if (isShown()) drawShownView();
});
/** A change that may be about a card's content (changes.js): what Focus shows is read again while it is open. */
export function focusChanged() {
  turn++;
  if (isShown()) read();
}

/** A person's name inside a sentence, in its own direction. */
const named = name => `\u2068${name ?? t('noteSomeone')}\u2069`;
/** What an answer gave: its reasons and its note as written and how many comments on the piece, or that it gave none. */
const answered = one => [
  one.reasons.length ? el('ul', { class: 'content-reasons', 'aria-label': t('contentReasons') }, one.reasons.map(reason => el('li', { dir: 'auto', text: reason }))) : null,
  one.note ? el('p', { class: 'content-note', dir: 'auto', text: one.note }) : one.reasons.length || one.comments ? null : el('p', { class: 'content-by', text: t('contentNoReason') }),
  one.comments ? el('p', { class: 'content-by', text: t('contentCommentCount', String(one.comments)) }) : null,
  el('p', { class: 'content-by', text: t('contentAnsweredBy', named(one.by), when(one.at)) })];
/** One card of a section: its name and number, which open it, the list it is in, its date, and what the section says of it. */
const drawCard = (section, { card, list }, said = []) => el('li', { class: 'focus-card', 'data-card-id': card.id },
  el('div', { class: 'focus-card-head' },
    el('button', { type: 'button', class: 'focus-open', 'data-key': `focus-${section}-${card.id}`, onclick: () => openCard(card.id) },
      el('bdi', { text: card.name }), card.number ? el('span', { class: 'card-number', text: `#${card.number}` }) : null),
    el('span', { class: 'focus-list' }, el('bdi', { text: list.name })), platformsBadge(card), datesBadge(card)), said);
/**
 * A section: its title with how many cards it holds, and the cards the board's Filter shows. One that is `closed` until
 * opened is a disclosure the person opens, and stays as they left it while the page is open.
 */
function drawSection(name, title, cards, { closed = false, none = t('focusNone'), more = null } = {}) {
  const seen = cards.filter(one => shown(one.card)), hidden = cards.length - seen.length;
  const words = [el('span', { class: 'focus-title', id: `focus-${name}`, text: title }), el('span', { class: 'focus-count', text: String(cards.length) })];
  const body = [more, seen.length ? el('ul', { class: 'focus-cards', 'aria-labelledby': `focus-${name}` }, seen.map(one => drawCard(name, one, one.said))) : null,
    hidden ? el('p', { class: 'note', text: t('focusHidden', String(hidden)) }) : cards.length ? null : el('p', { class: 'note', text: none })];
  if (!closed) return el('section', { class: 'focus-section', 'data-section': name, 'aria-labelledby': `focus-${name}` }, el('h3', { class: 'focus-head' }, words), body);
  return el('details', { class: 'focus-section', 'data-section': name, open: held.focusOpen.has(name),
    ontoggle: event => { if (event.target.open) held.focusOpen.add(name); else held.focusOpen.delete(name); } },
  el('summary', { class: 'focus-head', 'data-key': `focus-head-${name}` }, words), body);
}
/** The board's cards a section names, as the board holds them now, each with what is said of it; one no longer among its open cards is left out. */
const onBoard = (rows, said) => rows.flatMap(row => { const found = cardOf(row.card); return found ? [{ ...found, said: said(row) }] : []; });

/** The board as Focus. */
export function drawFocus() {
  if (kept.board !== held.board || kept.turn !== turn) queueMicrotask(() => { if (isShown() && (kept.board !== held.board || kept.turn !== turn)) read(); });
  const { reviewer } = held.board.content, mine = reviewer.id === myself, known = kept.read;
  const list = scheduleList(), schedule = list ? scheduled() : null, ofSchedule = cards => cards.map(card => ({ card, list }));
  const body = !known?.reviewer
    ? [kept.failed ? el('p', { class: 'error', role: 'alert', text: t('loadFailed') }) : el('p', { class: 'empty', text: '…' }),
      kept.failed ? el('button', { type: 'button', class: 'view-button-ob', 'data-key': 'focus-again', text: t('tryAgain'), onclick: () => read() }) : null]
    : [
      kept.failed ? el('p', { class: 'error', role: 'alert', text: t('focusStale') }) : null,
      drawSection('waiting', mine ? t('focusYours') : t('contentStateWaiting', named(reviewer.name)), onBoard(known.waiting, one => [el('p', { class: 'content-by', text: t('focusSubmitted', named(one.by), when(one.at)) })]), {
        none: mine ? t('contentNoneLeft') : t('focusNoneWaits', named(reviewer.name)),
        more: mine ? el('a', { class: 'view-button-ob primary focus-feed', 'data-key': 'focus-feed', href: `b/${boardId}/content`, text: t('contentReview') }) : null }),
      drawSection('changes', t('contentStateChanges'), onBoard(known.changes, answered)),
      schedule && drawSection('scheduled', t('focusScheduled'), ofSchedule(schedule.dated)),
      drawSection('hold', t('contentStateOnHold'), onBoard(known.hold, one => [el('p', { class: 'content-note', dir: 'auto', text: one.reason }), el('p', { class: 'content-by', text: t('contentAnsweredBy', named(one.by), when(one.at)) })]), { closed: true }),
      drawSection('rejected', t('focusRejected'), onBoard(known.rejected, one => [...answered(one), one.allowed ? el('p', { class: 'content-by', text: t('contentRejectedAllowed') }) : null]), { closed: true }),
      schedule && drawSection('undated', t('focusUndated'), ofSchedule(schedule.undated), { closed: true }),
      !schedule && namesSchedule() ? el('p', { class: 'note focus-name-schedule' }, el('span', { text: t('focusNoSchedule') }),
        el('button', { type: 'button', class: 'view-button-ob', 'data-key': 'focus-schedule', text: t('focusNameSchedule'), onclick: () => showPanel('schedule') })) : null];
  return el('section', { class: 'focus-view', 'aria-busy': busyOf('focus') },
    viewBar(el('h2', { class: 'view-bar-title big', text: t('viewFocus') }), el('span', { class: 'grow' }), viewClose()),
    el('div', { class: 'focus-scroll' }, body));
}
