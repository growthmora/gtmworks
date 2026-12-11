// A saved search (#1865) as the search page and the store both read it: the page's query as its form writes it, the words
// (`q`, without the spaces around them) and then the page's filters in the form's order, a filter left at its default not
// written. So the same search is one query however it was reached (the form, the box at the top, a link), and the page
// knows the search it is on is saved when its query is among the person's.

/** The most searches a person saves. */
export const mostSavedSearches = 50;

/** The search page's filters, in the order its form writes them (account-pages.mjs searchBody). */
const searchFilters = Object.freeze(['updated', 'board', 'closed', 'starred', 'descriptions', 'sort']);

/**
 * The page's filters as an address holds them, each '' when it is not there: descriptions turned off are `0` wherever it
 * is among the values (the form sends its hidden 0, and the box's 1 when the box is on), every other filter its first
 * value. The search's route and page, and a save, read them so (routes/search.mjs, page/search.js, savedSearchOf).
 * @param {URLSearchParams} asked @returns {Record<string,string>}
 */
export function searchFiltersOf(asked) {
  return Object.fromEntries(searchFilters.map(name => [name, name === 'descriptions' && asked.getAll(name).includes('0') ? '0' : asked.get(name) ?? '']));
}
/** A filter's value that is not its default, as the form writes it: a box checked, descriptions off, a choice made. */
const chosen = (name, value) => name === 'closed' || name === 'starred' ? value === '1' : name === 'descriptions' ? value === '0' : Boolean(value);

/**
 * The words and the filters of a search page's address, as the form writes them. @param {URLSearchParams} asked
 * @returns {{words:string,query:string}}
 */
export function savedSearchOf(asked) {
  const words = (asked.get('q') ?? '').trim();
  const query = new URLSearchParams({ q: words });
  for (const [name, value] of Object.entries(searchFiltersOf(asked))) if (chosen(name, value)) query.append(name, name === 'board' ? value.toLowerCase() : value);
  return { words, query: query.toString() };
}
