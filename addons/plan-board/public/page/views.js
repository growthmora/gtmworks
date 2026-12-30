import { api, boardPage, canvas, el, notice, say, t, visitor } from './shared.js';
import { boardId } from './board.js';
import { tools } from './sharing.js';
import { heads } from './board-menu.js';
import { drawTable, leaveTable } from './table-view.js';
import { drawCalendar } from './calendar-view.js';
import { drawMap, leaveMap, mapShown } from './map-view.js';
import { drawTimeline, leaveTimeline } from './timeline.js';
import { drawFocus, focusShown } from './focus-view.js';
import { drawDashboard, leaveDashboard } from './dashboard.js';
import { draw } from './lists.js';
import { held } from './state.js';

/** When this area starts: its switcher goes after the board's title, and it draws with the board's head after the filter's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['filter'] };

// A board's views (#1387, spec #1365 stories 68 to 70; Trello's look from spec #2350): the switcher in the board's head,
// drawn as Trello's 50 px icon button that opens its 304 px popover, and the Focus, Table, Calendar, Timeline, Dashboard or Map
// view in the board's place from the same read, every change anyone makes drawn in it as on the board. The view a person
// leaves a board in is theirs alone, saved with them (store/views.mjs), so the board opens in it again on any device; a
// visitor's stays on their page. The Timeline and the Dashboard
// (#1388) keep what is open in them until the person leaves for another view. The Map view (#1389) is offered while the
// board has the Map on (`offered`); off, a board left in it shows the Board view. Focus (#5556) is offered on a board that
// has a content reviewer.
const views = [
  { name: 'board', word: 'viewBoard', icon: 'board' },
  { name: 'focus', word: 'viewFocus', icon: 'focus', draw: drawFocus, offered: focusShown },
  { name: 'table', word: 'viewTable', icon: 'table', draw: drawTable, leave: leaveTable },
  { name: 'calendar', word: 'viewCalendar', icon: 'calendar', draw: drawCalendar },
  { name: 'timeline', word: 'viewTimeline', icon: 'timeline', draw: drawTimeline, leave: leaveTimeline },
  { name: 'dashboard', word: 'viewDashboard', icon: 'dashboard', draw: drawDashboard, leave: leaveDashboard },
  { name: 'map', word: 'viewMap', icon: 'mapPin', draw: drawMap, leave: leaveMap, offered: mapShown },
];
const offeredViews = () => views.filter(view => !view.offered || view.offered());
/** The view the board is shown in: until the board is first read, the one the person last left it in. */
Object.assign(held, { view: null });
const shownView = () => offeredViews().find(view => view.name === held.view) ?? views[0];

// The views' own line icons (16 px box, 1.5 px stroke), drawn by us, as the approved prototype draws them.
const path = 'http://www.w3.org/2000/svg';
const ICONS = {
  board: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6.2 2.5v11M9.8 2.5v11"/>',
  focus: '<circle cx="8" cy="8" r="5.75"/><circle cx="8" cy="8" r="1.75"/>',
  table: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M2 10h12M6 6.5V13"/>',
  calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5 2v3M11 2v3"/>',
  timeline: '<path d="M2.5 4h6M5 8h8M3.5 12h5.5"/>',
  dashboard: '<path d="M2.6 11.5a5.4 5.4 0 1 1 10.8 0"/><path d="m8 11.25 2.6-3.1"/><circle cx="8" cy="11.25" r=".7" fill="currentColor"/>',
  mapPin: '<path d="M8 14s4.5-4.1 4.5-7.6a4.5 4.5 0 0 0-9 0C3.5 9.9 8 14 8 14z"/><circle cx="8" cy="6.4" r="1.6"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  chevronDown: '<path d="m4 6 4 4 4-4"/>',
  chevronLeft: '<path d="m10 4-4 4 4 4"/>',
  chevronRight: '<path d="m6 4 4 4-4 4"/>',
  chevronUp: '<path d="m4 10 4-4 4 4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  minus: '<path d="M3 8h10"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.1 1.3"/>',
  grip: '<path d="M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01"/>',
  circle: '<circle cx="8" cy="8" r="6"/>',
  checkCircle: '<circle cx="8" cy="8" r="6"/><path d="m5.2 8.2 1.9 1.9 3.8-4.2"/>',
  more: '<path d="M4 8h.01M8 8h.01M12 8h.01"/>',
  fullscreen: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  card: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11"/>',
  list: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M5 6h6M5 10h4"/>',
};
/**
 * An icon of the views, in a span of its own so a caller can keep it: `name` is a key of ICONS, `extra` a class.
 * @param {keyof typeof ICONS} name @param {string} [extra]
 */
export function viewIcon(name, extra = '') {
  const svg = document.createElementNS(path, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (extra) svg.setAttribute('class', extra);
  svg.innerHTML = ICONS[name] ?? '';
  return svg;
}

/** The switcher's button, as Trello draws it: 50 px, the icon of the view the board is open in, and a chevron. */
const iconSlot = el('span', { class: 'views-icon' });
/** The shown view's word beside its icon, as the layout draws the button ("Board ⌄", #3702). */
const wordSlot = el('span', { class: 'views-word', 'aria-hidden': 'true' });
const viewsButton = el('button', { type: 'button', class: 'views-button', id: 'views-button', 'aria-haspopup': 'true', 'aria-expanded': 'false',
  'aria-controls': 'views-menu', 'aria-label': t('views'), title: t('views') }, iconSlot, wordSlot, viewIcon('chevronDown'));
const menu = el('div', { class: 'views-menu', id: 'views-menu', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'views-menu-title', hidden: true });
const place = el('div', { class: 'views-place' }, viewsButton, menu);
// The person's choices are saved one after another, so the last one is the one kept.
let saving = Promise.resolve();

/** The switcher's popover, as Trello draws it: a title, then each view with its icon, the one shown marked. */
function drawMenu() {
  const shown = shownView().name;
  menu.replaceChildren(
    el('p', { class: 'views-menu-title', id: 'views-menu-title', text: t('views') }),
    el('div', { class: 'views-menu-list', role: 'group', 'aria-labelledby': 'views-menu-title' },
      offeredViews().map(view => el('button', { type: 'button', class: 'views-item', 'data-view': view.name, 'aria-current': view.name === shown ? 'page' : undefined,
        onclick: () => choose(view.name) }, viewIcon(view.icon), el('span', { class: 'fill', text: t(view.word) })))),
    // Workspace views (#3702, TRELLO-GAPS c/views): the Table and the Calendar of every board the person reads, the
    // Company views page, one press from here. A visitor, who has no person, has none.
    ...visitor || !boardPage.dataset.person ? [] : [el('p', { class: 'views-menu-title', id: 'views-menu-workspace', text: t('workspaceViews') }), el('div', { class: 'views-menu-list', role: 'group', 'aria-labelledby': 'views-menu-workspace' },
      [['table', 'table', 'workspaceTable'], ['calendar', 'calendar', 'workspaceCalendar']].map(([name, glyph, word]) => el('a', { class: 'views-item', href: `views?view=${name}` },
        viewIcon(glyph), el('span', { class: 'fill', text: t(word) }))))]);
}
function openMenu() {
  if (!held.board) return;
  drawMenu();
  menu.hidden = false;
  viewsButton.setAttribute('aria-expanded', 'true');
  menu.querySelector('[aria-current="page"]')?.focus();
}
/** Closed, the keyboard back on its button when it was there. */
function closeMenu(back = false) {
  if (menu.hidden) return;
  menu.hidden = true;
  viewsButton.setAttribute('aria-expanded', 'false');
  if (back) viewsButton.focus();
}
/** The board shown in another view. */
function choose(name) {
  closeMenu();
  if (shownView().name === name) { viewsButton.focus(); return; }
  shownView().leave?.();
  held.view = name;
  // What is open on the board's own lists is let go: it is not drawn in another view.
  held.composer = null; held.menu = null; held.renaming = null; held.addingList = false;
  canvas.scrollTo?.({ left: 0, top: 0 });
  drawSwitcher();
  draw();
  viewsButton.focus();
  say(t('viewShown', t(shownView().word)));
  if (visitor || !boardPage.dataset.person) return;
  saving = saving.then(() => api('PUT', `boards/${boardId}/view`, { view: name }).catch(() => notice(t('saveFailed'))));
}
/** The Board view again, from a view's own close button. */
function showBoard() { choose('board'); }
/** A view's close button, as Trello draws it: the X at the panel's top end. */
export const viewClose = () => el('button', { type: 'button', class: 'view-close', 'aria-label': t('closeView'), title: t('closeView'), onclick: () => showBoard() }, viewIcon('close'));
/** The 49 px bar over a view, its controls at the start and its close at the end. */
export const viewBar = (...children) => el('div', { class: 'view-bar' }, ...children);
/** A step button of a view's bar: Previous, Today or Next. */
export const viewStep = (label, name, onclick) => el('button', { type: 'button', class: 'view-button-ob sq', 'aria-label': label, title: label, onclick }, viewIcon(name));
/** A step of a view's bar with its word, as Today. */
export const viewBarButton = (label, onclick) => el('button', { type: 'button', class: 'view-button-ob', text: label, onclick });
/** A choice of a view's bar: Trello's 32 px select, arrow and all. */
export const viewSelect = (label, value, options, change) => el('span', { class: 'view-select-wrap' },
  el('select', { class: 'view-select', 'aria-label': label, onchange: event => change(event.target.value) },
    options.map(([name, said]) => el('option', { value: name, selected: name === value, text: said }))),
  viewIcon('chevronDown', 'select-chevron'));
/** A view's floating Add: Trello's 32 px button at the panel's foot. */
export const viewFab = (label, onclick, key) => el('button', { type: 'button', class: 'view-fab', 'data-key': key, onclick }, viewIcon('plus'), el('span', { text: label }));

function drawSwitcher() {
  place.hidden = !held.board;
  iconSlot.replaceChildren(viewIcon(shownView().icon));
  wordSlot.textContent = t(shownView().word);
  const focused = menu.contains(document.activeElement) ? document.activeElement.dataset.view : null;
  drawMenu();
  if (focused) menu.querySelector(`[data-view="${focused}"]`)?.focus();
}

/**
 * The board drawn in the view it is shown in, other than the Board view: the view's white panel, or null for the Board
 * view, which lists.js draws itself.
 */
export function drawView() {
  if (!held.board) return null;
  held.view ??= held.board.you?.view ?? 'board';
  const view = shownView();
  canvas.dataset.view = view.name;
  if (!view.draw) return null;
  const body = view.draw();
  return body && el('section', { class: `view-panel view-panel-${view.name}`, 'aria-label': t(view.word) }, body);
}

/** What this area sets going once every area of the page is read: the switcher, drawn with the board's head. */
export function start() {
  place.hidden = true;
  // Right after the board's name, where Trello draws its Views button, before the role and the board's tools.
  const star = document.getElementById('star-button');
  if (star) star.after(place); else tools.before(place);
  heads.push(drawSwitcher);
  viewsButton.addEventListener('click', () => { if (menu.hidden) openMenu(); else closeMenu(); });
  // A press outside the switcher closes it; Escape closes it and leaves the keyboard on its button.
  document.addEventListener('pointerdown', event => { if (!menu.hidden && !event.target.closest('.views-place')) closeMenu(); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || menu.hidden) return;
    event.preventDefault();
    closeMenu(true);
  });
  // The switcher's popover is pinned under its button; a board drawn again while it is open keeps the keyboard in it.
  document.addEventListener('keydown', event => {
    if (menu.hidden || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...menu.querySelectorAll('.views-item')];
    const at = items.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  });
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
