import { api, canvas, el, t, visitor } from './shared.js';
import { boardId } from './board.js';
import { actionSaid, listName, openAutomation, redraw, ruleHeads, ruleListeners } from './automation.js';
import { icon } from '../auto-icons.mjs';
import { isolated } from './content-parts.js';
import { listLines } from './lists.js';
import { readOrder } from './read-order.js';
import { enteringList } from '../rule-sets.mjs';
import { bySaid } from './rule-editor.js';
import { cardSent, rulesOf, sends } from './sent-marks.js';
import { held } from './state.js';

/** When this area starts: its part of the Rules view is added once the panel is (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation'] };

// What a list does to a card that enters it (#5841): one plain line under its head, which opens the rules it says; and,
// in a list whose rule sends its cards to the board's reviewer, on each card whether it was sent, and why one was not (sent-marks.js). It
// comes with the board (`held.board.entering`, ../../store/entering.mjs), and is read again as the board's rules and cards
// change; a board with no such rule holds nothing and asks for nothing.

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
function listEnters(list) {
  const rules = rulesOf(list);
  if (!rules.length) return null;
  const said = lineOf(rules);
  return el('button', { type: 'button', class: 'list-enters', dir: 'auto', title: said, 'aria-label': t('enteringOpen', said, isolated(list.name)), onclick: () => openAutomation('rules', list.id) }, icon('bolt', 12), el('span', { text: said }));
}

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
/** What the board now says of its lists' rules, drawn where it changed. */
function say(now) {
  if (!held.board || JSON.stringify(held.board.entering ?? null) === JSON.stringify(now)) return;
  if (now) held.board.entering = now; else delete held.board.entering;
  redrawEntering();
  held.enteringDrawn?.();
}
const reads = readOrder();
let asked = null;
/** Read again a moment after a change, several changes at once: what the board's rules do, and where its cards stand. */
function readAgain(after = 250) {
  asked ??= setTimeout(async () => {
    asked = null;
    try {
      const taken = await reads.take(() => api('GET', `boards/${boardId}/entering`));
      if (!taken || !held.board) return;
      say(taken.answer.entering);
    } catch {
      // What was said may no longer be so: it says nothing rather than something old, until a read answers.
      say(null);
      readAgain(5000);
    }
  }, after);
}

/** Whether the Rules view was opened from a list that is still on the board. */
const listRead = () => held.board.lists.some(list => list.id === held.autoList);
export const start = () => {
  listLines.push(listEnters);
  // The Rules view read from a list's line: that list's rules alone, on or off, and the way back to them all.
  ruleHeads.push({
    only: () => listRead() ? rules => rules.filter(rule => enteringList(rule.trigger, held.autoList)) : null,
    draw: () => {
      if (!listRead()) return null;
      const any = (held.rules ?? []).some(rule => enteringList(rule.trigger, held.autoList));
      return el('div', { class: 'rules-of-list', id: 'rules-of-list' }, el('h2', { text: t('enteringRules', isolated(listName(held.autoList))) }), el('p', { class: 'note', text: t(any ? 'enteringRulesSaid' : 'enteringRulesNone') }),
        el('button', { type: 'button', class: 'btn', id: 'rules-show-all', text: t('enteringAllRules'), onclick: () => { held.autoList = null; redraw(); document.getElementById('automation-title')?.focus(); } }));
    },
  });
  if (visitor) return;
  ruleListeners.push(() => readAgain());
  /** A change of a card, anyone's (changes.js): where it stands follows it, on a board that says so. */
  held.enteringChanged = () => { if (held.board?.entering?.rules.some(sends)) readAgain(); };
};
