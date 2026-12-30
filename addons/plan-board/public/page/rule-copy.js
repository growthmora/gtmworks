import { api, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { moreTriggers, readRules, reasonSaid, redraw } from './automation.js';

// A rule's Copy (#2595, spec #2350): a second rule of the board equal to the first, its trigger and its actions as they
// are, under a name of its own, "<name> (2)", or the first number that no rule of the board has. It is a rule made like
// any other (the store checks it again and records it), made by the Admin who copies it, so it runs as them.

/** The name a copy of `name` takes: its own, at most 100 characters, with the first "(n)" from 2 that none of `taken` has. */
export function copyName(name, taken) {
  for (let number = 2; ; number++) {
    const kept = [...name].slice(0, 100 - [...t('ruleCopyName', '', String(number))].length).join('');
    const copy = t('ruleCopyName', kept, String(number));
    if (!taken.has(copy)) return copy;
  }
}

/** The rule copied, the rules read again and the copy's own Edit given the keyboard. */
export async function copyRule(rule) {
  if (held.ruleSaving) return;
  // A button whose chosen lists are all gone (#5657) has none to copy: said, not made into one for every list.
  const kind = moreTriggers.find(one => one.of(rule.trigger)), warned = kind?.warns?.(rule.trigger);
  if (warned) { held.autoSaid = warned; redraw(); return; }
  held.ruleSaving = true;
  let made = null;
  try {
    const name = copyName(rule.name, new Set(held.rules.map(one => one.name)));
    // A rule that is off, or stopped (its switch reads off), is copied off, made so in the same write: the copy is equal to it
    // in what it does as well as in what it says, and never runs before it is turned on.
    made = await api('POST', `boards/${boardId}/rules`, { name, trigger: kind?.copied?.(rule.trigger) ?? rule.trigger, actions: rule.actions, ...rule.enabled && !rule.stopped ? {} : { enabled: false } });
    held.autoSaid = t('ruleCopied', made.name, rule.name);
  } catch (error) { held.autoSaid = reasonSaid(error.reason); } finally { held.ruleSaving = false; }
  await readRules();
  // The keyboard goes to the copy's Edit unless the person has moved on meanwhile (to a popover, say).
  if (document.activeElement === document.body || document.activeElement?.closest('#automation-panel')) document.getElementById(made ? `rule-edit-${made.id}` : `rule-copy-${rule.id}`)?.focus();
}
