import { boardId } from './board.js';

// The acts a person waits for, timed and reported (#3419, addons/plan-board/timings.mjs): the board's open to its first
// Plan card drawn, a card's open to its description drawn, and a drag, a comment and a tick, to drawn and to saved. A few
// are sent together, a few seconds after the first, and whatever is left when the page is hidden; a report that fails is
// let go, never tried again: a timing is no write of the person's.
const queue = [];
let timer = 0;
function send() {
  clearTimeout(timer); timer = 0;
  if (!queue.length) return;
  const acts = queue.splice(0);
  try {
    void fetch(new URL('api/timings', document.baseURI), { method: 'POST', keepalive: true, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acts }) }).catch(() => {});
  } catch { /* a page leaving may refuse it */ }
}
addEventListener('pagehide', send);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); });
/** One act timed. @param {string} event @param {object} fields */
export function timed(event, fields) {
  queue.push({ event, board: boardId, ...fields });
  if (!timer) timer = setTimeout(send, 5000);
}
/** When the page shows what was just drawn: the frame after this one. */
export const painted = then => requestAnimationFrame(() => setTimeout(then, 0));

let opened = false;
/**
 * The board's first read drawn: its open timed to the first Plan card shown, from the page's navigation. Cold when any of
 * the page's own files came over the network, warm when the browser's cache held them all.
 */
export function boardDrawn() {
  if (opened) return;
  opened = true;
  painted(() => {
    if (!document.querySelector('.card[data-card]')) return;
    const firstCard = performance.now();
    const resources = performance.getEntriesByType('resource');
    const files = resources.filter(entry => /\/assets\/[0-9a-f]{16}\//.test(new URL(entry.name).pathname));
    const cold = files.some(entry => entry.transferSize > 0);
    const read = resources.find(entry => new URL(entry.name).pathname.endsWith(`/api/boards/${boardId}`));
    timed('plan_opened', { open: cold ? 'cold' : 'warm', requests: resources.filter(entry => entry.startTime <= firstCard).length + 1,
      ms: { firstCard, ...(read ? { read: read.responseEnd } : {}) } });
  });
}
/** A Plan card opened: timed to its description drawn. */
export function cardOpening() {
  const start = performance.now();
  painted(() => { if (document.querySelector('.card-window')) timed('card_opened', { ms: { description: performance.now() - start } }); });
}
/**
 * A write a person waits on (a drag, a comment, a tick): `drawn` once the page shows it, `saved` once its answer came.
 * @param {'move'|'comment'|'tick'} act
 */
export function writeTimer(act) {
  const start = performance.now();
  let drawn = null;
  painted(() => { drawn = performance.now() - start; });
  return made => {
    const saved = performance.now() - start;
    timed('plan_wrote', { act, outcome: made ? 'saved' : 'failed', ms: { drawn: drawn ?? saved, saved } });
  };
}
