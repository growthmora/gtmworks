import { boardPage, canvas, el, t } from './shared.js';
import { boardId } from './board.js';
import { draw } from './lists.js';
import { heads } from './board-menu.js';
import { held } from './state.js';

// A board's views (#1388, spec #1365 story 68): the switcher beside the board's name, and the view drawn in the lists'
// place. Board is its lists; each other view is an area of its own that adds itself to `views` as it is read (the
// Timeline, timeline.js; the Dashboard, dashboard.js), with its word, and its `draw()`, which fills the canvas from the
// board as the page holds it, so a view follows every change of the board as the lists do. The view chosen is in the
// board's address (`?view=timeline`), so a link opens the board in it; a card opened and closed keeps it there.
/** @type {Array<{name:string,word:string,draw?:()=>void,leave?:()=>void}>} */
export const views = [{ name: 'board', word: 'viewBoard' }];
const asked = new URL(location.href).searchParams.get('view');
Object.assign(held, { view: asked ?? 'board' });
const current = () => views.find(view => view.name === held.view) ?? views[0];
/** The view's name in the address, or none for the Board. */
const keepInAddress = () => {
  const url = new URL(location.href);
  if (!url.pathname.endsWith(`/b/${boardId}`)) return;
  if (held.view === 'board') url.searchParams.delete('view'); else url.searchParams.set('view', held.view);
  if (url.href !== location.href) history.replaceState(history.state, '', url);
};
/** Switches the board to a view, and draws it. @param {string} name */
export function showView(name) {
  if (name === held.view) return;
  current().leave?.();
  held.view = name;
  keepInAddress();
  draw();
  switcher.querySelector('[aria-pressed="true"]')?.focus();
}
const switcher = el('nav', { class: 'views', id: 'views', 'aria-label': t('views') });
function drawSwitcher() {
  // A person's Drawer (#1394) is one list, with no other view.
  if (held.board?.drawer) { switcher.remove(); return; }
  if (!switcher.isConnected) boardPage.querySelector('.board-head')?.insertBefore(switcher, document.getElementById('board-tools'));
  const showing = current().name;
  switcher.replaceChildren(...views.map(view => el('button', { type: 'button', class: 'view-button', 'data-view': view.name, 'aria-pressed': String(view.name === showing),
    text: t(view.word), onclick: () => showView(view.name) })));
}
// The canvas is the view's: a view other than Board draws itself there, and says which it is for its look (views.css).
held.drawView = () => {
  const view = held.board?.drawer ? views[0] : current();
  canvas.dataset.view = view.name;
  if (!view.draw) return false;
  // What had the focus in the view is drawn again with it, where it named itself (`data-focus`), so a change of the
  // board drawn under the person's hands leaves them where they were.
  const focused = canvas.contains(document.activeElement) ? document.activeElement?.closest('[data-focus]')?.dataset.focus : null;
  const typed = focused && document.activeElement.matches('input[type="text"]') ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  view.draw();
  const again = focused ? canvas.querySelector(`[data-focus="${CSS.escape(focused)}"]`) : null;
  if (again) { again.focus(); if (typed) again.setSelectionRange(...typed); }
  return true;
};
heads.push(drawSwitcher);
addEventListener('planboard:address', keepInAddress);
