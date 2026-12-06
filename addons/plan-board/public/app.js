// The Plan board's page script (#1366, #1368): the Company's boards and making one, a board's lists and Plan cards, every
// write of them through the Add-on's API (behind gtmworks's gate like every request of the Add-on), its live socket and
// its keyboard shortcut.
//
// Every change anyone makes reaches everyone on the board as it happens (#1369): the board's socket carries each one once
// it is saved and in the board's activity, and the page puts it on the board. The page reads the board after its socket
// says hello, so it holds the board up to a change and takes every later one from the socket. A socket that drops is
// opened again and the board read again, so nothing made meanwhile is missed; one the gate closed because the person's
// Role, membership or session ended stays closed, as the gate refuses another or tells another Role.
//
// The board, as a person uses it (spec #1365, lines 25, 26, 30, 31): a list is added at the end, renamed in place,
// dragged by its head into a new order, archived from its menu and restored from Archived items; a Plan card is added at
// the end of a list or, from the list's menu, at its top, Enter adding it and keeping the composer open for the next;
// a card is dragged within its list or to another, and lands at the position between its new neighbours; the board
// scrolls sideways with Shift and the wheel, and by dragging its background.
//
// A list's menu (#1380, spec #1365 stories 27 and 28) acts on the whole list: add card, copy it, move it on its board or
// to another, move all its cards, sort them, archive all or the completed ones, watch it, pin it (pinned lists come
// first and stay in view while the board scrolls), collapse it to a strip, give it a colour and set a card limit, past
// which the list warns.
// 
// This file is the page's entry, a native ES module (#1701): a board's page reads the board's own modules (page/start.js),
// each area of the page in its own file under page/, and every page has the keyboard shortcuts below.
// addons/plan-board/README.md says which area lives where; a change of one area edits its file alone.
import { boardPage, canvas } from './page/shared.js';

// ---------- one board ----------
if (boardPage && canvas) await import('./page/start.js');

// ---------- keyboard shortcuts ----------
const shortcuts = document.getElementById('shortcuts');
const toggle = open => { shortcuts.hidden = !open; if (open) document.getElementById('shortcuts-close').focus(); };
document.getElementById('shortcuts-close').addEventListener('click', () => toggle(false));
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (event.key === '?') { event.preventDefault(); toggle(shortcuts.hidden); }
  else if (event.key === 'Escape' && !shortcuts.hidden) { event.preventDefault(); toggle(false); }
});
