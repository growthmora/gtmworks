// A saved search (#1865) as the search page and the store both read it: the page's query as its form writes it, the words
// (`q`, without the spaces around them) and then the page's filters in the form's order, a filter left at its default not
// written. So the same search is one query however it was reached (the form, the box at the top, a link), and the page
// knows the search it is on is saved when its query is among the person's.

/** The most searches a person saves. */
export const mostSavedSearches = 50;

/** The search page's filters, in the order its form writes them (pages.mjs searchPage). */
export const searchFilters = Object.freeze(['updated', 'board', 'closed', 'starred', 'descriptions', 'sort']);

/**
 * The words and the filters of a search page's address, as the form writes them. @param {URLSearchParams} asked
 * @returns {{words:string,query:string}}
 */
export function savedSearchOf(asked) {
  const words = (asked.get('q') ?? '').trim();
  const query = new URLSearchParams({ q: words });
  for (const name of searchFilters) {
    const value = name === 'descriptions' ? (asked.getAll(name).includes('0') ? '0' : '')
      : name === 'closed' || name === 'starred' ? (asked.get(name) === '1' ? '1' : '')
      : name === 'board' ? (asked.get(name) ?? '').toLowerCase() : asked.get(name) ?? '';
    if (value) query.append(name, value);
  }
  return { words, query: query.toString() };
}
