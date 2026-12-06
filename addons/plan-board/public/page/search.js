import { api, el, t } from './shared.js';
import { chip, datesBadge } from './front-parts.js';

// The Plan board's search (#1390, spec #1365 story 76), on every page of a person's: the box at the top offers the first
// cards and boards found as the person types, and Enter opens the search page, which draws all of them, which cards it
// shows (open or archived) and their sort, and the operators' help. What is found is only what the person may see
// (store/search.mjs). The page's choices are operators of the search itself (`is:archived`, `sort:due`), so the address
// says all of it and a link to it finds the same.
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
  card.archived ? el('span', { class: 'badge search-archived', text: t('searchArchivedBadge') }) : null);
/** A board found: its name, which opens it, and its star when the person starred it. */
const boardRow = board => el('li', { class: 'search-board', 'data-board': board.id },
  el('a', { href: boardHref(board.id) }, el('bdi', { text: board.name })), board.starred ? el('span', { class: 'star', 'aria-label': t('searchStarred'), text: '★' }) : null);

// ---------- the box at the top ----------
let boxTurn = 0, typing = 0;
function closeSuggestions() { suggestions.hidden = true; box.setAttribute('aria-expanded', 'false'); }
async function suggest() {
  const q = box.value.trim(), turn = ++boxTurn;
  if (!q) { closeSuggestions(); suggestions.replaceChildren(); return; }
  let found;
  try { found = await api('GET', `search?${new URLSearchParams({ q, limit: String(offered) })}`); }
  catch (error) { found = { error }; }
  if (turn !== boxTurn) return;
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
  box.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(suggest, 200); });
  box.addEventListener('focus', () => { if (box.value.trim() && suggestions.childElementCount) { suggestions.hidden = false; box.setAttribute('aria-expanded', 'true'); } });
  // The arrows walk the links offered; Escape closes them, back in the box.
  document.getElementById('search-box').addEventListener('keydown', event => {
    const links = [...suggestions.querySelectorAll('a')];
    const at = links.indexOf(document.activeElement);
    if (event.key === 'Escape' && !suggestions.hidden) { event.preventDefault(); closeSuggestions(); box.focus(); }
    else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !suggestions.hidden && links.length) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
      if (next < 0) box.focus(); else links[Math.min(next, links.length - 1)].focus();
    }
  });
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#search-box')) closeSuggestions(); });
}

// ---------- the search page ----------
if (searchPage) {
  const input = document.getElementById('search-page-q');
  const form = document.getElementById('search-form');
  const said = document.getElementById('search-said');
  const results = document.getElementById('search-results');
  const show = document.getElementById('search-show'), sort = document.getElementById('search-sort');
  const q = new URLSearchParams(location.search).get('q') ?? '';
  /** The operator of a choice written in the search: `is:archived` or none, `sort:due` or none. */
  const operatorOf = (name, typed) => [...typed.matchAll(new RegExp(`(?:^|\\s)(-?)${name}:([a-z]+)`, 'gi'))].at(-1);
  const isArchived = typed => { const found = operatorOf('is', typed); return Boolean(found && (found[2].toLowerCase() === 'archived') !== (found[1] === '-') && found[2].toLowerCase() !== 'starred'); };
  show.value = isArchived(q) ? 'archived' : 'open';
  sort.value = ['created', 'due'].includes(operatorOf('sort', q)?.[2]?.toLowerCase()) ? operatorOf('sort', q)[2].toLowerCase() : 'edited';
  /** The search with a choice of the page written in it, in place of the one it had. */
  const withChoice = (typed, name, value) => [typed.replace(new RegExp(`(?:^|\\s)-?${name}:(${name === 'is' ? 'open|archived' : '[a-z]+'})(?=\\s|$)`, 'gi'), ' ').replace(/\s+/g, ' ').trim(), value].filter(Boolean).join(' ');
  show.addEventListener('change', () => { input.value = withChoice(input.value, 'is', show.value === 'archived' ? 'is:archived' : ''); form.requestSubmit(); });
  sort.addEventListener('change', () => { input.value = withChoice(input.value, 'sort', sort.value === 'edited' ? '' : `sort:${sort.value}`); form.requestSubmit(); });
  // An operator of the help is added to the search, the caret after it to write its value.
  for (const button of searchPage.querySelectorAll('.search-op')) button.addEventListener('click', () => {
    input.value = `${input.value.trim()} ${button.dataset.op}`.trimStart();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  (async () => {
    if (!q.trim()) { said.textContent = t('searchEmpty'); return; }
    let found;
    try { found = await api('GET', `search?${new URLSearchParams({ q })}`); }
    catch (error) { results.replaceChildren(el('p', { class: 'error', role: 'alert', text: failure(error) })); return; }
    said.textContent = [t('searchFound', String(found.cards.length), String(found.boards.length)),
      found.search.unknown.length ? t('searchUnknown', found.search.unknown.join(' ')) : ''].filter(Boolean).join(' ');
    results.replaceChildren(
      el('section', { class: 'search-section', 'aria-labelledby': 'search-cards-title' }, el('h2', { id: 'search-cards-title', text: t('searchCardsHeading') }),
        found.cards.length ? el('ul', { class: 'search-cards', id: 'search-cards' }, found.cards.map(cardRow)) : el('p', { class: 'empty', text: t('noResults') })),
      found.boards.length ? el('section', { class: 'search-section', 'aria-labelledby': 'search-boards-title' }, el('h2', { id: 'search-boards-title', text: t('searchBoardsHeading') }),
        el('ul', { class: 'search-boards', id: 'search-boards' }, found.boards.map(boardRow))) : '');
  })();
}
