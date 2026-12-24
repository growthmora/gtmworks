import { readOrder } from './read-order.js';
import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { icon } from '../auto-icons.mjs';
import { placePopover } from './popover-place.js';
import { runSaid, when } from './automation.js';

// A rule's Log (#2595, spec #2350): a popover under the rule's Log button with the rule's last runs, newest first, read from
// the runs the store already keeps (store/automation.mjs ruleLog), in place of a jump to the Activity view. Each run is told as
// the Activity view tells it, with when it ran and how it went. It is the board's body, not the panel's, so the panel drawn
// again (a rule runs, a switch is turned) leaves it open: it stands under the button again, or closes when its rule is gone.
/** How many runs the popover shows. */
const shown = 10;
let open = null;

/** The rule's popover, if open. */
const box = () => document.getElementById('rule-log-popover');
/** The popover closed; its button has the keyboard back when `focus` says the person closed it. */
export function closeRuleLog(focus = false) {
  const was = open;
  open = null;
  document.removeEventListener('pointerdown', outside, true);
  box()?.remove();
  if (was) document.getElementById(`rule-log-${was.rule}`)?.setAttribute('aria-expanded', 'false');
  if (focus && was) document.getElementById(`rule-log-${was.rule}`)?.focus();
}
/** A press outside the popover and its button closes it. */
function outside(event) {
  if (!box()?.contains(event.target) && !event.target.closest?.(`#rule-log-${open?.rule}`)) closeRuleLog();
}

/** The popover's body: the runs, or why there are none. */
function body(runs, failed) {
  if (failed) return el('p', { class: 'note', role: 'alert', text: t('loadFailed') });
  if (!runs) return el('p', { class: 'note', text: t('ruleLogLoading') });
  if (!runs.length) return el('p', { class: 'note', 'data-empty': 'rule-log', text: t('ruleLogNeverRan') });
  return el('div', {}, el('p', { class: 'note' }, t('ruleLogLast', String(Math.min(runs.length, shown)))),
    el('ul', { class: 'rule-log' }, runs.slice(0, shown).map(run => el('li', { 'data-outcome': run.outcome, 'data-severity': run.severity },
      el('p', { dir: 'auto', text: runSaid(run) }), el('time', { datetime: run.at, text: when(run.at) })))));
}
/** The popover drawn (again) under its button: its head, and the body of `runs`. */
function draw(rule, runs, failed) {
  const anchor = document.getElementById(`rule-log-${rule.id}`);
  if (!anchor) { closeRuleLog(); return; }
  let shownBox = box();
  if (!shownBox) {
    shownBox = el('section', { class: 'au-pop', id: 'rule-log-popover', role: 'dialog', 'aria-label': t('ruleLogTitle', rule.name) });
    shownBox.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); closeRuleLog(true); } });
    document.body.append(shownBox);
  }
  const rereading = shownBox.contains(document.activeElement);
  shownBox.replaceChildren(el('div', { class: 'au-pop-head' }, el('h3', { text: t('ruleLogTitle', rule.name), dir: 'auto' }),
    el('button', { type: 'button', class: 'ibtn', id: 'rule-log-close', 'aria-label': t('close'), title: t('close'), onclick: () => closeRuleLog(true) }, icon('close'))),
  el('div', { class: 'au-pop-body' }, body(runs, failed)));
  anchor.setAttribute('aria-expanded', 'true');
  placePopover(shownBox, anchor, innerWidth < 750);
  if (rereading) document.getElementById('rule-log-close')?.focus();
}
const runReads = readOrder();
/** The rule's runs read, newest first; the popover is drawn again with them while it is still the one open. */
async function read(rule) {
  const mine = open;
  let runs = null, failed = false;
  try { const taken = await runReads.take(() => api('GET', `boards/${boardId}/rules/log?rule=${rule.id}`), { anew: true }); if (!taken) return; runs = taken.answer; } catch { failed = true; }
  if (open === mine && mine) draw(rule, runs, failed);
}

/** The Log button's press: its rule's popover opens under it, or, when it is the one open, closes. */
export function toggleRuleLog(rule) {
  if (open?.rule === rule.id) { closeRuleLog(true); return; }
  closeRuleLog();
  open = { rule: rule.id };
  document.addEventListener('pointerdown', outside, true);
  draw(rule, null, false);
  document.getElementById('rule-log-close')?.focus();
  read(rule);
}
/** The panel drawn again: the popover stands under its button again, or closes when the button is gone. */
export function keepRuleLog() {
  if (!open) return;
  const rule = held.rules?.find(one => one.id === open.rule);
  const anchor = document.getElementById(`rule-log-${open.rule}`);
  if (!rule || !anchor) { closeRuleLog(); return; }
  anchor.setAttribute('aria-expanded', 'true');
  if (box()) placePopover(box(), anchor, innerWidth < 750);
}
/** The rules read again (a rule ran): the popover's runs are read again with them. */
export function refreshRuleLog() {
  const rule = open && held.rules?.find(one => one.id === open.rule);
  if (rule) read(rule);
}
