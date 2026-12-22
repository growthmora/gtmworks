import { api, notice, t } from './shared.js';
import './workspace.js';

// The boards home's own page script (#2360): Trello's Create new board popover, opened beside its tile, and the star on a
// board's tile, the person's own (store/board-menu.mjs). The page itself is drawn by the server (pages.mjs homePage).
const createButton = document.getElementById('create-board-button');
const createPop = document.getElementById('create-board');
const createClose = document.getElementById('create-board-close');

/** Trello opens the Create board popover beside its tile, mirrored in Arabic (#2360). */
function placeCreate() {
  if (!createPop || !createButton) return;
  // Opened from the head row's Create board (design-reference-layout: Home), it is a dialog in the middle of the page.
  if (opener !== createButton) {
    const width = createPop.getBoundingClientRect().width || 480;
    createPop.style.left = `${Math.round(Math.max(8, (window.innerWidth - width) / 2))}px`;
    createPop.style.top = `${Math.round(Math.min(64, window.innerHeight / 10))}px`;
    return;
  }
  const tile = createButton.getBoundingClientRect();
  const width = createPop.getBoundingClientRect().width || 304;
  const height = createPop.getBoundingClientRect().height || 0;
  const wanted = tile.right + 8;
  const left = Math.max(8, Math.min(wanted, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(tile.top, window.innerHeight - height - 8));
  createPop.style.left = `${Math.round(left)}px`;
  createPop.style.top = `${Math.round(top)}px`;
}
/** @param {boolean} open @param {boolean} [focus] whether the keyboard follows the popover */
function showCreate(open, focus = true, from = createButton) {
  if (!createPop || !createButton) return;
  if (open) opener = from ?? createButton;
  createPop.hidden = !open;
  createPop.dataset.from = opener === createButton ? 'tile' : 'head';
  opener.setAttribute('aria-expanded', String(open));
  if (!open) { if (focus) opener.focus(); return; }
  placeCreate();
  if (focus) document.getElementById('board-name')?.focus();
}
/** The button the dialog was opened from, its tile's or the head row's, which takes the focus back. */
let opener = createButton;
createButton?.addEventListener('click', () => showCreate(createPop?.hidden ?? false));
// The head row's Create board (page/menus.js), and the Create menu's Create board, which comes to `./#board-name`.
document.addEventListener('planboard:create-board', event => showCreate(createPop?.hidden ?? false, true, /** @type {CustomEvent} */ (event).detail));
// Asked for by the address, it opens once the page's last script, the menus that draw the head row, has run.
if (location.hash === '#board-name') setTimeout(() => showCreate(true, true, document.getElementById('head-create-board') ?? createButton));
// The library's photos arrive after it opens (#2458) and make it taller: placed again, its foot stays on the screen.
if (createPop) new ResizeObserver(() => { if (!createPop.hidden) placeCreate(); }).observe(createPop);
createClose?.addEventListener('click', () => showCreate(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && createPop && !createPop.hidden) { event.preventDefault(); showCreate(false); }
});
document.addEventListener('pointerdown', event => {
  if (!createPop || createPop.hidden) return;
  const target = /** @type {Node} */ (event.target);
  if (!createPop.contains(target) && !createButton?.contains(target) && !opener?.contains(target)) showCreate(false, false);
});
window.addEventListener('resize', () => { if (createPop && !createPop.hidden) placeCreate(); });

// The Create board popover's preview takes the background picked (#2360).
const preview = document.getElementById('create-preview');
for (const choice of document.querySelectorAll('input[name="background"]')) {
  choice.addEventListener('change', () => {
    const swatch = /** @type {HTMLElement} */ (choice.closest('.ground'));
    preview?.style.setProperty('--sw', getComputedStyle(swatch).background);
  });
}

// A tile's star, the person's own: the board moves to Starred boards as the page is drawn again.
for (const button of document.querySelectorAll('[data-star-board]')) {
  button.addEventListener('click', async () => {
    const starred = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    try { await api('PUT', `boards/${button.getAttribute('data-star-board')}/star`, { starred }); location.reload(); }
    catch { button.disabled = false; notice(t('saveFailed')); }
  });
}

// The Company's boards searched by name and sorted (#3704, design-reference-layout: Home): most recently active first, as
// the page draws them unsorted, least recently active, A to Z or Z to A; and the collection chosen shows at once.
const boardList = document.querySelector('#company-boards ul.boards');
const search = /** @type {HTMLInputElement|null} */ (document.getElementById('board-search'));
const sort = /** @type {HTMLSelectElement|null} */ (document.getElementById('board-sort'));
const none = document.getElementById('board-search-none');
const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
function arrange() {
  if (!boardList) return;
  const cells = [...boardList.querySelectorAll(':scope > li.btile-cell')];
  const order = sort?.value ?? 'active';
  cells.sort((one, other) => {
    const [a, b] = [one.dataset, other.dataset];
    if (order === 'az') return byName.compare(a.name ?? '', b.name ?? '');
    if (order === 'za') return byName.compare(b.name ?? '', a.name ?? '');
    const when = (b.active ?? '').localeCompare(a.active ?? '');
    return order === 'inactive' ? -when : when;
  });
  const wanted = (search?.value ?? '').trim().toLocaleLowerCase();
  for (const cell of cells) cell.hidden = Boolean(wanted) && !(cell.dataset.name ?? '').toLocaleLowerCase().includes(wanted);
  boardList.prepend(...cells);
  if (none) none.hidden = !wanted || cells.some(cell => !cell.hidden);
}
search?.addEventListener('input', arrange);
sort?.addEventListener('change', arrange);
arrange();
document.getElementById('collection-filter')?.addEventListener('change', event => /** @type {HTMLSelectElement} */ (event.target).form?.requestSubmit());
