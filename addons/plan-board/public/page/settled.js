// A region that reads says when it settled (#2890, as app/settled.tsx does for the app, #2752): its element holds
// `aria-busy="true"` while a read it owns is open and `"false"` once the answer is drawn, so a test (tests/settled.ts) and
// a screen reader wait on that one signal, never on a timer or a count of requests. A region is named once with where its
// element is (`region`); each read it owns runs through `reading`, which holds it busy until the read and its drawing are
// done, failed or not; and a region whose element is drawn anew writes its state on it as it is drawn (`busyOf`), so a
// redraw never loses it. A region with no read open is settled.
const regions = new Map();

/** A region of the page that reads, by its name, and where its element is now. @param {string} name @param {() => Element | null | undefined} find */
export function region(name, find) {
  if (!regions.has(name)) regions.set(name, { open: 0, find });
  else regions.get(name).find = find;
  show(name);
}
/** What the region's `aria-busy` says now: "true" while a read it owns is open. @param {string} name */
export const busyOf = name => String((regions.get(name)?.open ?? 0) > 0);
/** The region's state written on its element, where it is drawn now. @param {string} name */
function show(name) { regions.get(name)?.find()?.setAttribute('aria-busy', busyOf(name)); }
/**
 * A read the region owns, and the drawing of its answer: the region is busy from now until `work` is done, whether it
 * drew the answer or what a failure says. Returns what `work` does. @template T @param {string} name @param {() => Promise<T> | T} work
 * @returns {Promise<T>}
 */
export async function reading(name, work) {
  const done = hold(name);
  try { return await work(); } finally { done(); }
}
/**
 * The region held busy until the returned call lets it go (once, however often it is called): for a read whose answer is
 * drawn by a chain `reading` cannot wrap, such as a read that hands its region on to the next read before it lets go.
 * @param {string} name @returns {() => void}
 */
export function hold(name) {
  if (!regions.has(name)) regions.set(name, { open: 0, find: () => null });
  const kept = regions.get(name);
  kept.open++;
  show(name);
  let released = false;
  return () => { if (released) return; released = true; kept.open--; show(name); };
}
