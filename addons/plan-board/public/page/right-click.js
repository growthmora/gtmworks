import { canChange, canvas } from './shared.js';
import { held } from './state.js';
import { draw } from './lists.js';
import { openQuick } from './quick-editor.js';

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// Right-click on the board (#2536), a second door to what a button already opens, as Trello does: on a card front its
// quick editor (what E and the front's edit button open), on a list's head the list's actions (what its ⋯ opens), at the
// pointer, and on a card of the selection what is done with the cards selected (#1391). The browser keeps its own menu
// on selected text, in a text field, with Shift held, on the board's background, and wherever the person has no such
// button (a Viewer has no edit button and no ⋯). A finger's long press keeps carrying the card (touch-drag.js): only a
// mouse or a pen opens anything here.
let lastPointer = 'mouse';
/** Whether a selection covered where the pointer last went down: read then, before a press can collapse it. */
let selectedAtDown = false;
/** Whether the page's selection covers `node`; a card's text is `user-select: none`, so its text can read empty. */
const covers = node => { const picked = getSelection(); return Boolean(picked && !picked.isCollapsed && node instanceof Node && picked.containsNode(node, true)); };
/** Where the pointer last opened a list's actions, for list-menu.js placeMenu; cleared when the menu opens from its ⋯. */
Object.assign(held, { menuAt: null });

/** Whether the browser's own menu belongs where the right-click landed. */
function browsers(event) {
  if (event.shiftKey || lastPointer === 'touch' || held.dragging) return true;
  const target = event.target;
  if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
  return selectedAtDown || covers(target);
}

/** What a right-click at `event` opens, or nothing when the browser's menu stays. */
export function rightClicked(event) {
  if (event.defaultPrevented || browsers(event)) return false;
  const front = event.target.closest('[data-card]');
  if (front) {
    const id = front.dataset.card;
    if (held.selected?.includes(id)) {
      const together = document.querySelector('.bulk-bar button');
      if (!together) return false;
      together.focus();
      return true;
    }
    // The edit button's door: a Member's, on a card that has one (a pending card has none yet).
    const edit = front.querySelector(':scope > .front-edit');
    if (!canChange || !edit || held.dragged) return false;
    openQuick(id);
    return true;
  }
  const head = event.target.closest('.list-head');
  const list = head?.closest('[data-list]')?.dataset.list;
  if (!list || !head.querySelector('.list-menu-button')) return false;
  held.templateMenu = null;
  held.menu = list; held.panel = 'menu'; held.colourOpen = false; held.listAutoOpen = true; held.renaming = null;
  held.menuAt = { x: event.clientX, y: event.clientY };
  draw('.list-menu .mi');
  return true;
}

export function start() {
  document.addEventListener('pointerdown', event => { lastPointer = event.pointerType || 'mouse'; selectedAtDown = event.button === 2 && covers(event.target); }, true);
  canvas.addEventListener('contextmenu', event => { if (rightClicked(event)) event.preventDefault(); });
}
