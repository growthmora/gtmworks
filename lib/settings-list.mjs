import { startsWords } from './arabic-search.mjs';

// The one search, sort and filter every long list of Settings shares (#3427; Hermes Desktop's catalogue filter bar is
// its model): a list names how its rows read (`text`, what each row shows: its name and its short line), its orders
// (`sorts`, the first the list's own) and its filters (`filters`, beside "All", which is always first). The words typed
// find a row when each starts a word of what the row shows, as Find a setting and the Apps search do (arabic-search). An
// order whose `compare` is null keeps the rows in the order they came. Nothing chosen is kept: each visit opens the list
// in its own order (decision 0208).

/** An order by the text a row is known by, in the reader's language. @param {(item:any)=>string} of */
export const byText = of => (a, b) => String(of(a) ?? '').localeCompare(String(of(b) ?? ''), undefined, { sensitivity: 'base', numeric: true });

/** What a list shows for its choices. */
export function listView(items, spec, { query = '', sort, filter } = {}) {
 const order = spec.sorts.find(each => each.key === sort) ?? spec.sorts[0];
 const kept = (spec.filters ?? []).find(each => each.key === filter);
 const words = String(query ?? '').trim();
 const found = items.filter(item => (!kept || kept.keep(item)) && (!words || startsWords(spec.text(item), words)));
 // Array.prototype.sort is stable, so rows that compare alike stay in the order they came.
 const shown = order?.compare ? [...found].sort(order.compare) : found;
 return { shown, total: items.length, sort: order?.key ?? '', filter: kept?.key ?? 'all', narrowed: !!words || !!kept };
}
