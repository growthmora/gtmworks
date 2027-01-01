import { el, t } from './shared.js';
import { answerWords, unsentWhy } from './content-parts.js';
import { enteringList, sendsToReview } from '../rule-sets.mjs';
import { held } from './state.js';

// In a list whose rule sends its cards to the board's reviewer (#5841), whether each card was sent, and why one was not: on
// its front, in its Content section and as a number. Apart from the lists' own line (entering.js), which needs the
// Automation panel: the board's fronts are drawn without it.

/** The rules that are on and act on a card entering a list, as the board says them. */
export const rulesOf = list => held.board?.entering?.rules.filter(rule => enteringList(rule.trigger, list.id)) ?? [];
export const sends = rule => sendsToReview(rule.actions);
/** Where a card stands in a list that sends to review, or null anywhere else. */
const standingOf = (card, list) => rulesOf(list).some(sends) ? held.board.entering.cards[card.id] ?? null : null;
/** A standing in words. */
const standingSaid = one => one.state ? t(one.state === 'waiting' ? 'enteringWaiting' : one.state === 'onHold' ? 'contentStateOnHold' : answerWords[one.state]) : one.why === 'sending' ? t('enteringSending') : t('enteringNot', unsentWhy(one));
/** On a card's front, whether it was sent to review; null on a card of any other list. */
export function cardSent(card, list) {
  const one = list && standingOf(card, list);
  return one ? el('p', { class: 'card-sent', dir: 'auto', 'data-sent': one.state ?? (one.why === 'sending' ? 'sending' : 'not') }, el('span', { text: standingSaid(one) })) : null;
}
/** In the open card's Content section, why it was not sent, or null. */
export function unsentNote(card, list) {
  const one = list && standingOf(card, list);
  return one?.why && one.why !== 'sending' ? el('p', { class: 'note content-unsent', 'data-why': one.why, text: standingSaid(one) }) : null;
}
/** How many of the board's cards stand in such a list and were not sent. */
export const unsentCards = () => (held.board?.lists ?? []).flatMap(list => list.cards.filter(card => { const why = standingOf(card, list)?.why; return why && why !== 'sending'; })).length;
