// The Engine reads of one Settings page wait their turn here (#898, ADR 0030): at most `limit` are open at once, so one
// page cannot fill its Engine listener's callLimit and push it into `slow`. A read starts in the order it was asked; one
// whose signal is aborted before its turn is never sent; a read that fails frees its place as one that answers does.
// The same queue, one per read, holds a Settings read's own Engine calls to a few at once on the server (#899,
// lib/call-gate.mjs).
// `after` is a queue this one gives way to (#3228): none of its reads starts while that queue has a read open or waiting,
// or a part holds it (`hold`, a part that shows nothing yet and is about to ask it); each starts once that queue is idle.
// A read behind what a person already sees waits so for the reads of parts that show nothing.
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
    waiting.push(() => {
      if (signal?.aborted) { aborted(); return; }
      open++;
      new Promise(started => started(read())).then(resolve, reject).finally(() => { open--; next(); });
    });
    next();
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
