import { api, boardPage, canvas, el, say, t, visitor } from './shared.js';
import { boardId } from './board.js';
import { tools } from './sharing.js';
import { heads } from './board-menu.js';
import { drawTable } from './table-view.js';
import { drawCalendar } from './calendar-view.js';
import { drawMap, mapShown } from './map-view.js';
import { drawTimeline, leaveTimeline } from './timeline.js';
import { drawDashboard, leaveDashboard } from './dashboard.js';
import { draw } from './lists.js';
import { held } from './state.js';

/** When this area starts: its switcher goes after the board's tools, and it draws with the board's head after the filter's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['filter'] };

// A board's views (#1387, spec #1365 stories 68 to 70): the switcher in the board's head, and the Table or Calendar
// view drawn in the board's place from the same read, every change anyone makes drawn in it as on the board. The view a
// person leaves a board in is theirs alone, saved with them (store/views.mjs), so the board opens in it again on any
// device; a visitor's stays on their page. A Drawer has its one list and the Board view alone. The Timeline and the
// Dashboard (#1388) keep what is open in them until the person leaves for another view. The Map view (#1389) is offered
// while the board has the Map on (`offered`); off, a board left in it shows the Board view.
const views = [
  { name: 'board', word: 'viewBoard' },
  { name: 'table', word: 'viewTable', draw: drawTable },
  { name: 'calendar', word: 'viewCalendar', draw: drawCalendar },
  { name: 'timeline', word: 'viewTimeline', draw: drawTimeline, leave: leaveTimeline },
  { name: 'dashboard', word: 'viewDashboard', draw: drawDashboard, leave: leaveDashboard },
  { name: 'map', word: 'viewMap', draw: drawMap, offered: mapShown },
];
const offeredViews = () => views.filter(view => !view.offered || view.offered());
/** The view the board is shown in: until the board is first read, the one the person last left it in. */
Object.assign(held, { view: null });
const shownView = () => held.board?.drawer ? views[0] : offeredViews().find(view => view.name === held.view) ?? views[0];

const switcher = el('div', { class: 'view-switch', id: 'view-switch', role: 'group', 'aria-label': t('views') });
// The person's choices are saved one after another, so the last one is the one kept.
let saving = Promise.resolve();

/** The board shown in another view. */
function choose(name) {
  if (shownView().name === name) return;
  shownView().leave?.();
  held.view = name;
  // What is open on the board's own lists is let go: it is not drawn in another view.
  held.composer = null; held.menu = null; held.renaming = null; held.addingList = false;
  canvas.scrollTo?.({ left: 0, top: 0 });
  drawSwitcher();
  draw();
  switcher.querySelector(`[data-view="${name}"]`)?.focus();
  say(t('viewShown', t(shownView().word)));
  if (visitor || !boardPage.dataset.person) return;
  saving = saving.then(() => api('PUT', `boards/${boardId}/view`, { view: name }).catch(() => say(t('saveFailed'))));
}
function drawSwitcher() {
  switcher.hidden = !held.board || held.board.drawer;
  const shown = shownView().name;
  // The keyboard on a view's button stays on it when the board is drawn again.
  const focused = switcher.contains(document.activeElement) ? document.activeElement.dataset.view : null;
  switcher.replaceChildren(...offeredViews().map(view => el('button', { type: 'button', class: 'view-button', 'data-view': view.name, 'aria-pressed': String(view.name === shown),
    text: t(view.word), onclick: () => choose(view.name) })));
  if (focused) switcher.querySelector(`[data-view="${focused}"]`)?.focus();
}

/**
 * The board drawn in the view it is shown in, other than the Board view: the view's element, or null for the Board view,
 * which lists.js draws itself.
 */
export function drawView() {
  if (!held.board) return null;
  held.view ??= held.board.you?.view ?? 'board';
  const view = shownView();
  canvas.dataset.view = view.name;
  return view.draw ? view.draw() : null;
}

/** What this area sets going once every area of the page is read: the switcher, drawn with the board's head. */
export function start() {
  switcher.hidden = true;
  // After the board's tools, not before them: the Visibility control keeps its place, on top of the Share dialog and
  // clear of the board menu's drawer, however wide the board's name.
  tools.after(switcher);
  heads.push(drawSwitcher);
}
/** The control a view asks the keyboard to go to once it is drawn next (its `data-key`), as a form it opens. */
let asked = null;
/** @param {string} key */
export function focusNext(key) { asked = key; }
/**
 * Where the keyboard is in a view, to put it back once the view is drawn again (someone's change, or the person's own):
 * on the control of the same `data-key`, or the one the view asked for (`focusNext`). Returns what puts it back.
 */
export function keepViewFocus() {
  const active = document.activeElement, kept = active?.closest?.('#canvas [data-key]')?.dataset.key;
  const key = asked ?? kept;
  asked = null;
  // Typing in a box goes on where the caret was.
  const caret = key === kept && active?.matches?.('input[type="text"]') ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
  return () => {
    const again = key ? canvas.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
    again?.focus();
    if (again && caret) again.setSelectionRange(...caret);
  };
}
