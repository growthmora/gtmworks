// Finds a node test whose fixed pause stands for a wait (#4772): `await sleep(50)`, and then what those 50 ms were for. Most
// pauses are there to see that nothing happens, so no check of the source can tell the two apart; a run can. With each pause
// a test file itself takes cut to nothing, one that only looks for nothing still passes, and one that waited for something fails:
//
//   node --import ./scripts/cut-pauses.mjs --test tests/<file>.test.mjs
//
// Give a test found so what it needs through `until` (tests/until.mjs). A pause of over 1.5 s, one that gives a value (a race's
// own limit) and a helper's or the fake Engine's own timers are left as they are; a test whose subject is a time may fail, and says so.
const own = globalThis.setTimeout;
/** Whether a test file set the timer: the caller below this file's own two frames. */
const byTest = () => /\/tests\/[^/:]*\.test\.mjs:/.test((new Error().stack ?? '').split('\n')[3] ?? '');
const cut = (/** @type {any} */ done, /** @type {number | undefined} */ ms, /** @type {unknown[]} */ ...given) =>
  // A promise's own `resolve` is native code, which is what makes the timer a pause.
  own(done, ms && ms <= 1500 && !given.length && /\[native code\]/.test(String(done)) && byTest() ? 0 : ms, ...given);
globalThis.setTimeout = /** @type {typeof setTimeout} */ (Object.defineProperties(cut, Object.getOwnPropertyDescriptors(own)));
