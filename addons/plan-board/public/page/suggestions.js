import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { icon } from '../auto-icons.mjs';
import { actionSaid, mayChange, readRules, reasonSaid, triggerSaid, zone } from './automation.js';
import { suggestionMade, suggestionName, suggestionsOf } from '../suggestions.mjs';

// The Automation panel's Suggestions (#2595, spec #2350): three automations drawn from the board's lists, each added with
// one press as a rule the pressing Admin makes (the store's own, so what it may be is checked as any rule's), and "Added"
// for as long as the board has that rule (../suggestions.mjs says which). Everyone who opens the panel reads them; only the
// board's Admins add.

/** A suggestion made as a rule of the board, then the rules read again with it marked Added. */
async function add(suggestion) {
  // One rule for one press: a second press while the first is saved makes no second rule.
  if (held.ruleSaving) return;
  held.ruleSaving = true;
  const name = suggestionName(suggestion, t);
  try {
    await api('POST', `boards/${boardId}/rules`, { name, trigger: suggestion.trigger, actions: suggestion.actions });
    held.autoSaid = t('suggestionMade', name);
  } catch (error) { held.autoSaid = reasonSaid(error.reason); } finally { held.ruleSaving = false; }
  await readRules();
  // The keyboard goes to the suggestion unless the person has moved on meanwhile (to a popover, say).
  if (document.activeElement === document.body || document.activeElement?.closest('#automation-panel')) document.getElementById(`suggestion-${suggestion.key}`)?.focus();
}

/** One suggestion: the rule it makes in words, and Add, or Added once the board has it. */
function suggestionItem(suggestion, made) {
  const says = `${triggerSaid(suggestion.trigger)}: ${suggestion.actions.map(actionSaid).join(t('ruleJoiner'))}`;
  return el('li', { class: 'rule au-suggestion', id: `suggestion-${suggestion.key}`, tabindex: '-1', 'data-suggestion': suggestion.key, 'data-made': String(made) },
    el('p', { class: 'rule-says', dir: 'auto', text: says }),
    el('div', { class: 'row' }, made ? el('span', { class: 'au-suggestion-added' }, icon('check'), el('span', { text: t('suggestionAdded') }))
      : mayChange() && el('button', { type: 'button', class: 'btn btn-primary', 'aria-label': t('suggestionAddLabel', says), text: t('suggestionAdd'), onclick: () => add(suggestion) })));
}

/** The Suggestions view: its title and lede, then the three, or why there are none. */
export function drawSuggestions(main) {
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('suggestionsTitle') })),
    el('p', { class: 'st-lede', text: t('suggestionsSaid') }));
  if (!held.rules) { main.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  const suggestions = suggestionsOf(held.board.lists, zone());
  if (!suggestions.length) { main.append(el('p', { class: 'empty', 'data-empty': 'suggestions', text: t('suggestionsNoLists') })); return; }
  main.append(el('ul', { class: 'rules au-suggestions' }, suggestions.map(suggestion => suggestionItem(suggestion, suggestionMade(suggestion, held.rules)))));
}
