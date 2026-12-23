// What a page shows changes as time passes, with no change of anything on it (#4191): a due date goes by, a day ends. Each
// minute, and as the page comes back in view, a page asks what the clock makes of it now, and is drawn again when that is
// no longer what it was drawn with. It reads nothing of a board's page, so a page without a board follows the clock too.
/**
 * @param {() => string} now what the clock decides on the page now, as text @param {() => boolean | void} redraw draws the
 * page again; false when it cannot now (something is carried), so the next minute asks again
 * @returns {() => void} called each time the page is drawn, so a drawing for another reason counts
 */
export function followClock(now, redraw) {
  let drawn = now();
  const look = () => { const is = now(); if (is !== drawn && redraw() !== false) drawn = is; };
  setInterval(look, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  return () => { drawn = now(); };
}
/** The day it is on the person's own calendar, as text. */
export const today = () => new Date().toDateString();
