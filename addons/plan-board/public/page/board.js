import { api, boardPage, canChange, canvas, editRefusal, el, failedWith, later, notice, readLimit, say, t } from './shared.js';
import { drain, letGo } from './changes.js';
import { draw } from './lists.js';
import { closeCard, foundOf, openCard } from './card.js';
import { readHistory } from './comments.js';
import { closed, gone, readArchived } from './board-menu.js';
import { readActivity } from './activity.js';
import { held } from './state.js';
import { visiting } from './who.js';
import { hold, region } from './settled.js';
import { readOrder } from './read-order.js';
import { boardDrawn } from './timings.js';
import { itsTurn, waits } from './leaving.js';
import { drawAgain } from './drawn-again.js';

// The board as the page holds it (#1368, #1369, #1701): read from the Add-on's API, read again when it may be missing
// something, and every write of it, one after another in the order they were made.
export const boardId = boardPage.dataset.board;
/** @type {{id:string,name:string,lists:any[],archivedLists:any[]}|null} */
Object.assign(held, { board: null });
// What is open on the board: the card composer (its list and where it adds), the list composer, the list whose
// name is being changed, and the list whose menu is open. The board menu's own state is with it, below.
Object.assign(held, { composer: null, draft: '', addingList: false, listDraft: '', renaming: null, menu: null });
// The collapsed lists a Viewer opened on this page for themselves.
export const openedHere = new Set();
Object.assign(held, { dragged: false, dragging: false });
export const listOf = id => held.board.lists.find(list => list.id === id);
/**
 * The card, or the list, the board holds now, by the id of one a control or a write's caller kept (#2546, #3082, ADR 0064):
 * a board read again since that control was drawn, or since the write was sent, put new objects in the board's place, and
 * what is written or drawn on the copy the page dropped is shown nowhere. Code that writes or draws a card or a list after
 * an `await` or a redraw takes it here at that moment; one the board no longer holds is the one kept.
 */
export const current = card => held.board?.lists.flatMap(list => list.cards).find(one => one.id === card.id) ?? held.board?.archivedCards?.find(one => one.id === card.id) ?? card;
export const currentList = list => held.board?.lists.find(one => one.id === list.id) ?? held.board?.archivedLists?.find(one => one.id === list.id) ?? list;

// A card's own address opens the board with that card open on it (#1372).
let startCard = boardPage.dataset.card;
/**
 * The board as the store holds it, up to its change `lastChange`; asked while a read is on its way, it is read again
 * once that one is back, as the first may have been read before something it must hold.
 */
Object.assign(held, { loading: false, loadAgain: false, lastChange: 0, since: undefined, gone: false });
// A read that failed is tried again, at once and then less often; until one is back, others' changes wait (the board
// shown may be missing some made before them).
export let readTries = 0, readAgain = 0, behind = false;
/**
 * The board is read beside its socket, not after its hello (#3081), so its lists and Plan cards are drawn without
 * waiting for it. The hello says the board's newest change once the socket watched it (`upTo`): every later change comes
 * on the socket, so a read that holds that change, or a later one, misses none, and one begun before the hello that
 * holds less is read again, once. A card that mirrors another board's (#1379) is not told of a change of that card made
 * before the socket watched: a board that shows one, among its lists or its archived cards, is read again too. `socketFrom` is null until a hello is heard.
 */
Object.assign(held, { socketFrom: null });
const showsMirror = () => held.board.lists.some(list => list.cards.some(card => card.mirrorOf)) || (held.board.archivedCards ?? []).some(card => card.mirrorOf);
const missesSome = () => held.socketFrom !== null && (held.lastChange < held.socketFrom || showsMirror());
/** The board's socket said hello: from `upTo` on, every change of the board comes on it. @param {number} upTo */
export const heardFrom = upTo => {
  held.socketFrom = upTo;
  // A read on its way is checked once it is back; a board read before the hello is read again if it may miss a change,
  // and one that failed and waits to be tried again is tried at once.
  if (!held.loading && (behind || (held.board && missesSome()))) refresh();
  // No read follows: the board drawn is the one the page settles on (#3119).
  else if (!held.loading) letGoForHello();
};
/**
 * The board is gone, or no longer the person's to read: its socket was dropped and the Add-on answered its activity with
 * 404 (live.js dropped). What was read of it is taken off the page, and a read still on its way is not drawn: the board
 * read beside the socket (#3081) may have been answered before the person lost it.
 */
export const boardGone = () => {
  noHello();
  held.gone = true;
  boardReads.anew();
  clearTimeout(readAgain);
  gone();
};
/**
 * A board read before its socket's hello that shows a mirror is read again when the hello comes (heardFrom), so it is not
 * yet the board the page settles on: its region stays busy from that read's drawing until the next read takes it over, or
 * until no hello is waited for, its socket closed or dropped before it (live.js) or the board gone (#3119). A test or a screen
 * reader waiting on the board then never takes the first drawing for the last, whose Plan cards the second one redraws.
 */
let untilHello = null, helloComes = true;
/** A read begins, which holds the region itself, or no hello will come: the hold kept for the hello is let go. */
const letGoForHello = () => { untilHello?.(); untilHello = null; };
/**
 * No hello is waited for any more (live.js): a visitor's page has no socket, and one whose socket closed or dropped before
 * its hello says so (closed, or reconnecting): a board read before it is settled as it is, and read again once a hello comes.
 */
export const noHello = () => { helloComes = false; letGoForHello(); };
/** A hello is still to come, as none has been heard and the socket may still say one. */
const helloAwaited = () => helloComes && held.socketFrom === null;
export const busy = () => held.dragging || held.renaming !== null;
/**
 * The order of the board's reads (#3082, ADR 0064): one is open at a time, and one asked while it is open is asked once it
 * is back (`loadAgain`), so a read that holds more is never drawn over by one that holds less. Each takes its number as it
 * is sent and is drawn through the order, so a read the board's end fenced (`boardGone`) is never drawn.
 */
const boardReads = readOrder();
/**
 * What waits for the board's first read (#3492): the reads nothing on the first drawing needs (the person's acts, the
 * board's rules for its buttons) are sent once the board's own read is back, drawn or failed, so the one read its first
 * Plan card waits for is the page's first, never sent behind them on the browser's few connections.
 */
let firstBack = false;
const afterFirst = [];
/** Work run once the board's first read is back: at once when it is. @param {() => void} work */
export function afterBoardRead(work) { if (firstBack) work(); else afterFirst.push(work); }
// The board's lists and cards are a region that reads (#2890, settled.js): busy from the page's start until its first
// read is drawn, and while each read after it is open. A read that hands over to the next (`loadAgain`) keeps it busy.
region('board', () => canvas);
let firstRead = hold('board');
/**
 * The regions a board's read or write draws anew once its answer is drawn (#3082, #3074): the board, the open card (draw
 * draws it again) and the Dashboard (drawn from the board, every tile anew). Each is held busy from the ask until the
 * answer is drawn, so nothing that waits on one is told it settled while an answer on its way will draw over it.
 */
const redrawnRegions = ['board', 'card', 'dashboard'];
const holdRedrawn = () => { const holds = redrawnRegions.map(name => hold(name)); return () => { for (const done of holds) done(); }; };
/**
 * Whether a board answered 404 may still be the person's: their session ended, or it could not be checked. Asked without
 * one, a board answers as to a visitor, 404 unless it is public, which says nothing of it: it stays as it is, with what is
 * open and being written on it, and is read again until they are signed in. One the server knows is asked of once more,
 * as they may have signed in since that answer. Answers why it may be, the refusal met on the way (`signedOut` when the
 * session ended) or nothing refused, and null when it is not theirs. A check never answered says nothing of it either.
 */
const mayStillBeTheirs = async () => {
  const why = error => error.status === 404 || error.status === 403 ? null : error;
  try { await api('GET', 'me', undefined, false, {}, readLimit); } catch (error) { return why(error); }
  return api('GET', `boards/${boardId}`, undefined, false, {}, readLimit).then(() => ({}), why);
};
export const load = () => {
  clearTimeout(readAgain);
  if (held.gone) return;
  if (held.loading) { held.loadAgain = true; return; }
  // A drag or a rename under way keeps the board it started on: the board is read once it ends (idle). A write of
  // this page's waiting may be missing from a read now: the board is read once it is saved (write).
  if (busy() || held.waiting > 0) { held.stale = true; return; }
  held.loading = true;
  const writesBefore = held.writesMade;
  // Begun before the socket said hello: what it reads may be older than the first change the socket carries.
  const beforeHello = held.socketFrom === null;
  const done = holdRedrawn();
  const mine = boardReads.next();
  letGoForHello();
  // No other read is asked while this one is open, so one never answered fails at the limit and is asked again (#5166).
  api('GET', `boards/${boardId}`, undefined, false, {}, readLimit).then(read => {
    if (held.gone || boardReads.older(mine)) return;
    if (busy()) { held.stale = true; return; }
    // A write made on the page while the board was read may be missing from what was read: the page keeps its own
    // board, and reads it again once that write is saved (its own change comes back marked as its own, not applied).
    if (held.writesMade !== writesBefore) { if (held.waiting > 0) held.stale = true; else held.loadAgain = true; return; }
    // Closed or reopened while this page missed it (its socket was down): the page is drawn again for what it is now.
    if (Boolean(read.closed) !== closed) { drawAgain(); return; }
    boardReads.draw(mine);
    held.board = read;
    held.lastChange = read.lastChange ?? 0;
    // Undo, redo and repeat (#1391) read the acts made since the page first read the board.
    held.since ??= held.lastChange;
    // Read before the hello, and older than what the socket carries from: it is drawn, and read again at once.
    if (beforeHello && missesSome()) held.loadAgain = true;
    // Read before the hello, which has not come yet, and showing a mirror: the hello reads it again, so it is not settled.
    else if (helloAwaited() && showsMirror()) untilHello ??= hold('board');
    // Every write of this page is saved and in what was read.
    held.ownOnItsWay = 0;
    readTries = 0;
    held.unsaved = false;
    if (behind) { behind = false; say(canChange ? '' : editRefusal()); }
    if (held.composer && !listOf(held.composer.list)) held.composer = null;
    draw();
    // The board's open, timed to its first Plan card drawn (#3419).
    boardDrawn();
    // An open Activity panel or Archived items panel holds what was read (#3674): a change the page could not put on
    // it, or let go waiting, is in them once read again.
    if (held.menuPanel === 'archived') readArchived();
    if (held.menuOpen && held.menuPanel === 'activity') readActivity();
    if (startCard) { openCard(startCard, { push: false }); startCard = undefined; }
    else if (held.opened && !foundOf(held.opened)) closeCard(false);
    else if (held.opened && !held.cell) readHistory();
  }, async error => {
    if (held.gone || boardReads.older(mine)) return;
    const unknown = error.status === 404 && held.board && !visiting && await mayStillBeTheirs();
    if (held.gone || boardReads.older(mine)) return;
    // A board deleted, or no longer the person's to see, is not read again.
    if (!unknown && (error.status === 404 || error.status === 403)) {
      gone();
      if (error.status === 403) canvas.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') }));
      return;
    }
    // The board read last stays shown, and is read again by itself, which is said once. A change that was not saved is what
    // the person is told of, however often the read after it fails: the board shows it until that read is back (#4194).
    // A read refused because their session ended goes on asking them to sign in: no connection is down (#4452).
    const refusal = unknown || error;
    if (held.board) { if (held.unsaved) notice(refusal.reason === 'signedOut' ? failedWith(refusal) : t('saveFailedAway')); else if (!behind) notice(t('boardBehind')); held.unsaved = false; }
    else canvas.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') }));
    behind = true;
    // Every change that came meanwhile was saved before the next read begins, which holds it.
    letGo();
    readAgain = setTimeout(load, later(readTries++));
  }).finally(() => {
    held.loading = false;
    if (held.loadAgain) { held.loadAgain = false; load(); } else drain();
    done();
    firstRead?.(); firstRead = null;
    if (!firstBack) { firstBack = true; for (const work of afterFirst.splice(0)) work(); }
  });
};
/** The board read again: now, or once every write of this page waiting is saved, so none of them is dropped. */
export const refresh = () => { if (held.waiting === 0) load(); else held.stale = true; };
// A draw a held finger puts off keeps the regions it draws busy until idle draws it, so a read drawn after the hold is
// not said to be settled while its answer waits (#2890).
const drawHolds = new Map();
/** The regions a draw put off by a held finger will draw, held busy until it is drawn. @param {...string} names */
export const holdUntilDrawn = (...names) => { for (const name of names) if (!drawHolds.has(name)) drawHolds.set(name, hold(name)); };
/** A drag or a rename ended: the board read again if it was asked for meanwhile, and others' changes put on it. */
export const idle = () => {
  // What the page was asked to draw while a finger was held, drawn once nothing is held or carried (#2546); the regions
  // it draws settle once it is drawn.
  if (held.drawWaits && !held.fingerHeld && !held.dragging) {
    const asked = held.drawWaits; held.drawWaits = null; draw(...asked);
    for (const done of drawHolds.values()) done();
    drawHolds.clear();
  }
  if (held.stale && held.waiting === 0) { held.stale = false; load(); } else drain(); };
/**
 * A write: the board is drawn as it will be, then the API is asked, one write after another in the order they were
 * made, so a list or a Plan card just added has its id before the next write names it (its path and body are read
 * when its turn comes). When the store spread a list's neighbours out again, their new positions come with the answer
 * and are put on the page. After a refusal, or a write the API never answered within its time limit (`api`, shared.js),
 * the board is read again, once no write waits any more, so nothing added on the page meanwhile is dropped from it: a
 * lost write may have been saved, so the page holds what the board says rather than what it showed.
 */
Object.assign(held, { writes: Promise.resolve(), waiting: 0, stale: false, writesMade: 0 });
// This page's writes saved whose change has not come back on its socket yet: a change of someone else's that comes
// before it was made before it, and put on the page it could undo it there, so the board is read again instead.
Object.assign(held, { ownOnItsWay: 0 });
// Writes the API never answered within their limit (#3166), whose change may still come on the socket after the board was
// read again: a change of one of theirs is read again, never taken as one this page already drew (changes.js `drain`).
Object.assign(held, { lost: 0 });
// A write of this page was not saved, and the board has not been read since (#4194).
Object.assign(held, { unsaved: false });
/**
 * Nothing is sent while the browser has no connection (#5231): a write asked then would fail, and the board read after it
 * would take the change off the page, a new Plan card's words with it. A write whose turn comes meanwhile keeps its place
 * until the server answers again, and the ones after it wait behind it. It was never sent, so it is never saved twice; one
 * whose connection drops once it is sent is lost, as below.
 */
const away = () => navigator.onLine === false;
async function connected() {
  for (let tries = 0; away() || tries; tries++) {
    if (away()) await new Promise(back => addEventListener('online', back, { once: true }));
    // The browser says so as the network comes, often a moment before the server can be reached.
    if (await api('GET', 'me', undefined, false, {}, readLimit).then(() => true, error => Boolean(error.status))) return;
    await new Promise(tried => setTimeout(tried, later(tries)));
  }
}
/** The lists whose move is still waiting, and how many of their moves wait. */
export const moving = new Map();
/**
 * Each write holds the regions its answer draws anew busy (`redrawnRegions`) from the moment it is made until its answer is
 * drawn (#3082, from #3068): its caller draws the answer as soon as it has it, in the reactions of the promise this
 * returns, so the regions are let go on the page's next task once the answer is read, refused or lost.
 * @param gone the message said when the store answers that what was written to is gone (404), instead of saveFailed;
 * @param headers go with a file sent as it is (#1375)
 * @param changes how many changes of the board it makes, each coming back on the socket as the page's own: one unless the
 * answer says how many (`entries`); 0 for a write that changes none, such as the Dashboard's tiles
 * @param usable whether a success's answer holds what its caller draws (#3613): one that does not was cut on its way, so
 * it counts as lost, as one never answered does, before it is counted or drawn
 */
export const write = (method, path, body, { gone, headers, changes, answered, usable } = {}) => {
  held.waiting++;
  held.writesMade++;
  // One that waits for the connection draws nothing yet, so nothing is said to be on its way until its turn.
  let drawnAll = away() ? null : holdRedrawn();
  const one = waits({ method, path, body, headers });
  if (away()) notice(t('savedOnceConnected'));
  const run = held.writes.then(async () => {
    if (away()) { drawnAll?.(); drawnAll = null; await connected(); }
    drawnAll ??= holdRedrawn();
    if (!itsTurn(one)) return null;
    try {
      const made = await api(method, typeof path === 'function' ? path() : path, typeof body === 'function' ? body() : body, true, headers);
      if (usable && !usable(made)) throw Object.assign(new Error('unusable answer'), { lost: true });
      // A write that changed many cards at once (#1378) says how many changes it sent; any other sent one.
      held.ownOnItsWay += changes ?? (Number.isInteger(made?.entries) ? made.entries : 1);
      if (made?.spreadOut) placed(made.spreadOut);
      return made;
    }
    // A refusal its caller answers itself (`answered`, #3421: a description saved over a newer one) is not said here.
    catch (error) { if (error?.lost) held.lost++; if (!answered?.(error)) { notice(gone && error?.status === 404 ? t(gone) : failedWith(error)); held.unsaved = true; } held.stale = true; return null; }
    finally { if (--held.waiting === 0 && held.stale) { held.stale = false; await load(); } }
  });
  held.writes = run.then(() => {}, () => {});
  const letGo = () => { setTimeout(() => drawnAll(), 0); };
  run.then(letGo, letGo);
  return run;
};
/** Where the store put each list or Plan card it spread out. */
export const placed = moved => {
  const at = new Map(moved.map(one => [one.id, one.position]));
  for (const list of [...held.board.lists, ...held.board.archivedLists]) {
    if (at.has(list.id)) list.position = at.get(list.id);
    for (const card of list.cards ?? []) {
      if (at.has(card.id)) card.position = at.get(card.id);
      // A card's checklists and their items (#1374).
      for (const checklist of card.checklists ?? []) {
        if (at.has(checklist.id)) checklist.position = at.get(checklist.id);
        for (const item of checklist.items) if (at.has(item.id)) item.position = at.get(item.id);
      }
    }
  }
};

// ---------- everyone's changes, as they happen ----------
/**
 * The changes the socket brought that are not on the page yet, in the order they were made. They are put on the
 * board while nothing of this page's own is under way: a write of its own waiting means the board is read again once
 * it is saved (so neither undoes the other on the page), and a drag or a rename in progress takes them when it ends.
 */
