// The Engine reads of one Settings page wait their turn here (#898, ADR 0030): at most `limit` are open at once, so one
// page cannot fill its Engine listener's callLimit and push it into `slow`. A read starts in the order it was asked; one
// whose signal is aborted before its turn leaves the queue then and is never sent; a read that fails frees its place as one
// that answers does.
// The same queue, one per read, holds a Settings read's own Engine calls to a few at once on the server (#899,
// lib/call-gate.mjs).
// A queue made `after` another starts a read only while that one has none waiting or open (#3216): the reads behind what a
// part already shows wait for the parts with nothing to show, so the Engine, which answers gtmworks's plugin's routes two at
// a time, answers those first. Such a queue looks for its next read a task after one is queued, never at once: the parts
// drawn together queue their reads in one pass, a kept part's before an empty one's when it comes first, and the read behind
// must not start in that gap. `hold` counts as a read waiting until it is released: a part about to ask (it first asks the
// web process for its last read) holds the queue, so no read behind is sent in that moment.
/** @typedef {(<T>(read:()=>Promise<T>,signal?:AbortSignal)=>Promise<T>)&{busy:()=>boolean,onIdle:(listener:()=>void)=>void,hold:()=>()=>void}} PartQueue */
/** @param {number} limit @param {{after?:PartQueue}} [options] @returns {PartQueue} */
export function partQueue(limit, { after } = {}) {
  let open = 0;
  let held = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  /** @type {Set<() => void>} */
  const idle = new Set();
  const next = () => {
    while (open < limit && waiting.length && !after?.busy()) waiting.shift()?.();
    if (!open && !waiting.length && !held) for (const listener of idle) listener();
  };
  after?.onIdle(next);
  /** @type {any} */
  const queue = (/** @type {() => Promise<unknown>} */ read, /** @type {AbortSignal|undefined} */ signal) => new Promise((resolve, reject) => {
    const aborted = () => reject(new DOMException('The read is no longer wanted', 'AbortError'));
    if (signal?.aborted) { aborted(); return; }
    const start = () => {
      signal?.removeEventListener('abort', leave);
      open++;
      new Promise(started => started(read())).then(resolve, reject).finally(() => { open--; next(); });
    };
    // A read no longer wanted before its turn leaves at once: it holds no place, and no read behind waits on it.
    function leave() { const at = waiting.indexOf(start); if (at >= 0) { waiting.splice(at, 1); aborted(); next(); } }
    signal?.addEventListener('abort', leave, { once: true });
    waiting.push(start);
    if (after) setTimeout(next, 0); else next();
  });
  queue.busy = () => open > 0 || waiting.length > 0 || held > 0;
  queue.hold = () => { held++; let released = false; return () => { if (released) return; released = true; held--; next(); }; };
  queue.onIdle = (/** @type {() => void} */ listener) => { idle.add(listener); };
  return queue;
}

// The one queue every Engine-backed part of Settings shares in this browser.
export const settingsReads = partQueue(4);
