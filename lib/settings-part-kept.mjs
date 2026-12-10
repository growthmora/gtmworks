import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

// The last good read of each Settings part, kept in the web process's memory (ADR 0030 point 4, ADR 0033): never in a
// table, and only what the Engine answered to the reader who asked. A part the browser asks about before it reads shows
// this at once, whatever its age, while the browser reads the Engine again behind it (app/settings-part-read.tsx); the
// new read replaces it. A read is kept under the Company and its Engine's address, the reader, the reader's Role and the Agents the reader sees
// (`visibleKey`), so what one reader was shown is never shown to another, nor to the same reader after their view of the
// Company changed.
//
// A save drops it: every write the web process makes to a Company's Engine's management listener (lib/engine/transport.mjs
// calls `engineCalled` for every call) drops what is kept for that Engine, and a read that began before the write ended is
// never kept after it. A read during which an Engine call did not answer, or answered with an error, is no good read and
// is not kept either.

const maxEntries = 400;
/** @type {Map<string,{data:unknown,readAt:number,engine:string,profiles:number}>} */
const entries = new Map();
// When each Engine was last written to by this process (ms): a read that started before it is stale.
/** @type {Map<string,number>} */
const wroteAt = new Map();

/** The key one reader's read of one part is kept under. `seen` is the Agents the reader sees, as the database answers;
 * `engine` is the address of the Company's Engine now, so a read of an Engine the Company no longer has is never given.
 * @param {{company:string,engine:string,person:string,role:string,seen:{agent:string,profile?:string}[],part:string,agent?:string,skill?:string,days?:number}} read */
export function keptKey({ company, engine, person, role, seen, part, agent = '', skill = '', days = 0 }) {
  const view = createHash('sha256').update(seen.map(one => `${one.agent}:${one.profile ?? ''}`).sort().join(',')).digest('hex').slice(0, 16);
  return [company, engine, person, role, view, part, agent, skill, days].join('|');
}

/** @param {string} key */
export const keptRead = key => entries.get(key) ?? null;

// The shape a part answers with when the Engine did not: never a read to keep over a good one.
const unreadStates = ['failed', 'unreachable', 'timedOut', 'refused'];
/** @param {unknown} data */
const unread = data => !!data && typeof data === 'object' && unreadStates.includes(/** @type {{state?:string}} */ (data).state ?? '');

/** Keeps a good read of `engine` that began at `readAt`; false when a write to that Engine ended since, or the read was not good.
 * @param {string} key @param {{data:unknown,readAt:number,engine:string,profiles:number,good:boolean}} read */
export function keepRead(key, { data, readAt, engine, profiles, good }) {
  if (!good || unread(data) || !engine || readAt <= (wroteAt.get(engine) ?? 0)) return false;
  entries.delete(key);
  entries.set(key, { data, readAt, engine, profiles });
  while (entries.size > maxEntries) entries.delete(/** @type {string} */ (entries.keys().next().value));
  return true;
}

/** Drops everything kept for an Engine: a save was written to it. @param {string} engine @param {number} [at] */
export function dropEngine(engine, at = Date.now()) {
  wroteAt.set(engine, at);
  for (const [key, entry] of entries) if (entry.engine === engine) entries.delete(key);
}

/** Forgets everything (tests). */
export function forgetKept() { entries.clear(); wroteAt.clear(); }

// One part's read, measured: how many profiles it opened and whether every Engine call it made answered well.
/** @type {AsyncLocalStorage<{profiles:Set<string>,good:boolean}>} */
const measuring = new AsyncLocalStorage();
/** Runs `work` as one part's read. @template T @param {()=>Promise<T>} work @returns {Promise<{value:T,profiles:number,good:boolean}>} */
export async function measuredRead(work) {
  const store = { profiles: new Set(), good: true };
  const value = await measuring.run(store, work);
  return { value, profiles: store.profiles.size, good: store.good };
}
/** A profile the read opened. @param {string} profile */
export function profileRead(profile) { measuring.getStore()?.profiles.add(profile); }

// Reads the Engine answers with a POST: they change nothing, so they drop nothing.
const readsByPost = /\/(test|reveal|ws-ticket)(\?|$)/;
/**
 * The transport reports each call it made to a Company's Engine, with the HTTP status it answered (0: no answer).
 * @param {{address:string}} connection @param {{listener?:string,method?:string,path:string,status:number}} call
 */
export function engineCalled(connection, { listener = 'api', method = 'GET', path, status }) {
  try {
    if (status === 0 || status >= 500 || [401, 403, 408, 429].includes(status)) { const store = measuring.getStore(); if (store) store.good = false; }
    if (listener === 'management' && !['GET', 'HEAD'].includes(method.toUpperCase()) && !readsByPost.test(path)) dropEngine(connection.address);
  } catch { /* Keeping a read is never a reason to fail a call. */ }
}
