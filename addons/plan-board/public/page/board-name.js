import { canChange, el, t, visitor } from './shared.js';
import { boardId, write } from './board.js';
import { held } from './state.js';
import { toggleSwitcher } from './board-switcher.js';
import { icon } from './plan-icons.js';

// The board's name in its head (#4547): one control, the name and its arrow, that opens the Switch boards popover
// (board-switcher.js), for everyone the page is not a visitor's, who sees the name as words. It is renamed in the same
// place from the board menu's Rename board (board-menu.js), by its Members and Admins.
export const boardTitle = document.getElementById('board-name');
const words = el('bdi', { text: boardTitle.textContent });
/** The control: the switcher is placed under it, and gives the focus back to it. */
export const nameButton = visitor ? null : el('button', { type: 'button', class: 'board-name-button switcher-button', id: 'switcher-button',
  'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'switcher', onclick: event => toggleSwitcher(event.currentTarget) }, words, icon('chevDown'));
let renaming = false;
/** The name as the board has it now. The control itself stays, so the focus and an open switcher do too. */
export function drawBoardTitle() {
  if (renaming) return;
  const name = held.board?.name ?? words.textContent;
  words.textContent = name;
  // The frame's page says it in the browser's tab (#5418), so a rename made by someone else shows there too.
  if (held.board) document.title = name;
  if (nameButton) { nameButton.setAttribute('aria-label', t('boardNameSwitches', name)); nameButton.title = name; }
  const shown = nameButton ?? words;
  if (boardTitle.firstChild !== shown) boardTitle.replaceChildren(shown);
}
/** The name put in edit in its place: Enter or leaving it saves, Escape keeps the name it had. */
export function renameBoard() {
  if (!canChange || renaming || !held.board) return;
  renaming = true;
  const before = held.board.name;
  const input = el('input', { type: 'text', class: 'board-name-input', dir: 'auto', maxlength: '200', value: before, 'aria-label': t('boardName') });
  const finish = (keep, focus) => {
    if (!renaming) return;
    renaming = false;
    const named = input.value.replace(/\s+/g, ' ').trim();
    if (keep && named && named !== held.board?.name && held.board) {
      const was = held.board.name;
      held.board.name = document.title = named;
      write('PATCH', `boards/${boardId}`, { name: named }).then(made => { if (!made && held.board) { held.board.name = document.title = was; drawBoardTitle(); } });
    }
    drawBoardTitle();
    if (focus) nameButton?.focus();
  };
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true, true); }
    else if (event.key === 'Escape') { event.preventDefault(); finish(false, true); }
  });
  input.addEventListener('blur', () => finish(true, false));
  boardTitle.replaceChildren(input);
  input.focus();
  input.select();
}
drawBoardTitle();
