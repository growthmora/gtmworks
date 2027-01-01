import { api, canvas, el, t, visitor } from './shared.js';
import { boardId } from './board.js';
import { actionSaid, listName, openAutomation, redraw, ruleHeads, ruleListeners } from './automation.js';
import { icon } from '../auto-icons.mjs';
import { answerWords, unsentWhy } from './content-parts.js';
import { readOrder } from './read-order.js';
import { entering, rulesEntering } from '../rule-sets.mjs';
import { bySaid } from './rule-editor.js';
import { held } from './state.js';

/** When this area starts: its part of the Rules view is added once the panel is (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation'] };

// What a list does to a card that enters it (#5841): one plain line under its head, which opens the rules it says; and,
// in a list whose rule sends its cards to the board's reviewer, on each card whether it was sent, and why one was not. It
// comes with the board (`held.board.entering`, ../../store/entering.mjs), and is read again as the board's rules and cards
// change; a board with no such rule holds nothing and asks for nothing.

const rulesOf = list => held.board?.entering ? rulesEntering(held.board.entering.rules.map(rule => ({ ...rule, enabled: true })), list.id) : [];
/** An action in words. A list of another board is known once the Automation panel has read it; until then the board is all there is to say. */
const does = action => ['move', 'copy'].includes(action.do) && action.board && action.board !== held.board.id && !held.ruleBoardLists[action.board]
  ? t(action.do === 'move' ? 'enteringMoveAway' : 'enteringCopyAway') : actionSaid(action);
/** What a list's rules do to a card that enters it, in one line: the same way in, by the same person, said once. @param {any[]} rules */
function lineOf(rules) {
  const ways = new Map();
  for (const { trigger, actions } of rules) {
    const head = bySaid(trigger.by, t(`enteringHead_${trigger.event}`));
    ways.set(head, [...ways.get(head) ?? [], ...actions.map(does)]);
  }
  return [...ways].map(([head, done]) => t('enteringDoes', head, [...new Set(done)].join(t('ruleJoiner')))).join(' · ');
}
/** The line under a list's head, or null on a list with no such rule. */
export function listEnters(list) {
  const rules = rulesOf(list);
  if (!rules.length) return null;
  const said = lineOf(rules);
  return el('button', { type: 'button', class: 'list-enters', dir: 'auto', title: said, 'aria-label': t('enteringOpen', said, `\u2068${list.name}\u2069`), onclick: () => openAutomation('rules', list.id) }, icon('bolt', 12), el('span', { text: said }));
}

const sends = rule => rule.actions.some(action => action.do === 'submitContent');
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

/** What was said of a list or a card put in the place of what is, where it stands: nothing else of the board is drawn again, so what a person is doing in it stays. */
function put(box, old, now, place) {
  if (!old && !now) return;
  if (old && now && old.isEqualNode(now)) return;
  const had = old?.contains(document.activeElement);
  if (old && now) old.replaceWith(now); else if (old) old.remove(); else place(now);
  if (had) (now ?? box.querySelector('.list-menu-button, .list-name'))?.focus();
}
function redrawEntering() {
  for (const list of held.board.lists) {
    const box = canvas.querySelector(`.lists > [data-list="${list.id}"]:not(.collapsed)`);
    if (!box) continue;
    put(box, box.querySelector(':scope > .list-enters'), listEnters(list), now => box.querySelector(':scope > .list-head').after(now));
    for (const card of list.cards) {
      const front = box.querySelector(`[data-card="${card.id}"]:not(.separator-card)`);
      if (front) put(front, front.querySelector(':scope > .card-sent'), cardSent(card, list), now => front.append(now));
    }
  }
}
const reads = readOrder();
let asked = null;
/** Read again a moment after a change, several changes at once: what the board's rules do, and where its cards stand. */
function readAgain() {
  asked ??= setTimeout(async () => {
    asked = null;
    try {
      const taken = await reads.take(() => api('GET', `boards/${boardId}/entering`));
      if (!taken || !held.board) return;
      const was = JSON.stringify(held.board.entering ?? null);
      if (taken.answer.entering) held.board.entering = taken.answer.entering; else delete held.board.entering;
      if (was === JSON.stringify(taken.answer.entering)) return;
      redrawEntering();
      held.enteringDrawn?.();
    } catch { /* what was read stays until the next change or the board read again */ }
  }, 250);
}

export const start = () => {
  // The Rules view read from a list's line: that list's rules alone, on or off, and the way back to them all.
  ruleHeads.push({
    only: () => held.autoList && listName(held.autoList) !== '…' ? rules => rules.filter(rule => entering(rule.trigger) && (!rule.trigger.list || rule.trigger.list === held.autoList)) : null,
    draw: () => {
      if (!held.autoList || listName(held.autoList) === '…') return null;
      const any = (held.rules ?? []).some(rule => entering(rule.trigger) && (!rule.trigger.list || rule.trigger.list === held.autoList));
      return el('div', { class: 'rules-of-list', id: 'rules-of-list' }, el('h2', { text: t('enteringRules', `\u2068${listName(held.autoList)}\u2069`) }), el('p', { class: 'note', text: t(any ? 'enteringRulesSaid' : 'enteringRulesNone') }),
        el('button', { type: 'button', class: 'btn', id: 'rules-show-all', text: t('enteringAllRules'), onclick: () => { held.autoList = null; redraw(); document.getElementById('automation-title')?.focus(); } }));
    },
  });
  if (visitor) return;
  ruleListeners.push(readAgain);
  /** A change of a card, anyone's (changes.js): where it stands follows it, on a board that says so. */
  held.enteringChanged = () => { if (held.board?.entering?.rules.some(sends)) readAgain(); };
};
