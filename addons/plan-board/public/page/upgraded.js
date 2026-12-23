// An open page and the Add-on that drew it (#3074, #3505). Each of the page's sockets, the board's (live.js) and the
// notifications' /live (notes-live.js), says in its hello the version of the Add-on it reaches now. A page drawn by another never
// reloads itself: it keeps working with its own shapes while it offers a non-blocking Refresh choice, and only when the
// hello names a later version (the Add-on that switched after readiness). A later hello naming no later version, as a
// rollback does, withdraws the choice. Nothing modal, no layout shift: the offer is a fixed line at the bottom of the
// page, and the person chooses whether to reload.

// The version that drew the page: its own, read when the module loads.
const drawing = document.body.dataset.planBoardVersion ?? '';
const offer = () => document.getElementById('refresh-offer');
/** The numeric x.y.z parts of a version, or null. @param {string} version */
const parts = version => /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number) ?? null;
/** Whether `version` is a later x.y.z than `than`. @param {string} version @param {string} than */
function later(version, than) {
  const one = parts(version), other = parts(than);
  if (!one || !other) return false;
  for (let at = 0; at < 3; at++) if (one[at] !== other[at]) return one[at] > other[at];
  return false;
}
/** Shows the refresh choice when another Add-on is later than the one that drew the page; withdraws it otherwise. */
function show(version) {
  const box = offer();
  if (!box) return;
  if (drawing && later(version, drawing)) {
    box.hidden = false;
    document.body.dataset.addonUpgraded = 'offered';
  } else {
    box.hidden = true;
    delete document.body.dataset.addonUpgraded;
  }
}
/** A socket's hello said the Add-on's version. */
export function heardVersion(version) {
  if (typeof version !== 'string' || !drawing) return;
  show(version);
}
// Choosing Refresh reloads into the Add-on serving now. It is a choice, never forced. Read on the document so it works
// on every page of a person's, whether or not the module was loaded before the body was parsed.
document.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest('#refresh-offer-go') : null;
  if (target) location.reload();
});
