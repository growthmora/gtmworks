import { api, say, t } from './shared.js';
import './workspace.js';

// The boards home's own page script (#2360): Trello's Create new board popover, opened beside its tile, and the star on a
// board's tile, the person's own (store/board-menu.mjs). The page itself is drawn by the server (pages.mjs homePage).
const createButton = document.getElementById('create-board-button');
const createPop = document.getElementById('create-board');
const createClose = document.getElementById('create-board-close');

/** Trello opens the Create board popover beside its tile, mirrored in Arabic (#2360). */
function placeCreate() {
  if (!createPop || !createButton) return;
  const tile = createButton.getBoundingClientRect();
  const width = createPop.getBoundingClientRect().width || 304;
  const height = createPop.getBoundingClientRect().height || 0;
  const wanted = document.documentElement.dir === 'rtl' ? tile.left - 8 - width : tile.right + 8;
  const left = Math.max(8, Math.min(wanted, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(tile.top, window.innerHeight - height - 8));
  createPop.style.left = `${Math.round(left)}px`;
  createPop.style.top = `${Math.round(top)}px`;
}
/** @param {boolean} open @param {boolean} [focus] whether the keyboard follows the popover */
function showCreate(open, focus = true) {
  if (!createPop || !createButton) return;
  createPop.hidden = !open;
  createButton.setAttribute('aria-expanded', String(open));
  if (!open) { if (focus) createButton.focus(); return; }
  placeCreate();
  if (focus) document.getElementById('board-name')?.focus();
}
createButton?.addEventListener('click', () => showCreate(createPop?.hidden ?? false));
// The library's photos arrive after it opens (#2458) and make it taller: placed again, its foot stays on the screen.
if (createPop) new ResizeObserver(() => { if (!createPop.hidden) placeCreate(); }).observe(createPop);
createClose?.addEventListener('click', () => showCreate(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && createPop && !createPop.hidden) { event.preventDefault(); showCreate(false); }
});
document.addEventListener('pointerdown', event => {
  if (!createPop || createPop.hidden) return;
  const target = /** @type {Node} */ (event.target);
  if (!createPop.contains(target) && !createButton?.contains(target)) showCreate(false, false);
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
    catch { button.disabled = false; say(t('saveFailed')); }
  });
}
