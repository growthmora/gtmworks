import { api, el, locale, t } from './shared.js';
import { chip, datesBadge } from './front-parts.js';
import { folded } from '../folded.mjs';
import { searchFiltersOf } from '../saved-searches.mjs';

// The Plan board's search (#1390, spec #1365 story 76), on every page of a person's: the box at the top offers the first
// cards and boards found as the person types, and Enter opens the search page, which draws all of them with its own
// filters and the operators' help. What is found is only what the person may see (store/search.mjs). The page's filters
// are fields of its form, so its address holds them and a link to it finds the same.
const box = document.getElementById('search-q');
const suggestions = document.getElementById('search-suggestions');
const searchPage = document.getElementById('search-page');
/** How many cards and boards the box offers. */
const offered = 5;
/** A Plan card's address, or a board's, under the Add-on. */
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
const boardName = board => board.drawer ? t('drawer') : board.name;
const searchHref = q => `search?q=${encodeURIComponent(q)}`;
/** What a search failed with, in the person's words. */
const failure = error => t(error?.reason === 'searchTooLong' ? 'searchTooLong' : 'searchFailed');

/** A card found: its name, which opens it, its labels, where it is, its dates, and whether it is archived. */
const cardRow = card => el('li', { class: 'search-card', 'data-card': card.id },
  el('a', { href: cardHref(card.id), class: 'search-card-name' }, el('bdi', { text: card.name })),
  card.labels.length ? el('span', { class: 'front-labels' }, card.labels.map(label => chip(label))) : null,
  el('span', { class: 'note search-where' }, t('searchWhere', '⁨' + card.list.name + '⁩', '⁨' + boardName(card.board) + '⁩')),
  datesBadge(card),
  card.archived ? el('span', { class: 'badge search-archived', text: t('searchArchivedBadge') }) : null,
  card.board.closed ? el('span', { class: 'badge search-closed', text: t('searchClosedBadge') }) : null);
/** How long ago, in the person's words: "3 days ago". */
const ago = iso => {
  const seconds = (Date.parse(iso) - Date.now()) / 1000, say = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const [unit, size] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(seconds) >= size) return say.format(Math.round(seconds / size), unit);
  return say.format(Math.round(seconds), 'second');
};
/** A board found: its name, which opens it, its star when the person starred it, when it was last updated and whether it is closed. */
const boardRow = board => el('li', { class: 'search-board', 'data-board': board.id },
  el('a', { href: boardHref(board.id) }, el('bdi', { text: board.name })), board.starred ? el('span', { class: 'star', 'aria-label': t('searchStarred'), text: '★' }) : null,
  board.updated ? el('span', { class: 'note search-updated', text: t('searchUpdated', ago(board.updated)) }) : null,
  board.closed ? el('span', { class: 'badge search-closed', text: t('searchClosedBadge') }) : null);

// ---------- the box at the top ----------
let boxTurn = 0, typing = 0, dismissed = false, offeredFor = null;
// Closed, an answer or a wait still pending does not open them again (#1878); closed by Escape, neither does the focus
// coming back to the box, only typing does.
function closeSuggestions(escaped = false) { clearTimeout(typing); boxTurn++; if (escaped) dismissed = true; suggestions.hidden = true; box.setAttribute('aria-expanded', 'false'); }
async function suggest() {
  const q = box.value.trim(), turn = ++boxTurn;
  if (!q) { closeSuggestions(); suggestions.replaceChildren(); return; }
  let found;
  try { found = await api('GET', `search?${new URLSearchParams({ q, limit: String(offered) })}`); }
  catch (error) { found = { error }; }
  if (turn !== boxTurn) return;
  offeredFor = q;
  const all = el('a', { href: searchHref(q), class: 'search-all', text: t('searchAll') });
  suggestions.replaceChildren(...(found.error ? [el('p', { class: 'note', text: failure(found.error) })] : [
    found.cards.length ? el('section', {}, el('h2', { text: t('searchCardsHeading') }), el('ul', { class: 'search-cards' }, found.cards.map(cardRow))) : null,
    found.boards.length ? el('section', {}, el('h2', { text: t('searchBoardsHeading') }), el('ul', { class: 'search-boards' }, found.boards.map(boardRow))) : null,
    !found.cards.length && !found.boards.length ? el('p', { class: 'note', text: t('noResults') }) : null].filter(Boolean)), all);
  suggestions.hidden = false;
  box.setAttribute('aria-expanded', 'true');
}
/** Puts the focus in the search box (`/`). */
export function focusSearch() { box?.focus(); box?.select(); }

if (box && suggestions) {
  box.addEventListener('input', () => { dismissed = false; clearTimeout(typing); typing = setTimeout(suggest, 200); });
  // Back in the box, what it offered is shown again when it was offered for what the box holds; else it is looked up (#1888).
  box.addEventListener('focus', () => {
    if (dismissed || !box.value.trim()) return;
    if (offeredFor === box.value.trim() && suggestions.childElementCount) { suggestions.hidden = false; box.setAttribute('aria-expanded', 'true'); }
    else suggest();
  });
  // The arrows walk the links offered; Escape closes them, back in the box.
  document.getElementById('search-box').addEventListener('keydown', event => {
    const links = [...suggestions.querySelectorAll('a')];
    const at = links.indexOf(document.activeElement);
    if (event.key === 'Escape' && !suggestions.hidden) { event.preventDefault(); closeSuggestions(true); box.focus(); }
    else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !suggestions.hidden && links.length) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
      if (next < 0) box.focus(); else links[Math.min(next, links.length - 1)].focus();
    }
  });
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#search-box')) closeSuggestions(); });
}

// ---------- the search page ----------
/** How many cards the page shows at first, and how many more each Show more adds. */
const shownAtOnce = 25;
if (searchPage) {
  const input = document.getElementById('search-page-q');
  const form = document.getElementById('search-form');
  const said = document.getElementById('search-said');
  const results = document.getElementById('search-results');
  const asked = new URLSearchParams(location.search);
  const q = asked.get('q') ?? '';
  const descriptions = document.getElementById('search-descriptions'), descriptionsOff = document.getElementById('search-descriptions-off');
  // The filters as the address holds them.
  for (const name of ['updated', 'sort']) form.elements[name].value = asked.get(name) ?? '';
  for (const name of ['closed', 'starred']) form.elements[name].checked = asked.get(name) === '1';
  descriptions.checked = !asked.getAll('descriptions').includes('0');
  const closedSaid = () => { const box = document.getElementById('search-closed'); box.title = box.checked ? t('searchClosed') : t('searchClosedOff'); };
  closedSaid();
  // Descriptions turned off are sent as 0; turned on, as nothing (the default).
  const descriptionsSent = () => { descriptionsOff.disabled = descriptions.checked; };
  descriptionsSent();
  // Only the filters chosen go in the address: a choice left at its default is not sent.
  form.addEventListener('submit', () => {
    descriptionsSent();
    descriptions.disabled = true;
    for (const choice of form.querySelectorAll('select')) choice.disabled = !choice.value;
  });
  // A filter changed searches again.
  for (const control of form.querySelectorAll('select, input[type="checkbox"]')) control.addEventListener('change', () => { descriptionsSent(); closedSaid(); if (input.value.trim()) form.requestSubmit(); });
  document.getElementById('search-clear').addEventListener('click', () => {
    form.elements.updated.value = ''; form.elements.board.value = ''; form.elements.sort.value = '';
    form.elements.closed.checked = false; form.elements.starred.checked = false; descriptions.checked = true;
    descriptionsSent(); closedSaid();
    if (input.value.trim()) form.requestSubmit();
  });
  // The board filter offers the person's boards by name: the ones they opened lately first, then all of them, then the
  // closed ones (#1866, #1878).
  const boardChoice = form.elements.board, boardFind = document.getElementById('search-board-find');
  const boardGroups = () => [...boardChoice.querySelectorAll('optgroup')];
  const filterBoards = () => {
    const keyword = folded(boardFind.value.trim());
    for (const option of boardChoice.querySelectorAll('option')) if (option.value) option.hidden = Boolean(keyword) && !folded(option.textContent).includes(keyword);
    for (const group of boardGroups()) group.hidden = ![...group.querySelectorAll('option')].some(option => !option.hidden);
  };
  boardFind.addEventListener('input', filterBoards);
  // Its closed boards too, so a search of closed boards keeps the board it was narrowed to (#1878).
  Promise.all([api('GET', 'boards'), api('GET', 'boards?recent=1'), api('GET', 'boards?closed=1')]).then(([open, recent, closed]) => {
    const choice = board => el('option', { value: board.id, text: board.name });
    const boards = open.filter(board => !board.template);
    const viewed = recent.filter(board => !board.template);
    if (viewed.length) boardChoice.append(el('optgroup', { label: t('searchRecentBoards') }, viewed.map(choice)));
    if (boards.length) boardChoice.append(el('optgroup', { label: t('searchBoardsHeading') }, boards.map(choice)));
    if (closed.length) boardChoice.append(el('optgroup', { label: t('searchClosedBadge') }, closed.filter(board => !board.template).map(choice)));
    boardChoice.value = asked.get('board') ?? '';
    filterBoards();
  }, () => {});
  // An operator of the help is added to the search, the caret after it to write its value.
  for (const button of searchPage.querySelectorAll('.search-op')) button.addEventListener('click', () => {
    input.value = `${input.value.trim()} ${button.dataset.op}`.trimStart();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    // As typing does, so what listens to the box (the save button, page/saved-searches.js) reads its new words.
    input.dispatchEvent(new Event('input'));
  });
  let limit = shownAtOnce, pageTurn = 0;
  const read = async () => {
    const turn = ++pageTurn;
    if (!q.trim()) { said.textContent = t('searchEmpty'); return; }
    const filters = Object.fromEntries(Object.entries(searchFiltersOf(asked)).filter(([, value]) => value));
    let found;
    try { found = await api('GET', `search?${new URLSearchParams({ q, limit: String(limit), ...filters })}`); }
    catch (error) { if (turn === pageTurn) results.replaceChildren(el('p', { class: 'error', role: 'alert', text: failure(error) })); return; }
    // Only the latest answer is drawn: an older one, of fewer cards, may come after it (#1878).
    if (turn !== pageTurn) return;
    said.textContent = [t('searchFound', String(found.cards.length), String(found.boards.length)),
      found.search.unknown.length ? t('searchUnknown', found.search.unknown.join(' ')) : ''].filter(Boolean).join(' ');
    if (!found.cards.length && !found.boards.length) { results.replaceChildren(el('p', { class: 'empty', id: 'search-nothing', text: t('searchNothing') })); return; }
    results.replaceChildren(...[
      found.cards.length ? el('section', { class: 'search-section', 'aria-labelledby': 'search-cards-title' }, el('h2', { id: 'search-cards-title', text: t('searchCardsHeading') }),
        el('ul', { class: 'search-cards', id: 'search-cards' }, found.cards.map(cardRow)),
        // An answer without `most` (an Add-on before #1888) pages on as before.
        found.cards.length < limit ? null : limit >= (found.most ?? Infinity) ? el('p', { class: 'note', id: 'search-most', text: t('searchMost', String(found.most)) })
          : el('button', { type: 'button', id: 'search-more', text: t('searchShowMore'), onclick: () => { limit = Math.min(limit + shownAtOnce, found.most ?? Infinity); read(); } })) : null,
      found.boards.length ? el('section', { class: 'search-section', 'aria-labelledby': 'search-boards-title' }, el('h2', { id: 'search-boards-title', text: t('searchBoardsHeading') }),
        el('ul', { class: 'search-boards', id: 'search-boards' }, found.boards.map(boardRow))) : null].filter(Boolean));
  };
  read();
}
