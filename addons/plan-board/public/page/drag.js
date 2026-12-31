import { canvas, moveOf, placedAmong, putBack } from './shared.js';
import { current, currentList, idle, listOf, write } from './board.js';

import { draw, warnPast } from './lists.js';
import { closeOpenMenu, placeListAt } from './list-menu.js';
import { held } from './state.js';
import { carriedCopy, scrollNearEdges, whenHeld } from './touch-drag.js';
import { writeTimer } from './timings.js';

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// Dragging a list or a Plan card, and moving through a wide board (#1368, #1701).
// A finger picks a list or a card up when held still on it a moment (touch-drag.js, #1397), and carried near the board's
// side or a list's top or bottom, the board or the list scrolls, so it reaches a list or a place off the screen.
export function startDrag(event, source, kind) {
  if (event.button !== 0) return;
  if (kind === 'list' && event.target.closest('input, .list-menu-button')) return;
  // A card front's own controls (its complete box, edit button and links) and a press with Shift, which selects it, drag nothing (#1378).
  if (kind === 'card' && (event.shiftKey || event.target.closest('.front-act'))) return;
  whenHeld(event, touch => carry(event, source, kind, touch));
}
function carry(event, source, kind, touch) {
  const startX = event.clientX, startY = event.clientY;
  // Where in it the person took hold, read at the press: the board drawn again since may show it elsewhere (#5765).
  const grabbed = source.getBoundingClientRect(), offsetX = startX - grabbed.left, offsetY = startY - grabbed.top;
  const drawnNow = () => canvas.querySelector(kind === 'card' ? `[data-card="${source.dataset.card}"]` : `[data-list="${source.dataset.list}"]`);
  let ghost = null, at = { x: startX, y: startY }, stopScrolling = () => {}, pickedFrom = null;
  const begin = () => {
    // Where it was picked up: let go there again, nothing is saved (a hold that never moved keeps its place among cards
    // a filter hides).
    pickedFrom = { parent: source.parentElement, next: source.nextElementSibling };
    ghost = carriedCopy(source);
    if (kind === 'list') ghost.style.height = `${source.getBoundingClientRect().height}px`;
    source.classList.add('is-drag-src');
    document.body.classList.add('dragging');
    held.dragging = true;
    ghost.style.transform = `translate(${at.x - offsetX}px, ${at.y - offsetY}px) rotate(2deg)`;
    // Near the board's side or a list's end they scroll toward it while anything is carried (#3702: by a mouse or a pen
    // too, as Trello does), so a card reaches a list off the screen.
    stopScrolling = scrollNearEdges(() => [{ element: canvas, axis: 'x' }, ...(kind === 'card' ? [{ element: source.closest('[data-cards]'), axis: 'y' }] : [])],
      () => at, () => { if (kind === 'card') placeCard(at.x, at.y); else placeList(at.x); });
  };
  const move = moved => {
    if (moved.pointerId !== event.pointerId) return;
    at = { x: moved.clientX, y: moved.clientY };
    if (!ghost) {
      if (Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) return;
      // The board was drawn again since the press (a read of it answered, someone else's change): the press carries the
      // list or the card the board shows now, by its id (ADR 0064); one that left the board drags nothing (#5765).
      if (!source.isConnected) source = drawnNow();
      if (!source) return stopFollowing();
      begin();
    }
    ghost.style.transform = `translate(${moved.clientX - offsetX}px, ${moved.clientY - offsetY}px) rotate(2deg)`;
    if (kind === 'card') placeCard(moved.clientX, moved.clientY); else placeList(moved.clientX);
  };
  // Put before `next` in `parent`, and left alone where it already stands: putting it there again at each step of the
  // pointer made the browser lay the whole board out again (#5319).
  const stand = (parent, next) => { if (source.parentElement !== parent || source.nextElementSibling !== next) parent.insertBefore(source, next); };
  const placeCard = (x, y) => {
    const target = [...canvas.querySelectorAll('.list')].find(list => { const box = list.getBoundingClientRect(); return x >= box.left && x <= box.right; });
    const cards = target?.querySelector('[data-cards]');
    if (!cards) return;
    const next = [...cards.querySelectorAll('.card')].find(card => card !== source && card.getBoundingClientRect().top + card.offsetHeight / 2 > y);
    stand(cards, next ?? null);
  };
  // A list is dragged among the lists of its own group: the pinned ones, or the others after them.
  const placeList = x => {
    const lists = source.parentElement;
    const pinned = source.classList.contains('pinned');
    const group = [...lists.querySelectorAll(':scope > .list')].filter(list => list.classList.contains('pinned') === pinned);
    const next = group.find(list => {
      if (list === source) return false;
      const box = list.getBoundingClientRect(), middle = box.left + box.width / 2;
      return x < middle;
    });
    const end = pinned ? lists.querySelector(':scope > .list:not(.pinned), :scope > .add-list') : lists.querySelector(':scope > .add-list');
    stand(lists, next ?? end);
  };
  // Let go, the list or the card is saved where it was dropped; a drag the browser cancels saves nothing and puts it back.
  const stopFollowing = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    stopFollowing();
    if (!ghost) return;
    stopScrolling();
    ghost.remove();
    document.body.classList.remove('dragging');
    held.dragging = false;
    // Others' changes held while it was dragged, once the drop is on its way.
    queueMicrotask(idle);
    // The click that ends a drag on a list's name does not also start renaming it.
    held.dragged = true;
    setTimeout(() => { held.dragged = false; }, 0);
    // Cancelled, drawn again under it (its source is gone), or let go where it was picked up: nothing is saved.
    if (ended.type === 'pointercancel' || !source.isConnected) return draw();
    if (source.parentElement === pickedFrom.parent && source.nextElementSibling === pickedFrom.next) return draw();
    if (kind === 'card') dropCard(source); else dropList(source);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  // A finger held still has picked it up already, where it is (unless the board was drawn again while it was held).
  if (touch) { if (source.isConnected) begin(); else stopFollowing(); }
}
function dropCard(source) {
  const id = source.dataset.card, to = source.closest('[data-cards]').dataset.cards;
  const from = held.board.lists.find(list => list.cards.some(card => card.id === id));
  const card = from.cards.find(one => one.id === id);
  const order = [...source.parentElement.querySelectorAll('.card')].map(one => one.dataset.card);
  const index = order.indexOf(id);
  const target = listOf(to);
  const others = target.cards.filter(one => one.id !== id);
  const drawnBefore = others.find(one => one.id === order[index - 1]);
  const drawnAfter = others.find(one => one.id === order[index + 1]);
  // With the board's filter on (#1390) the fronts are some of the list's cards: the card lands right after the one drawn
  // before it, or right before the one drawn after it; dropped where no other front is drawn, at the list's end.
  // Saved between its neighbours in the whole list, hidden ones too, so a reload keeps its place (moveCardTo, #1878).
  moveCardTo(card, target, drawnBefore ? others.indexOf(drawnBefore) + 1 : drawnAfter ? others.indexOf(drawnAfter) : others.length);
}
/**
 * A Plan card moved to the place `index` among the other cards of a list of its board (#1368), drawn there at once and
 * saved at the position between its new neighbours: a card dropped on the board, or a row of the Table view moved
 * (#1387). Returns false when it is already there.
 */
export function moveCardTo(card, target, index) {
  const from = held.board.lists.find(list => list.cards.includes(card));
  const was = from.cards.indexOf(card);
  if (from === target && was === index) { draw(); return false; }
  // Timed from the drop to the card drawn in its place, and to its save (#3419).
  const timed = writeTimer('move');
  from.cards.splice(was, 1);
  card.list = target.id;
  target.cards.splice(index, 0, card);
  if (target !== from) warnPast(target);
  draw();
  // The position is worked out when the write's turn comes, from the nearest neighbour saved on each side by then; a
  // move the store refuses puts the card back, so a later move anchors on saved ones (#1908).
  const placed = placedAmong(target.cards, index);
  const owns = moveOf(card);
  write('PATCH', () => `cards/${card.id}`, () => ({ list: target.id, position: placed() }))
    .then(made => {
      // The card and lists the board holds by the time the answer comes, a read meanwhile having drawn new ones (#3082).
      const now = current(card);
      if (made) now.position = made.position;
      else if (owns()) { putBack(now, currentList(from).cards, currentList(target).cards); now.list = from.id; draw(); }
      timed(made);
    });
  return true;
}
function dropList(source) {
  const list = listOf(source.dataset.list);
  // Its place among the lists of its group (pinned or not), where it was dropped.
  const order = [...source.parentElement.querySelectorAll(':scope > .list')].filter(one => one.classList.contains('pinned') === list.pinned).map(one => one.dataset.list);
  placeListAt(list, order.indexOf(list.id), null);
}

// ---------- who is on the board, and who sees it (#1370) ----------
// The board's visibility, beside its name: an Admin changes it from its menu, anyone else reads it. The Share dialog
// lists the board's members with their role; an Admin invites a person of the Company by name or email with a role,
// keeps the board's invite link, changes a member's role, removes one and answers requests to join; a member leaves
// the board; someone who reads the board but is not on it asks to join.

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {

  // ---------- moving through a wide board ----------
  // Shift and the wheel move it sideways, the wheel's forward toward the board's end, whichever way the page reads.
  canvas.addEventListener('wheel', event => {
    if (!event.shiftKey) return;
    const amount = event.deltaY || event.deltaX;
    if (!amount) return;
    event.preventDefault();
    canvas.scrollBy({ left: amount });
  }, { passive: false });
  // Dragging the board's background (not a list or a card) moves it the way the pointer goes.
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    if (event.target !== canvas && !event.target.matches('.lists')) return;
    event.preventDefault();
    // Held back, the press moves no focus: with a chat beside the board the keyboard would stay in the chat, so the board
    // takes it, out of whatever field had it here before (#5455).
    if (!document.hasFocus()) { window.focus(); document.activeElement?.blur(); }
    const startX = event.clientX, startLeft = canvas.scrollLeft;
    canvas.classList.add('panning');
    const move = moved => { canvas.scrollLeft = startLeft - (moved.clientX - startX); };
    const end = () => { canvas.classList.remove('panning'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
  // A press outside an open list menu closes it, and only it: the control pressed stays, so its press still works.
  document.addEventListener('pointerdown', event => {
    if (!held.menu || event.target.closest('.list-menu, .list-menu-button')) return;
    closeOpenMenu();
  });
}
