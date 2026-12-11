// The three automations the Automation panel suggests (#2595, spec #2350), drawn from the board's own lists: each is a rule
// as the store keeps one (../rules.mjs), made with Add. A suggestion is "Added" while the board has a rule that is it,
// whatever the rule is named and whichever clock it was made on, so the mark is read from the board's rules and stays
// after a reload; a rule deleted makes it addable again. Read by the page (page/suggestions.js) and by its test.

/**
 * The suggestions for a board's open lists, in order: a card moved into the second list (the first, on a board of one) is
 * due in two days; a card marked complete moves to the last list; and the first list is sorted by due date every morning.
 * Each has its `key`, the message that names the rule it makes (`name`, with the list's name as its one value), the
 * `list` it names, and the `trigger` and `actions` of that rule. None when the board has no list.
 * @param {Array<{id:string,name:string}>} lists the board's open lists, left to right
 * @param {string} zone the clock the person's dates are set on
 */
export function suggestionsOf(lists, zone) {
  if (!lists.length) return [];
  const first = lists[0], second = lists[1] ?? first, last = lists.at(-1);
  return [
    { key: 'due', name: 'suggestionDueName', list: second,
      trigger: { kind: 'card', event: 'moved', list: second.id, by: 'anyone' },
      actions: [{ do: 'dates', which: 'due', on: 'later', amount: 2, unit: 'days', zone }] },
    { key: 'finished', name: 'suggestionFinishedName', list: last,
      trigger: { kind: 'card', event: 'completed', list: null, by: 'anyone' },
      actions: [{ do: 'move', list: last.id, at: 'bottom' }] },
    { key: 'sort', name: 'suggestionSortName', list: first,
      trigger: { kind: 'schedule', every: 'day', time: '09:00', zone, list: first.id },
      actions: [{ do: 'sort', by: 'due', order: 'asc' }] },
  ];
}

/** A value with every `zone` left out, its keys in one order, as text: two rules made on two clocks are one rule. */
const plain = value => JSON.stringify(value, (key, one) => key === 'zone' ? undefined
  : one && typeof one === 'object' && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : one);

/** Whether the board has a rule that is this suggestion: its trigger and its actions, not its name. */
export const suggestionMade = (suggestion, rules) => rules.some(rule => plain([rule.trigger, rule.actions]) === plain([suggestion.trigger, suggestion.actions]));

/** The name of the rule a suggestion makes: its message, with the list's name, at most 100 characters (../rules.mjs ruleName). */
export const suggestionName = (suggestion, say) => [...say(suggestion.name, suggestion.list.name)].slice(0, 100).join('');
