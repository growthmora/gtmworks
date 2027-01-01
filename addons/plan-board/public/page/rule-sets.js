import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { actionSaid, listName, listOptions, mayChange, moreViews, readRules, reasonSaid, redraw, ruleHeads, triggerSaid } from './automation.js';
import { answerRule, answersUnrouted, ruleSets, setLeaves, setRules, setSends, setWrong } from '../rule-sets.mjs';
import { suggestionMade } from '../suggestions.mjs';
import { isolated } from './content-parts.js';
import { reviewerPicker } from './rule-review.js';
import { icon } from '../auto-icons.mjs';
import { held } from './state.js';

/** When this area starts: its part of the Rules view follows the list's own (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['automation', 'entering', 'rule-review'] };

// The Automation panel's ready-made sets (#5841, ../rule-sets.mjs): each row says what happens to a card and asks for one
// of the board's own lists; no list is chosen for the person, by its name or otherwise. A set that sends to review says
// who reviews the board's content, or asks for them when there is nobody, and says which answers it moves no card for,
// with a list to choose for each. And, in the Rules view of a board with a reviewer, the answers no rule moves a card for.

/** What the person has chosen in each set, kept while the panel is open: the lists of its parts, those for the answers it leaves, and the reviewer. @type {Record<string,{lists:Record<string,string>,more:Record<string,string>,reviewer:string}>} */
const chosen = {};
const choiceOf = key => chosen[key] ??= { lists: {}, more: {}, reviewer: '' };
/** A name for a rule a set makes, with its list's, at most 100 characters (../../rules.mjs ruleName). */
const nameOf = rule => [...t(rule.name, listName(rule.named))].slice(0, 100).join('');
/** A list still open, or none: one archived or moved away since it was chosen is chosen again. */
const openOnly = lists => Object.fromEntries(Object.entries(lists).filter(([, id]) => held.board.lists.some(list => list.id === id)));

/** The rules sent together, so a set is on the board whole or not at all; those the board has already are not made twice. */
async function add(body, said, focus) {
  // One set for one press: a second press while the first is saved makes no second one.
  if (held.ruleSaving) return;
  held.ruleSaving = true;
  let made = null;
  try { made = await api('POST', `boards/${boardId}/rules/set`, body); held.autoSaid = said; }
  catch (error) { held.autoSaid = reasonSaid(error.reason); } finally { held.ruleSaving = false; }
  await readRules();
  if (document.activeElement === document.body || document.activeElement?.closest('#automation-panel')) document.getElementById(focus)?.focus();
  return made;
}
/** One line of a set: what happens, and the list it happens in. */
const listLine = (id, word, now, first, chose) => el('label', { class: 'rule-field rule-set-line', for: id }, el('span', { text: t(word) }),
  el('select', { id, disabled: !mayChange(), onchange: event => { chose(event.target.value); redraw(); document.getElementById(id)?.focus(); } }, [['', t(first)], ...listOptions()].map(([key, text]) => el('option', { value: key, selected: key === (now ?? ''), text }))));
function drawSet(set) {
  const choice = choiceOf(set.key), lists = openOnly(choice.lists), more = openOnly(choice.more), sends = setSends(set), reviewer = held.board.content?.reviewer;
  const id = part => `rule-set-${set.key}-${part}`, wrong = setWrong(set, lists, more), name = t(`ruleSet_${set.key}`);
  const rules = wrong ? [] : setRules(set, lists, more), fresh = rules.filter(rule => !suggestionMade(rule, held.rules));
  const problem = wrong ? t(wrong === 'same' ? 'ruleSetSame' : 'ruleSetMissing') : !fresh.length ? t('ruleSetHas') : sends && !reviewer && !choice.reviewer ? t('ruleSetNoReviewer') : '';
  const press = async () => {
    const made = await add({ rules: fresh.map(rule => ({ name: nameOf(rule), trigger: rule.trigger, actions: rule.actions })), ...sends && !reviewer ? { reviewer: choice.reviewer } : {} }, t('ruleSetAdded', name), id('title'));
    if (made) delete chosen[set.key];
  };
  return el('li', { class: 'rule rule-set', 'data-set': set.key }, el('h2', { id: id('title'), tabindex: '-1', text: name }),
    set.parts.map(part => listLine(id(part), `ruleSetPart_${part}`, lists[part], 'ruleSetPick', list => { choice.lists[part] = list; })),
    sends && (reviewer ? el('p', { class: 'note', id: id('reviewer'), text: t('ruleReviewerNamed', isolated(reviewer.name)) })
      : mayChange() && reviewerPicker(id('reviewer'), choice.reviewer, person => { choice.reviewer = person; redraw(); document.getElementById(id('reviewer'))?.focus(); })),
    setLeaves(set).map(answer => listLine(id(answer), `ruleSetLeaves_${answer}`, more[answer], 'ruleSetStay', list => { choice.more[answer] = list; })),
    rules.length > 0 && el('ul', { class: 'rule-set-rules' }, rules.map(rule => el('li', { 'data-made': String(!fresh.includes(rule)) }, !fresh.includes(rule) && icon('check', 12), el('span', { dir: 'auto', text: `${triggerSaid(rule.trigger)}: ${rule.actions.map(actionSaid).join(t('ruleJoiner'))}` })))),
    mayChange() && el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn btn-primary', id: id('add'), disabled: Boolean(problem), 'aria-label': t('ruleSetAddLabel', name), 'aria-describedby': problem ? id('problem') : undefined, text: t('ruleSetAdd'), onclick: press }),
      problem && el('span', { class: 'note', id: id('problem'), text: problem })));
}
/** The view of the sets: what one is, then each. */
function drawRuleSets(main) {
  main.append(el('div', { class: 'au-head' }, el('h1', { id: 'automation-title', tabindex: '-1', text: t('ruleSets') })), el('p', { class: 'note', text: t('ruleSetsSaid') }));
  if (!mayChange()) main.append(el('p', { class: 'note', text: reasonSaid('adminOnly') }));
  if (!held.rules) { main.append(el('p', { class: 'empty', text: t('rulesLoading') })); return; }
  if (!held.board.lists.length) { main.append(el('p', { class: 'empty', text: t('ruleSetsNoLists') })); return; }
  main.append(el('ul', { class: 'rules rule-sets' }, ruleSets.map(drawSet)));
}

/** The list chosen for each answer no rule routes. @type {Record<string,string>} */
const routes = {};
/** In the Rules view, each answer no rule moves the card for, and a rule to add for it; null when there is nothing of it to say. */
function drawUnrouted() {
  if (!held.rules || held.autoList || !held.board.content?.reviewer) return null;
  const left = answersUnrouted(held.rules, held.board.lists, held.board.id, held.board.content.reviewer.id);
  if (!left.length) return null;
  return el('section', { class: 'answers-unrouted', id: 'answers-unrouted', 'aria-labelledby': 'answers-unrouted-title' }, el('h2', { id: 'answers-unrouted-title', tabindex: '-1', text: t('answersUnrouted') }),
    el('ul', {}, left.map(answer => {
      const id = `answer-${answer}`, to = openOnly(routes)[answer] ?? '';
      const press = async () => { if (await add({ rules: [{ name: nameOf({ name: `ruleSetNamed_${answer}`, named: to }), ...answerRule(answer, to) }] }, t('ruleMadeRunning'), 'automation-title')) delete routes[answer]; };
      return el('li', { 'data-answer': answer }, el('p', { text: t(`answerUnrouted_${answer}`) }),
        mayChange() && el('div', { class: 'row' }, listLine(id, 'answerMoveTo', to, 'ruleSetPick', list => { routes[answer] = list; }),
          el('button', { type: 'button', class: 'btn', id: `${id}-add`, disabled: !to, 'aria-label': t(`answerAddLabel_${answer}`), text: t('answerAdd'), onclick: press })));
    })));
}
export const start = () => { moreViews.sets = drawRuleSets; ruleHeads.push({ draw: drawUnrouted }); };
