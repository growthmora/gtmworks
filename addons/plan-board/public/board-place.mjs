// Where a board stands, kept while its browser tab is open (#5353): how far along it is scrolled and, in each of its lists, the card
// at the top of the list's view. A look at a chat then costs nothing: the board is put back there when it is drawn again. A Plan
// board's page asks this (page/lists.js) and so does gtmworks's Kanban board (app/board-place.ts). It is in the tab's own session
// storage, by the board, because each board's page is loaded anew; nothing is sent.

/**
 * A board's parts: `list` finds its lists' scrolling boxes, `card` the cards in one, and `listId` and `cardId` are the `data-` names their ids stand under.
 * @typedef {{list:string,listId:string,card:string,cardId:string}} Parts
 * @typedef {{card?:string,gap:number,top:number}} Stand `gap`: how far the card's top is above the view's; `top`: how far down the list is, for a card that is there no more
 * @typedef {{left?:number,lists?:Record<string,Stand>}} Place
 */
const at = (/** @type {string} */ board) => `gw-board-place:${board}`;

/** @param {string} board @returns {Place} */
function kept(board) {
  try { const place = JSON.parse(sessionStorage.getItem(at(board)) ?? 'null'); return place && typeof place === 'object' ? place : {}; } catch { return {}; }
}

/** How far down its list a card stands. @param {HTMLElement} list @param {HTMLElement} card */
function downIn(list, card) {
  let top = 0, box = /** @type {HTMLElement|null} */ (card);
  while (box && box !== list && list.contains(box)) { top += box.offsetTop; box = /** @type {HTMLElement|null} */ (box.offsetParent); }
  return box === list ? top : top - list.offsetTop;
}
const idIn = (/** @type {HTMLElement} */ list, /** @type {string} */ name) => /** @type {HTMLElement|null} */ (list.closest(`[data-${name}]`))?.getAttribute(`data-${name}`) ?? null;

/**
 * Notes where a scroll left the board: along itself, or down the list that was scrolled. A board that is going, with no size, says nothing.
 * @param {string} board @param {HTMLElement} drawn the board's own scrolling box @param {HTMLElement} scrolled @param {Parts} parts
 */
export function noteBoardPlace(board, drawn, scrolled, { list, listId, card, cardId }) {
  if (!scrolled.clientHeight) return;
  const place = kept(board);
  if (scrolled === drawn) place.left = Math.round(drawn.scrollLeft);
  else {
    const id = scrolled.matches(list) && idIn(scrolled, listId); if (!id) return;
    const top = Math.round(scrolled.scrollTop), lists = { ...place.lists }; delete lists[id]; place.lists = lists;
    if (top > 0) {
      // The first card that ends below the view's top, by halves: this runs at every frame of a scroll, down a list of hundreds.
      const cards = /** @type {NodeListOf<HTMLElement>} */ (scrolled.querySelectorAll(card)); let from = 0, to = cards.length;
      while (from < to) { const half = (from + to) >> 1; if (downIn(scrolled, cards[half]) + cards[half].offsetHeight > top) to = half; else from = half + 1; }
      const first = cards[from];
      lists[id] = { top, gap: first ? top - downIn(scrolled, first) : 0, ...(first ? { card: first.getAttribute(`data-${cardId}`) ?? undefined } : {}) };
    }
  }
  try { sessionStorage.setItem(at(board), JSON.stringify(place)); } catch { /* A browser that keeps nothing opens the board at its start. */ }
}

/** Puts a board just drawn back where it stood. @param {string} board @param {HTMLElement} drawn @param {Parts} parts */
export function putBackBoard(board, drawn, { list, listId, card, cardId }) {
  const { left, lists = {} } = kept(board);
  if (left) drawn.scrollLeft = left;
  for (const box of /** @type {NodeListOf<HTMLElement>} */ (drawn.querySelectorAll(list))) {
    const stand = lists[idIn(box, listId) ?? '']; if (!stand) continue;
    const first = stand.card ? /** @type {HTMLElement|null} */ (box.querySelector(`${card}[data-${cardId}="${CSS.escape(stand.card)}"]`)) : null;
    box.scrollTop = first ? downIn(box, first) + stand.gap : stand.top;
  }
}

/**
 * What a list was narrowed by, its search words and filters, kept in the browser tab's session storage as a board's place is (#5420).
 * `list` names whose it is, the reader's, and which list; null is for one that shows everything. gtmworks's own lists ask it too (app/narrowed.ts).
 * @param {string} list @param {unknown} by
 */
export function keepNarrowed(list, by) {
  try { if (by == null) sessionStorage.removeItem(narrowedAt(list)); else sessionStorage.setItem(narrowedAt(list), JSON.stringify(by)); } catch { /* A browser that keeps nothing opens the list whole. */ }
}
/** @param {string} list @returns {unknown} */
export function narrowedBy(list) {
  try { return JSON.parse(sessionStorage.getItem(narrowedAt(list)) ?? 'null'); } catch { return null; }
}
const narrowedAt = (/** @type {string} */ list) => `gw-narrowed:${list}`;
