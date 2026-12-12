// A region that reads says when it settled (#2890, as app/settled.tsx does for the app, #2752): its element holds
// `aria-busy="true"` while a read it owns is open and `"false"` once the answer is drawn, so a test (tests/settled.ts) and
// a screen reader wait on that one signal, never on a timer or a count of requests. A region is named once with where its
// element is (`region`); each read it owns runs through `reading`, which holds it busy until the read and its drawing are
// done, failed or not; and a region whose element is drawn anew writes its state on it as it is drawn (`busyOf`), so a
// redraw never loses it. A region with no read open is settled.
const regions = new Map();
/** A region's entry: how many reads are open, where its element is, and each element it has shown busy. @param {string} name */
const entryOf = name => {
  if (!regions.has(name)) regions.set(name, { open: 0, find: () => null, shown: new Set() });
  return regions.get(name);
};

/** A region of the page that reads, by its name, and where its element is now. @param {string} name @param {() => Element | null | undefined} find */
export function region(name, find) {
  entryOf(name).find = find;
  show(name);
}
/**
 * What the region's `aria-busy` says now, for an element being drawn: "true" while a read it owns is open. An element
 * drawn busy is noted once it is in place, so it is told when the region settles even if it is drawn over meanwhile.
 * @param {string} name
 */
export function busyOf(name) {
  const busy = entryOf(name).open > 0;
  if (busy) queueMicrotask(() => show(name));
  return String(busy);
}
/**
 * The region's state written on its element, where it is drawn now. Once it settles, every element it showed busy is told,
 * an element drawn over while it read among them, so whoever waits on one is never left waiting. @param {string} name
 */
function show(name) {
  const kept = entryOf(name), element = kept.find(), busy = kept.open > 0;
  if (busy) { if (element) { element.setAttribute('aria-busy', 'true'); kept.shown.add(element); } return; }
  element?.setAttribute('aria-busy', 'false');
  for (const was of kept.shown) was.setAttribute('aria-busy', 'false');
  kept.shown.clear();
}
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
  const kept = entryOf(name);
  kept.open++;
  show(name);
  let released = false;
  return () => { if (released) return; released = true; kept.open--; show(name); };
}
