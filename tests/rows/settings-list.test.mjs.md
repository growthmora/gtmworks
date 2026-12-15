file: `settings-list.test.mjs`
promise: The one search, sort and filter of Settings' long lists (#3427): the words find a row when each starts a word of what it shows, Arabic folded as Settings folds it; the first order is the list's own, an order with no compare keeps the order the rows came in, and two rows alike keep it too; a filter and the search narrow together; a choice the list does not offer is its first; every row stays in `ordered` so a list hides what a search leaves out, and a name order follows the interface's language.
runtime: 0.1 s
also guarded by: components/settings-lists.test.tsx (each list's bar in a browser)
decision: new (#3427)
