import { writing } from './shared.js';

// An open page and the Add-on that drew it (#3074). Each of the page's sockets, the board's (live.js) and the bell's /live
// (bell.js), says in its hello the version of the Add-on it reaches now. A page drawn by another (the install upgraded
// while it was open) reloads itself, so it never sends a request in the shape of the Add-on it was drawn by, but only
// once nothing of its own is on its way: no write sent or waiting, no drag, no edit open. Until then it looks again a
// moment later. It reloads once for a version: a page still drawn by another after that reload keeps going as it is.
// Its body says which it is doing (`data-addon-upgraded`): `waiting` while something of its own holds the reload back,
// `kept` once it stays as it is after its one reload.

const drawnBy = document.body.dataset.planBoardVersion;
/** What an area says is of its own and on its way (a board's writes waiting their turn, its edits open). */
const holds = [];
/** An area's own check, true while something of its own is on its way: the page is not reloaded under it. */
export const holdsReload = check => { holds.push(check); };
const reloadedFor = 'plan-board-reloaded-for';
let told = false;

/** A text being typed: a field with the focus, or a text box holding words it was not drawn with (a draft). */
const typing = () => {
  const at = document.activeElement;
  if (at && at !== document.body && at.matches('textarea, input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="number"], [contenteditable]:not([contenteditable="false"])')) return true;
  return [...document.querySelectorAll('textarea')].some(box => box.value.trim() !== '' && box.value !== box.defaultValue);
};
/** Whether anything of the page's own is on its way. */
export const onItsWay = () => writing() || document.body.classList.contains('dragging') || typing() || holds.some(check => check());

/** A socket's hello said the Add-on's version: a page drawn by another reloads once it is idle. */
export function heardVersion(version) {
  if (told || typeof version !== 'string' || !drawnBy || version === drawnBy) return;
  let already = null;
  try { already = sessionStorage.getItem(reloadedFor); } catch { /* no storage: reloaded at most once by `told` */ }
  told = true;
  if (already === version) { document.body.dataset.addonUpgraded = 'kept'; return; }
  const tryNow = () => {
    if (onItsWay()) { document.body.dataset.addonUpgraded = 'waiting'; setTimeout(tryNow, 250); return; }
    try { sessionStorage.setItem(reloadedFor, version); } catch { /* reloaded all the same */ }
    location.reload();
  };
  tryNow();
}
