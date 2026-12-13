// The Engine reads of one Settings page wait their turn here (#898, ADR 0030): at most `limit` are open at once, so one
// page cannot fill its Engine listener's callLimit and push it into `slow`. A read starts in the order it was asked; one
// whose signal is aborted before its turn leaves the queue then and is never sent; a read that fails frees its place as one
// that answers does.
// The same queue, one per read, holds a Settings read's own Engine calls to a few at once on the server (#899,
// lib/call-gate.mjs).
// `after` is a queue this one gives way to (#3216, #3228): none of its reads starts while that queue has a read open or
// waiting, or a part holds it (`hold`, a part that shows nothing yet and is about to ask the web process for its last
// read); each starts once that queue is idle. A read behind what a person already sees (a part's refresh, the Company's
// apps list) waits so for the reads of parts that show nothing, and the Engine, which answers gtmworks's plugin's routes two
// at a time, answers those first. Such a queue looks for its next read a task after one is queued, never at once: the parts
// drawn together queue their reads in one pass, a kept part's before an empty one's when it comes first, and the read
// behind must not start in that gap.
/**
 * @typedef {{ <T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T>, idle: () => boolean, follow: (listener: () => void) => () => void, hold: () => () => void }} PartQueue
 */
/** @param {number} limit @param {{ after?: PartQueue }} [options] @returns {PartQueue} */
export function partQueue(limit, { after } = {}) {
  let open = 0; let held = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  /** @type {Set<() => void>} */
  const followers = new Set();
  const idle = () => open === 0 && held === 0 && waiting.length === 0;
  const next = () => {
    while (open < limit && waiting.length && (!after || after.idle())) waiting.shift()?.();
    if (idle()) followers.forEach(follower => follower());
  };
  after?.follow(next);
  /** @template T @param {() => Promise<T>} read @param {AbortSignal} [signal] @returns {Promise<T>} */
  const queue = (read, signal) => new Promise((resolve, reject) => {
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
  return Object.assign(queue, {
    idle,
    /** @param {() => void} listener */
    follow: listener => { followers.add(listener); return () => { followers.delete(listener); }; },
    hold: () => { held++; let released = false; return () => { if (released) return; released = true; held--; next(); }; },
  });
}

// The one queue every Engine-backed part of Settings shares in this browser.
export const settingsReads = partQueue(4);
