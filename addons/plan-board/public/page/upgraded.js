import { writing } from './shared.js';

// An open page and the Add-on that drew it (#3074). Each of the page's sockets, the board's (live.js) and the bell's /live
// (bell.js), says in its hello the version of the Add-on it reaches now. A page drawn by another (the install upgraded
// while it was open) reloads itself, so it never sends a request in the shape of the Add-on it was drawn by, but only
// once nothing of its own is on its way: no write sent or waiting, no drag, no edit open. Until then it looks again a
// moment later. It reloads once for a version: a page still drawn by another after that reload keeps going as it is, until
// a hello says a newer version still.
// Its body says which it is doing (`data-addon-upgraded`): `waiting` while something of its own holds the reload back,
// `kept` once it stays as it is after its one reload.

const drawnBy = document.body.dataset.planBoardVersion;
/** What an area says is of its own and on its way (a board's writes waiting their turn, its edits open). */
const holds = [];
/** An area's own check, true while something of its own is on its way: the page is not reloaded under it. */
export const holdsReload = check => { holds.push(check); };
const reloadedFor = 'plan-board-reloaded-for';
/** The version the page last heard, when it is not its own: a hello saying it again changes nothing, a newer one is followed. */
let heard = null;
/** A reload is waiting for nothing to be on its way. */
let reloading = false;

/**
 * The words a box holds as saved: what an area says it drew or saved there (a card's title, `data-drawn`; the board's
 * description, `data-from`), else the words it was drawn with.
 * @param {HTMLInputElement | HTMLTextAreaElement} box
 */
const saved = box => box.dataset.drawn ?? box.dataset.from ?? box.defaultValue;
/**
 * A text being typed: a box holding words other than those it holds as saved (a draft, a name being changed, a search
 * typed, words taken out), or an editable region with the focus. A box whose words are as saved holds nothing back.
 */
const typing = () => {
  if (document.activeElement?.isContentEditable) return true;
  return [...document.querySelectorAll('textarea, input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"], input[type="number"]')]
    .some(box => box.value !== saved(/** @type {HTMLInputElement | HTMLTextAreaElement} */ (box)));
};
/** Whether anything of the page's own is on its way. */
export const onItsWay = () => writing() || document.body.classList.contains('dragging') || typing() || holds.some(check => check());

/** A socket's hello said the Add-on's version: a page drawn by another reloads once it is idle. */
export function heardVersion(version) {
  if (typeof version !== 'string' || !drawnBy || version === drawnBy || version === heard) return;
  heard = version;
  // A reload already waiting reloads into whichever version the Add-on is at by then.
  if (reloading) return;
  let already = null;
  try { already = sessionStorage.getItem(reloadedFor); } catch { /* no storage: `heard` keeps it to one reload a version */ }
  if (already === version) { document.body.dataset.addonUpgraded = 'kept'; return; }
  reloading = true;
  const tryNow = () => {
    if (onItsWay()) { document.body.dataset.addonUpgraded = 'waiting'; setTimeout(tryNow, 250); return; }
    try { sessionStorage.setItem(reloadedFor, heard); } catch { /* reloaded all the same */ }
    location.reload();
  };
  tryNow();
}
