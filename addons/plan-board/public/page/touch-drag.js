import { held } from './state.js';
import { idle } from './board.js';

// `fingerHeld`: how many holds of a finger are on (a card inside a list is two), so nothing is drawn again (draw, drawCard and
// redrawFront ask); `drawWaits`: the arguments of the draw asked meanwhile, which board.js idle draws once the holds end (#2546).
Object.assign(held, { fingerHeld: 0, drawWaits: null });

// A drag by a finger, on a phone (#1397): a press held still a moment picks the list, the Plan card, the calendar's
// card, the checklist or its item up, as a phone's own lists do (the Table's row is carried by its handle at once), so a swipe still scrolls the board, a list or the page. A mouse or
// a pen picks it up at once, as before. While anything is carried the page does not scroll under the finger, and the
// phone's own menu of a long press does not open over it.
const holdFor = 350, stillWithin = 8;

// The browser asks the page whether a touch may scroll only when the touch starts on a listener that may say no: this
// one says nothing at the start, and lets a carried thing's moves be held from scrolling (Chromium sends every move of a
// touch that started on no such listener as one the page cannot stop).
document.addEventListener('touchstart', () => {}, { passive: false });
document.addEventListener('touchmove', event => { if (held.dragging) event.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', event => { if (held.dragging) event.preventDefault(); });

/**
 * Calls `pick(touch)` once the press `event` may carry what it pressed: at once for a mouse or a pen, and for a finger
 * once it has been held still `holdFor` ms (`touch` true: the carrying starts now, where the finger is). A finger that
 * moves first, or lifts, picks nothing up.
 */
export function whenHeld(event, pick) {
  if (event.pointerType !== 'touch') { pick(false); return; }
  // One finger carries at a time: a second finger's press (never the primary pointer while the first is down) picks
  // nothing up, so one carry's end cannot clear another's.
  if (!event.isPrimary) return;
  const x = event.clientX, y = event.clientY;
  // While the finger is held the page draws nothing again (`held.fingerHeld`, read by draw, drawCard and redrawFront): the part
  // it presses stays where it is, as a browser sends a touch's moves only to the part that was pressed, and one drawn again
  // under the finger ends it with a cancel (#2546). What was asked for meanwhile is drawn when the hold ends (board.js idle).
  held.fingerHeld += 1;
  let over = false;
  const stop = () => {
    clearTimeout(timer);
    if (!over) { over = true; held.fingerHeld -= 1; }
    window.removeEventListener('pointermove', moved);
    window.removeEventListener('pointerup', lifted);
    window.removeEventListener('pointercancel', lifted);
  };
  // Only this finger lifted ends its hold: another finger's lift leaves it held.
  const lifted = up => { if (up.pointerId === event.pointerId) { stop(); queueMicrotask(idle); } };
  const moved = move => { if (move.pointerId === event.pointerId && Math.hypot(move.clientX - x, move.clientY - y) > stillWithin) { stop(); queueMicrotask(idle); } };
  const timer = setTimeout(() => {
    stop();
    if (held.dragging) { queueMicrotask(idle); return; }
    // The finger has not lifted: from here on its moves carry, and none scrolls (the drag sets held.dragging at once).
    navigator.vibrate?.(15);
    pick(true);
    // Nothing is drawn again while it is carried; if nothing was picked up, what waited is drawn now.
    queueMicrotask(idle);
  }, holdFor);
  window.addEventListener('pointermove', moved);
  window.addEventListener('pointerup', lifted);
  window.addEventListener('pointercancel', lifted);
}

/**
 * While something is carried near an edge of `box` (a scrolling element), it scrolls toward that edge, faster the nearer
 * the edge, so a card is carried to a list off a phone's screen. `at()` is where the pointer is; `scrolled()` is called after
 * each step, so the carried card's place follows. Returns the function that stops it.
 */
export function scrollNearEdges(boxes, at, scrolled) {
  const edge = 48, fastest = 18;
  let frame = requestAnimationFrame(function step() {
    const { x, y } = at();
    let moved = false;
    for (const { element, axis } of boxes()) {
      if (!element) continue;
      // Its edges as they are on the screen: a box taller or wider than the screen (the page itself) scrolls at the screen's.
      const whole = element.getBoundingClientRect();
      const box = { left: Math.max(whole.left, 0), right: Math.min(whole.right, innerWidth), top: Math.max(whole.top, 0), bottom: Math.min(whole.bottom, innerHeight) };
      const [point, start, end] = axis === 'x' ? [x, box.left, box.right] : [y, box.top, box.bottom];
      // Only while the pointer is over the box, across it.
      const across = axis === 'x' ? y >= box.top && y <= box.bottom : x >= box.left && x <= box.right;
      if (!across) continue;
      const by = point < start + edge ? -Math.ceil(fastest * (start + edge - point) / edge)
        : point > end - edge ? Math.ceil(fastest * (point - end + edge) / edge) : 0;
      if (!by) continue;
      const before = axis === 'x' ? element.scrollLeft : element.scrollTop;
      element.scrollBy(axis === 'x' ? { left: by } : { top: by });
      if ((axis === 'x' ? element.scrollLeft : element.scrollTop) !== before) moved = true;
    }
    if (moved) scrolled();
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * What a person carries: a copy of `source`, as wide, held in the open card or the page it was taken from, so it keeps the
 * look that part gives it. Hung on the body it lost it: a Plan card was drawn below the window's foot, where nobody saw it (#4129).
 */
export function carriedCopy(source) {
  const box = source.getBoundingClientRect(), ghost = document.createElement('div'), copy = source.cloneNode(true);
  ghost.className = 'ghost';
  ghost.style.width = `${box.width}px`;
  for (const name of ['data-list', 'data-card', 'data-key']) copy.removeAttribute(name);
  ghost.append(copy);
  source.closest('.card-back, main').append(ghost);
  return ghost;
}

/**
 * A finger's drag of `element`, for a part whose mouse drag is the browser's own (a checklist, a checklist's item, #1374),
 * which a phone does not give: held still on it (not on one of its controls), it is carried under the finger, the open card
 * scrolling near its top or bottom, and let go, `drop(over, y)` is called with the element it was let go over and where.
 */
export function fingerDrag(element, drop) {
  element.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary || event.target.closest('button, input, textarea, select, a, label')) return;
    whenHeld(event, () => {
      if (!element.isConnected || held.dragging) return;
      const box = element.getBoundingClientRect(), dx = event.clientX - box.left, dy = event.clientY - box.top;
      const ghost = carriedCopy(element);
      element.classList.add('is-drag-src');
      document.body.classList.add('dragging');
      held.dragging = true;
      let at = { x: event.clientX, y: event.clientY };
      const place = () => { ghost.style.transform = `translate(${at.x - dx}px, ${at.y - dy}px)`; };
      place();
      const scroller = element.closest('.card-backdrop') ?? document.scrollingElement;
      const stopScrolling = scrollNearEdges(() => [{ element: scroller, axis: 'y' }], () => at, () => {});
      const follow = moved => { if (moved.pointerId === event.pointerId) { at = { x: moved.clientX, y: moved.clientY }; place(); } };
      const end = ended => {
        if (ended.pointerId !== event.pointerId) return;
        window.removeEventListener('pointermove', follow);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        stopScrolling();
        ghost.remove();
        element.classList.remove('is-drag-src');
        document.body.classList.remove('dragging');
        held.dragging = false;
        // Others' changes held while it was carried, once the drop is on its way.
        queueMicrotask(idle);
        if (ended.type === 'pointerup') drop(document.elementFromPoint(at.x, at.y), at.y);
      };
      window.addEventListener('pointermove', follow);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
  });
}
