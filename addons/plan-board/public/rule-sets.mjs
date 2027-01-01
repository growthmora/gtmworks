// The ready-made sets of rules (#5841), and what a board's rules do with a reviewer's answer. A set is rules as the store
// keeps them (../rules.mjs), made with one press from the Automation panel (page/rule-sets.js): it names parts ("the list
// where the reviewer checks"), and the person says which list of theirs each part is. No list is found by its name, and no
// set is on a board until somebody adds it. Each rule is then the board's own, changed or turned off as any other. Read by
// the page and by its test.

/** The answers a reviewer gives, each with the event a rule hears it by (../rules.mjs `cardListens`). */
export const answerEvents = Object.freeze({ accepted: 'contentAccepted', changes: 'contentChanges', rejected: 'contentRejected' });

/**
 * The sets, each with its parts, which the person maps to lists of theirs, and its rules: a card that `enters` a part is
 * sent to the board's reviewer or marked complete (`does`), and an `answer` to a card in the part it was sent from moves
 * it on to another part (`to`).
 */
export const ruleSets = Object.freeze([
  { key: 'content', parts: ['review', 'scheduled', 'changes'], rules: [{ enters: 'review', does: { do: 'submitContent' } }, { answer: 'accepted', from: 'review', to: 'scheduled' }, { answer: 'changes', from: 'review', to: 'changes' }] },
  { key: 'team', parts: ['done'], rules: [{ enters: 'done', does: { do: 'complete', on: true } }] },
  { key: 'client', parts: ['client', 'approved'], rules: [{ enters: 'client', does: { do: 'submitContent' } }, { answer: 'accepted', from: 'client', to: 'approved' }] },
]);
/** Whether a set sends cards to the board's reviewer, who is then named before it is added. */
export const setSends = set => set.rules.some(rule => rule.does?.do === 'submitContent');
/** The answers a set moves no card for: its own screen says each, and offers a list for it. */
export const setLeaves = set => setSends(set) ? Object.keys(answerEvents).filter(answer => !set.rules.some(rule => rule.answer === answer)) : [];

/** The rule that moves a card on once its content has an answer: of one list's cards, or of any (`from` null). */
export const answerRule = (answer, to, from = null) => ({ trigger: { kind: 'card', event: answerEvents[answer], list: from, by: 'anyone' }, actions: [{ do: 'move', list: to, at: 'bottom' }] });

/**
 * The rules of a set for the lists its parts are mapped to, and for the lists named for the answers it leaves (`more`, by
 * answer, each optional): `name` is the message that names the rule, and `named` the list in it.
 * @param {any} set @param {Record<string,string>} lists @param {Record<string,string>} [more]
 */
export function setRules(set, lists, more = {}) {
  const from = lists[set.parts[0]];
  const moved = (answer, to, at) => ({ name: `ruleSetNamed_${answer}`, named: to, ...answerRule(answer, to, at) });
  return [...set.rules.map(rule => rule.enters
    ? { name: `ruleSetNamed_${rule.does.do}`, named: lists[rule.enters], trigger: { kind: 'card', event: 'added', list: lists[rule.enters], by: 'anyone' }, actions: [{ ...rule.does }] }
    : moved(rule.answer, lists[rule.to], lists[rule.from])),
  ...setLeaves(set).filter(answer => more[answer]).map(answer => moved(answer, more[answer], from))];
}
/** What is wrong with the lists chosen for a set, or null: a part with none (`missing`), or two parts that are one list, where a card answered would stay or go round (`same`). */
export function setWrong(set, lists, more = {}) {
  if (set.parts.some(part => !lists[part])) return 'missing';
  const chosen = set.parts.map(part => lists[part]);
  return new Set(chosen).size !== chosen.length || setLeaves(set).some(answer => more[answer] === chosen[0]) ? 'same' : null;
}

const running = rule => rule.enabled && !rule.stopped;
/** Whether a trigger is of a card that enters a list: made there or moved in. */
export const entering = trigger => trigger.kind === 'card' && ['added', 'created', 'moved'].includes(trigger.event);
/** Whether it is of a card that enters this list: its own, or one of any list. */
export const enteringList = (trigger, list) => entering(trigger) && (!trigger.list || trigger.list === list);
/** Whether a rule's actions send a card's content to its board's reviewer. */
export const sendsToReview = actions => actions.some(action => action.do === 'submitContent');
/** Whether a rule hears the reviewer, whom it may leave out by who it listens to (../rules.mjs `byMember`). */
const hearsReviewer = ({ trigger: { by = 'anyone' }, maker }, reviewer) => by === 'anyone' || (by.startsWith('except:') ? by !== `except:${reviewer}` : (by === 'me' ? maker?.id : by) === reviewer);

/**
 * The reviewer's answers that no rule of the board moves the card for (#5841), in order: a rule that is on, moves the card
 * to a list still there, hears that reviewer, and hears the answer wherever the card is, or in every list whose own rule sends its cards to
 * the reviewer.
 * @param {any[]} rules the board's @param {Array<{id:string}>} lists its open lists @param {string} board its id @param {string} reviewer who answers on it
 */
export function answersUnrouted(rules, lists, board, reviewer) {
  const open = new Set(lists.map(list => list.id));
  const sending = [...new Set(rules.filter(rule => running(rule) && entering(rule.trigger) && (!rule.trigger.list || open.has(rule.trigger.list)) && sendsToReview(rule.actions)).map(rule => rule.trigger.list ?? null))];
  return Object.entries(answerEvents).filter(([, event]) => {
    const moving = rules.filter(rule => running(rule) && rule.trigger.kind === 'card' && rule.trigger.event === event && hearsReviewer(rule, reviewer)
      && rule.actions.some(action => action.do === 'move' && ((action.board && action.board !== board) || open.has(action.list)))).map(rule => rule.trigger.list ?? null);
    return !(moving.includes(null) || (moving.some(list => open.has(list)) && sending.every(list => list !== null && moving.includes(list))));
  }).map(([answer]) => answer);
}
