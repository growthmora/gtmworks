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
// The routes and the pages are bundled apart but run in one process: what is kept is one thing, held on `globalThis`, so the
// page that draws a section sees what the route that read its parts kept.
/** @type {{entries:Map<string,{data:unknown,readAt:number,engine:string,profiles:number,company:string,person:string,section:string}>,wroteAt:Map<string,number>,measuring:AsyncLocalStorage<{profiles:Set<string>,good:boolean}>,tests?:Map<string,{engine:string,answer:unknown,at:number}>,testing?:Map<string,Promise<unknown>>,leaving?:AsyncLocalStorage<AbortSignal>,catalogues?:Map<string,{listed:any[],at:number}>}} */
const held = (/** @type {any} */ (globalThis))[Symbol.for('gtmworks.settingsPartKept')] ??= { entries: new Map(), wroteAt: new Map(), measuring: new AsyncLocalStorage() };
held.tests ??= new Map(); held.testing ??= new Map(); held.leaving ??= new AsyncLocalStorage(); held.catalogues ??= new Map();
const { entries, wroteAt, measuring, tests, testing, leaving, catalogues } = held;

/** The key one reader's read of one part is kept under. `seen` is the Agents the reader sees, as the database answers;
 * `engine` is the address of the Company's Engine now, so a read of an Engine the Company no longer has is never given.
 * @param {{company:string,engine:string,person:string,role:string,seen:{agent:string,profile?:string}[],part:string,agent?:string,skill?:string,days?:number}} read */
export function keptKey({ company, engine, person, role, seen, part, agent = '', skill = '', days = 0 }) {
  return `${scopeOf({ company, engine, person, role, seen })}${partOf({ part, agent, skill, days })}`;
}
/** What one reader's view of one Company's Engine is, the front of every key kept for it. @param {{company:string,engine:string,person:string,role:string,seen:{agent:string,profile?:string}[]}} view */
const scopeOf = ({ company, engine, person, role, seen }) => {
  const view = createHash('sha256').update(seen.map(one => `${one.agent}:${one.profile ?? ''}`).sort().join(',')).digest('hex').slice(0, 16);
  return [company, engine, person, role, view, ''].join('|');
};
/** Whether a list of apps names only Agents the key's view holds (#2498): the list reads the Agents it may show on its own,
 * so one read after a grant that was revoked again must not be kept under the narrower view's key.
 * @param {unknown} apps @param {{agent:string}[]|null} seen */
export const appsWithin = (apps, seen) => Array.isArray(apps) && seen !== null && apps.every(app => Array.isArray(app?.agents) && app.agents.every(/** @type {{id:string}} */ one => seen.some(row => row.agent === one.id)));
/** The back of a key: the part and what it was asked about. The browser derives the same text from a part's address. @param {{part:string,agent?:string,skill?:string,days?:number}} read */
export const partOf = ({ part, agent = '', skill = '', days = 0 }) => [part, agent, skill, days].join('|');

/** @param {string} key */
export const keptRead = key => entries.get(key) ?? null;

// The shape a part answers with when the Engine did not: never a read to keep over a good one.
const unreadStates = ['failed', 'unreachable', 'timedOut', 'refused'];
/** @param {unknown} data */
const unread = data => !!data && typeof data === 'object' && unreadStates.includes(/** @type {{state?:string}} */ (data).state ?? '');

/** Keeps a good read of `engine` that began at `readAt`; false when a write to that Engine ended since, or the read was not good.
 * `section` is the part of Settings that draws it, so a page draws with the reads of its own section.
 * @param {string} key @param {{data:unknown,readAt:number,engine:string,profiles:number,good:boolean,company?:string,person?:string,section?:string}} read */
export function keepRead(key, { data, readAt, engine, profiles, good, company = '', person = '', section = '' }) {
  if (!good || unread(data) || !engine || readAt <= (wroteAt.get(engine) ?? 0)) return false;
  entries.delete(key);
  entries.set(key, { data, readAt, engine, profiles, company, person, section });
  while (entries.size > maxEntries) entries.delete(/** @type {string} */ (entries.keys().next().value));
  return true;
}

/** Whether anything is kept for this reader's draw of a section: asked before the database is, so a page with nothing kept reads nothing more.
 * @param {{company:string,person:string,section:string}} draw */
export function keptHeld({ company, person, section }) {
  for (const entry of entries.values()) if (entry.company === company && entry.person === person && entry.section === section) return true;
  return false;
}

/** The reads kept for one reader's view of a section, by what each is of (`partOf`): what a page draws its parts with.
 * @param {{company:string,engine:string,person:string,role:string,seen:{agent:string,profile?:string}[],section:string}} draw
 * @returns {{[of:string]:{data:unknown,readAt:number,profiles:number}}} */
export function keptOfSection({ section, ...view }) {
  const front = scopeOf(view);
  /** @type {{[of:string]:{data:unknown,readAt:number,profiles:number}}} */
  const found = {};
  for (const [key, entry] of entries) if (key.startsWith(front) && entry.section === section) found[key.slice(front.length)] = { data: entry.data, readAt: entry.readAt, profiles: entry.profiles };
  return found;
}

/** Drops everything kept for an Engine: a save was written to it. @param {string} engine @param {number} [at] */
export function dropEngine(engine, at = Date.now()) {
  wroteAt.set(engine, at);
  for (const [key, entry] of entries) if (entry.engine === engine) entries.delete(key);
  for (const [key, entry] of tests) if (entry.engine === engine) tests.delete(key);
  catalogues.delete(engine);
  // A test on its way began before the write: a test asked after it is asked again, never given that one.
  for (const key of testing.keys()) if (key.startsWith(`${engine}|`)) testing.delete(key);
}

/** Forgets everything (tests). */
export function forgetKept() { entries.clear(); wroteAt.clear(); tests.clear(); testing.clear(); catalogues.clear(); }

// The Engine's list of the apps it offers (its `/api/mcp/catalog`), the same for every profile and read from its image's own
// files: 57 KB and about 100 ms of the one Python process each time, holding every other profile's read, and it was asked at
// every page (the apps' count) and at every chat opened (#4354). It changes only with the Engine's image, so it is kept for
// `catalogueKeptFor` and dropped by a write, as every kept read is; what a profile has on is never kept, only read.
const catalogueKeptFor = 600_000;
/** @param {string} engine @returns {any[]|null} */
export function keptCatalogue(engine) {
  const kept = catalogues.get(engine);
  return kept && Date.now() - kept.at < catalogueKeptFor ? kept.listed : null;
}
/** Keeps a catalogue whose read began at `at`. @param {string} engine @param {any[]} listed @param {number} at */
export function keepCatalogue(engine, listed, at) { if (engine && at > (wroteAt.get(engine) ?? 0)) catalogues.set(engine, { listed, at }); }

// An App's test of one profile, kept for the Company and not per tab or person (#2612): a test is an MCP connect inside the
// Engine's dashboard, so a page opened twice, a second tab or a second Administrator are answered from the one kept here
// for `testKeptFor`, and a test asked while the same one is on its way waits for it rather than asking the Engine again.
// Only a verdict is kept (`keep`); a test that gave none is asked again next time. A write to the Engine drops it, as it
// drops every kept read, and a test that began before a write ended is never kept after it.
const testKeptFor = 120_000;
const maxTests = 2000;
/** A test's kept verdict for this Engine and profile/app, without asking one; null when none is kept. */
export function keptTestRead(engine, of) {
  const kept = tests.get(`${engine}|${of}`);
  return kept && Date.now() - kept.at < testKeptFor ? /** @type {unknown} */ (kept.answer) : null;
}
/** The kept answer of one test, else `run`'s, shared by every caller asking the same test at once.
 * @template T @param {string} engine @param {string} of @param {()=>Promise<T>} run
 * @param {{keep:(answer:T)=>boolean}} options @returns {Promise<T>} */
export function keptTest(engine, of, run, { keep }) {
  const key = `${engine}|${of}`;
  const kept = tests.get(key);
  if (kept && Date.now() - kept.at < testKeptFor) return Promise.resolve(/** @type {T} */ (kept.answer));
  const going = testing.get(key);
  if (going) return /** @type {Promise<T>} */ (going);
  const began = Date.now();
  // Other tabs and readers join this test: the request that started it leaving does not end it (#3237).
  const asked = sharedWork(run).then(answer => {
    try {
      if (keep(answer) && began > (wroteAt.get(engine) ?? 0)) {
        tests.delete(key); tests.set(key, { engine, answer, at: began });
        while (tests.size > maxTests) tests.delete(/** @type {string} */ (tests.keys().next().value));
      }
    } catch { /* Keeping a test is never a reason to fail it. */ }
    return answer;
  }).finally(() => { if (testing.get(key) === asked) testing.delete(key); });
  testing.set(key, asked);
  return asked;
}

// One part's read, measured: how many profiles it opened and whether every Engine call it made answered well.
// A read is its request's own (#3237): with the request's `signal`, every Engine call the read makes ends when the browser
// leaves the page (lib/engine/transport.mjs joins it to the call's own signal, `readSignal`), and a read that was left is
// not good, so it is never kept for a page that will not ask for it.
/** Runs `work` as one part's read. @template T @param {()=>Promise<T>} work @param {{signal?:AbortSignal}} [options]
 * @returns {Promise<{value:T,profiles:number,good:boolean}>} */
export async function measuredRead(work, { signal } = {}) {
  const store = { profiles: new Set(), good: true };
  const value = await measuring.run(store, () => signal ? leaving.run(signal, work) : work());
  return { value, profiles: store.profiles.size, good: store.good && !signal?.aborted };
}
/** The signal of the part's read the code running now is in, or undefined: it ends when the browser left the page. */
export const readSignal = () => leaving.getStore();
/** Runs `work` apart from the read's signal: work other requests join (a test kept for the Company, the plugin's batch of
 * read routes) is not ended by the one request that started it leaving. @template T @param {()=>T} work @returns {T} */
export const sharedWork = work => leaving.exit(work);
/** Runs `work` apart from the part's measure: an Engine call in it that did not answer leaves the read good, for a part
 * whose own shape says what that call left unread (a sign-in read's `keysOut` null, #2997, lib/settings-part-good.mjs).
 * @template T @param {()=>T} work @returns {T} */
export const unmeasured = work => measuring.exit(work);
/** A profile the read opened. @param {string} profile */
export function profileRead(profile) { measuring.getStore()?.profiles.add(profile); }
// A read whose Engine calls all answered can still have failed in part: one profile's answer that could not be used (a
// settings body that is no JSON, #3071) leaves that profile out of a list that is otherwise whole. Such a read is not good,
// so it never replaces a whole one that is kept (#3042).
/** One part of the read failed. */
export function partFailed() { const store = measuring.getStore(); if (store) store.good = false; }

// The calls to the management listener that are not GETs and still change nothing a read is answered from (#3266): a
// secret's reveal, a board's socket ticket, the plugin's batch of read routes (#2478), its read of an Agent's
// webhooks (#4203), which no Settings part is answered from, its reads of the side panel's last words (#4434), of sessions by their ids and of those that name a file (#4814), and an app's connection test, which
// probes the server and keeps nothing in the profile's settings (lib/engine/apps.mjs testServer). The one list both the
// answers a Settings read holds (lib/engine/wire.mjs manage) and the parts kept here go by: a test counted as a write
// dropped every Settings part's batch in flight, so each part read its routes one by one behind the tests, 7 to 22 s.
// A POST not named here counts as a write: a new one that changes nothing is added here, or it drops every read in flight.
const readByPost=/^\/api\/(?:env\/reveal|auth\/ws-ticket|plugins\/gtmworks\/(?:reads|webhooks|session-words|session-search|sessions-named|sessions-with-files)|mcp\/servers\/[^/?]+\/test)(?:\?|$)/;
// The writes of the day's work, which change nothing a Settings read asks the Engine for (lib/engine/read-paths.mjs and the
// apps, models, Skills and Routines beside it): a Task and its board, a message's marks on its session (the Owner's, the
// resume's, a stop, a Plan card's grant), the sessions told to read their prompt again, a file, and speech in and out. Each
// message an Owner sent dropped every part kept for the whole Company and every batch in flight, so Settings opened after any
// work had nothing to show and read the Engine from the start. A board's `profiles` route is not here: it writes an Agent's
// About. A route not named here counts as a write.
const dayWork=/^\/api\/(?:plugins\/kanban\/(?:tasks|links|boards|dispatch|runs|attachments)|plugins\/gtmworks\/(?:owner-sessions|session-marks|turn-stops|plan-grants|card-lines|card-edits|prompt-refreshes)|files|audio\/(?:speak|transcribe|voice-live))(?:[/?]|$)/;
// The writes a Settings read is answered from that gtmworks's plugin takes on the Run API's own listener: what a Routine looks
// at before it runs (#4279, lib/engine/routine-looks.mjs), which Settings' Routines show. Every other call there writes none.
const runWrites=/^\/gtmworks\/routine-looks\/(?:on|off)$/;
/** Whether a call to the management listener writes what a Settings read is answered from. @param {string} method @param {string} path */
export const writesEngine=(method,path)=>!['GET','HEAD'].includes(String(method).toUpperCase())&&!(String(method).toUpperCase()==='POST'&&readByPost.test(String(path)))&&!dayWork.test(String(path));
/**
 * The transport reports each call it made to a Company's Engine, with the HTTP status it answered (0: no answer).
 * @param {{address:string}} connection @param {{listener?:string,method?:string,path:string,status:number}} call
 */
export function engineCalled(connection, { listener = 'api', method = 'GET', path, status }) {
  try {
    if (status === 0 || status >= 500 || [401, 403, 408, 429].includes(status)) { const store = measuring.getStore(); if (store) store.good = false; }
    // Reads the Engine answers with a POST change nothing, so they drop nothing (writesEngine).
    if (listener === 'management' ? writesEngine(method, path) : runWrites.test(String(path))) dropEngine(connection.address);
  } catch { /* Keeping a read is never a reason to fail a call. */ }
}
