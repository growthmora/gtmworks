import { api, notice, t } from './shared.js';
import { openCreateBoard, toggleCreateBoard } from './create-board.js';
import './workspace.js';
import { holds, compareNames } from '../folded.mjs';
import { named } from '../meant.mjs';

// The boards home's own page script (#2360): Trello's Create new board popover, opened beside its tile
// (create-board.js), and the star on a board's tile, the person's own (store/board-menu.mjs). The page itself is drawn by the server (pages.mjs homePage).
const createButton = document.getElementById('create-board-button');
createButton?.addEventListener('click', () => toggleCreateBoard(createButton));
// Asked for by the address, as an old link did (`./#board-name`), it opens once the page's last script, the menus that draw
// the head row, has run.
if (createButton && location.hash === '#board-name') setTimeout(() => openCreateBoard(document.getElementById('head-create-board') ?? createButton));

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
function arrange() {
  if (!boardList) return;
  const cells = [...boardList.querySelectorAll(':scope > li.btile-cell')];
  const order = sort?.value ?? 'active';
  cells.sort((one, other) => {
    const [a, b] = [one.dataset, other.dataset];
    if (order === 'az') return compareNames(a.name ?? '', b.name ?? '');
    if (order === 'za') return compareNames(b.name ?? '', a.name ?? '');
    const when = (b.active ?? '').localeCompare(a.active ?? '');
    return order === 'inactive' ? -when : when;
  });
  const wanted = (search?.value ?? '').trim();
  const found = named(cells, wanted, (cell, words) => holds(cell.dataset.name, words));
  for (const cell of cells) cell.hidden = !found.includes(cell);
  boardList.prepend(...cells);
  if (none) none.hidden = !wanted || cells.some(cell => !cell.hidden);
}
search?.addEventListener('input', arrange);
sort?.addEventListener('change', arrange);
arrange();
document.getElementById('collection-filter')?.addEventListener('change', event => /** @type {HTMLSelectElement} */ (event.target).form?.requestSubmit());
