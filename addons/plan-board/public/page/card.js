import { api, between, boardPage, canChange, canvas, colours, colourWords, editRefusal, el, neighboursAmong, photoCredit, say, t, visitor } from './shared.js';
import { drawCardActs } from './acts.js';
import { drawCardButtons } from './buttons.js';
import { boardId, current, holdUntilDrawn, listOf, write } from './board.js';
import { coverOf, draw, drawFront, drawShownView, frontFocus, progressOf, votesSaid } from './lists.js';
import { drawDescription } from './description.js';
import { drawPopover } from './card-popovers.js';
import { drawAttachments, drawViewer, openCoverPhotos, readMyStickers } from './attachments.js';
import { drawChecklists, forgetChecklists, savedAs } from './checklists.js';
import { cardKeys } from './card-keys.js';
import { historyBox, startHistory, watchCard } from './comments.js';
import { startDrag } from './drag.js';
import { visiting } from './who.js';
import { roleOf } from '../card-role.mjs';
import { drawQuick } from './quick-editor.js';
import { drawCardFields, fieldsShown } from './custom-fields.js';
import { drawCardLocation, locationAction } from './map.js';
import { held } from './state.js';
import { busyOf, region } from './settled.js';
import { day, when } from './activity-words.js';
import { chip } from './front-parts.js';
import { filterOn } from '../card-filter.mjs';
import { icon } from '../card-icons.js';
import { placeCardPopover, popoverTrigger, sideOf } from './popover-place.js';
import { popoverHead } from './popover-parts.js';
import { colourBlindSwitch, doneButton, drawDates, drawTitle, watchSticky } from './card-parts.js';
import { drawMirror } from './card-mirror.js';
import { drawCardMenu } from './card-menu.js';
import { takeFiles } from './card-drop.js';
import { cardSize, sizeButton } from './card-size.js';
import { drawCell, endCell } from './table-cells.js';
// The labels' switch is drawn from the labels popover too (card-popovers.js), as it always was through this module.
export { colourBlindSwitch };

/** When this area starts among the board page's (../../areas.mjs pageAreas). */
export const starts = { when: 'board' };

// The open card (#1372, #1379, #1701): opened over its board at its own address, drawn whole, and saved as it changes:
// its title, its members, its dates, its place, its archive, its template and votes, and the person's colour-blind mode.
export const myself = boardPage.dataset.person;
export { colours, colourWords };
export const repeatWords = { daily: t('repeatDaily'), weekly: t('repeatWeekly'), monthly: t('repeatMonthly'), yearly: t('repeatYearly') };
export const reminderWords = { 0: t('reminderAtDue'), 5: t('reminderMinutes', '5'), 10: t('reminderMinutes', '10'), 15: t('reminderMinutes', '15'),
  60: t('reminderHour'), 120: t('reminderHours', '2'), 1440: t('reminderDay'), 2880: t('reminderDays', '2') };
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export { day, when, initials };
const pad = number => String(number).padStart(2, '0');
export const localDate = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
export const localTime = at => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
export const personOf = id => (held.board?.people ?? []).find(person => person.id === id) ?? { id, name: '?' };
import { agentClass, initials, withPhoto } from './faces.js';
// A person's face colour, one of the label accents, the same for the same person (never an Agent's own colour).
const faceColours = ['green', 'yellow', 'orange', 'red', 'purple', 'blue', 'sky', 'lime', 'pink', 'black'];
export const faceColour = person => `var(--pb-acc-${faceColours[[...String(person?.id ?? person?.name ?? '')].reduce((sum, char) => sum + char.codePointAt(0), 0) % faceColours.length]}-3)`;

/** The open card: its id, the popover open in it, and what the popovers hold while they are open. */
Object.assign(held, { opened: null, popover: null, editing: null, search: '', windowKept: null });
// The open card's own parts (#2355): its comments and activity pane, its actions menu and its compact band once the title
// scrolls away. The pane is the person's own and stays as they leave it; the other two close with the card.
Object.assign(held, { pane: true, actionsOpen: false, fromMenu: false, drawnCard: null, titleTyping: null });
// Each opening of a card counts anew (#2670): a card closed and opened again is a new opening, so something waiting on
// the first (a card button's close, buttons.js) leaves the second alone.
Object.assign(held, { opening: 0 });
export const cardOf = id => { for (const list of held.board?.lists ?? []) { const card = list.cards.find(one => one.id === id); if (card) return { card, list }; } return null; };
/** A card on the board, or one of its archived cards (#1379), which opens saying it is archived. */
export const foundOf = id => {
  const found = cardOf(id);
  if (found) return found;
  const card = held.board?.archivedCards?.find(one => one.id === id);
  return card && listOf(card.list) ? { card, list: listOf(card.list), archived: true } : null;
};
const address = (path, replace = false) => {
  // The board's filter (#1390) is the address's query: it holds as a card opens and closes.
  const to = new URL(path, document.baseURI);
  to.search = location.search;
  history[replace ? 'replaceState' : 'pushState']({ planBoard: true }, '', to);
  dispatchEvent(new Event('planboard:address'));
};

/** Opens a card at its address: a new entry in the history, or in place of the one open (the arrows), so Back closes it. */
export function openCard(id, { push = true, replace = false } = {}) {
  if (!foundOf(id) || id.startsWith('pending-')) return;
  if (!held.opened) held.windowKept = document.activeElement;
  // A card opened whole from its own quick editor (Back) starts its history as one opened anew does.
  const another = held.opened !== id || held.quick || Boolean(held.cell);
  // A card opened whole is never in the quick editor, nor holds another card's draft there (#1378).
  held.cell = null; held.opened = id; held.popover = null; held.popoverFrom = null; held.actionsOpen = false; held.editing = null; held.search = ''; held.viewing = null; held.quick = false; held.quickDraft = null;
  if (another) { startHistory(id); held.opening++; }
  // Opened anew, the card is the latest of the person's recent cards (#2451), which the search box offers: only a note,
  // so a failure to write it changes nothing on the page.
  if (another && !visitor) api('POST', `cards/${id}/viewed`).catch(() => {});
  forgetChecklists();
  if (push) address(`c/${id}`, replace);
  drawCard();
  cardWindow.querySelector('.card-window').focus();
}
export function closeCard(push = true) {
  if (!held.opened) return;
  if (held.cell) return endCell();
  const was = held.opened; held.placeIn = null;
  // The quick editor has no address of its own (#1378): closing it leaves the address as it is.
  if (held.quick) { push = false; held.quick = false; held.quickDraft = null; }
  held.opened = null; held.popover = null; held.actionsOpen = false; held.editing = null; held.viewing = null; held.describing = null; held.drawnCard = null;
  startHistory(null);
  forgetChecklists();
  if (push) address(`b/${boardId}`);
  drawCard();
  const front = canvas.querySelector(`[data-card="${was}"]`);
  (front ?? keptAgain())?.focus();
}
/**
 * Where the keyboard was when the card opened. The Table or the Calendar (#1387) drawn again meanwhile puts the same
 * control back, found by its `data-key`; a card no longer shown there leaves the keyboard on the view's own button.
 */
function keptAgain() {
  const kept = held.windowKept;
  if (!kept || kept.isConnected) return kept;
  const key = kept.closest?.('[data-key]')?.dataset.key;
  return (key && canvas.querySelector(`[data-key="${CSS.escape(key)}"]`))
    || (canvas.dataset.view && canvas.dataset.view !== 'board' ? document.getElementById('views-button') : null);
}

/**
 * A change to the open card: drawn at once, then saved. The card's fields are put back as the store has them only from
 * the answer to its last change still waiting: an earlier answer does not know of the changes made after it, and
 * would undo them on the page. A form open in a popover (the dates, the move, a label being made or edited) is not
 * drawn again under the person's hands; the card behind it is, once the form closes.
 */
const changing = new Map();
// The Dates form is drawn again only when the card's stored dates are no longer those it shows (a repeating card
// moved on by a mark of done saved meanwhile): it never shows dates the card does not have.
Object.assign(held, { datesShown: null });
export const datesOf = card => card ? [card.start, card.due, card.repeat, card.reminder].join('|') : null;
// The forms of the card's actions (#1379) and a form being filled in a checklist's popover (#1374: adding a checklist,
// an item's due date) are not drawn again either: their choices are the person's.
const forms = new Set(['move', 'copy', 'fromTemplate', 'mirror', 'checklist', 'item-due']);
export const redraw = () => {
  if (held.popover === 'dates' ? held.datesShown !== datesOf(cardOf(held.opened)?.card) : !forms.has(held.popover) && !held.editing) drawCard();
  else showFeatures();
};
/**
 * A feature turned off or on while the open card is not drawn again (#1386): the form or editor open in it keeps the
 * person's choices, and what the feature offers (each part marked `data-feature`, drawn whether it is on or not) is
 * hidden or shown at once.
 */
function showFeatures() {
  cardWindow.querySelectorAll('.card-window [data-feature]').forEach(part => { part.hidden = !held.board.features?.[part.dataset.feature]; });
}
/**
 * @param path the path after the card's (from '' or '/'), or another path of the API, or a function giving it when the
 * write's turn comes
 * @param options `draw`: false saves without drawing the card again; `front`: the card front is drawn again too (a
 * checklist's change moves its badge); `saved`: given the answer as soon as it comes, before the card's fields are put
 * back (the ids and positions of what the change made); `refused`: it is refused, before the card is drawn again (a move
 * puts back what it moved); `path`: a function giving a whole path of its own (an attachment's or a sticker's, which
 * answer the card all the same); `headers`: go with a file sent as it is (#1375)
 */
export function saveCard(card, path, method, body, { draw: now = true, front = false, saved, refused, answered, path: at, headers } = {}) {
  // The card the board holds now, as board.js's `current` says (#2546, ADR 0064).
  card = current(card);
  // The one write of a card's own parts (#3703, design-reference-layout's GW.write): one who may not change the board
  // sends nothing, whatever drew the control or however it was reached (a key, a forced field), and is told what lets
  // them. A vote may come from the Company (#2449): the store says who may cast one.
  if (!canChange && path !== '/vote') { say(editRefusal('change')); refused?.(); if (now) { if (front) draw(); else drawCard(); } return Promise.resolve(null); }
  if (now) { if (front) draw(); else drawCard(); }
  changing.set(card, (changing.get(card) ?? 0) + 1);
  const where = () => { if (at) return at(); const asked = typeof path === 'function' ? path() : path; return asked === '' || asked.startsWith('/') ? `cards/${card.id}${asked}` : asked; };
  return write(method, where, body, { headers, answered }).then(made => {
    const left = changing.get(card) - 1;
    if (left) changing.set(card, left); else changing.delete(card);
    if (made) { saved?.(made); keepPositions(card, made); }
    if (!made || left) { if (!made) { refused?.(); redrawFront(card); } return made; }
    const badge = progressOf(card);
    // Renamed when the write sent a name: the card's name was set before it went, so the answer's alone does not tell.
    const renamed = Object.getPrototypeOf(body ?? 0) === Object.prototype && 'name' in body;
    for (const field of ['name', 'start', 'due', 'complete', 'repeat', 'reminder', 'members', 'labels', 'checklists', 'description', 'attachments', 'cover', 'stickers', 'number', 'template', 'voters', 'comments', 'fields', 'location']) card[field] = made[field];
    // A link to a board comes with the board when a rename made it one (#1378). A rename that links to no board, or to
    // one not the Company's, drops the board it linked before; any other change leaves it as it is.
    if (made.linked) card.linked = made.linked; else if (renamed || roleOf(card.name)?.role !== 'board') delete card.linked;
    const answered = progressOf(card);
    if (answered.done !== badge.done || answered.total !== badge.total) draw(); else { redrawFront(card); redraw(); }
    return made;
  });
}
/**
 * A card's dates saved as one change, naming the due date the person saw (#1881): a change worked out for an occurrence
 * a completion has moved the card on from changes nothing (store/cards.mjs).
 */
export const saveDates = (card, dates, seenDue, options) => saveCard(card, '', 'PATCH', { dates, due: seenDue }, options);
/** The saved positions of a card's checklists and items, from an answer: a later move works its number out from them. */
function keepPositions(card, made) {
  const at = new Map((made.checklists ?? []).flatMap(checklist => [[checklist.id, checklist.position], ...checklist.items.map(item => [item.id, item.position])]));
  for (const checklist of card.checklists) {
    if (at.has(checklist.id)) checklist.position = at.get(checklist.id);
    for (const item of checklist.items) if (at.has(item.id)) item.position = at.get(item.id);
  }
}
/** A card front drawn again in its place, as its card now is (its cover, badges and stickers). */
export function redrawFront(card) {
  // The Table, Calendar, Timeline or Dashboard view (#1387, #1388) is drawn again whole, keeping its order and the
  // keyboard where it was; the open card stays still, so a press that leaves its title still lands on what was pressed.
  if (canvas.dataset.view && canvas.dataset.view !== 'board') { if (!held.dragging) drawShownView(); return; }
  const was = canvas.querySelector(`[data-card="${card.id}"]`);
  if (held.dragging) return;
  if (held.fingerHeld) { held.drawWaits = []; holdUntilDrawn('board'); return; }
  // With the filter on, a change can take a card out of it or into it: the board is drawn again, so which cards show,
  // each list's count and the banner follow (#1876). draw() keeps the focused card.
  if (filterOn(held.filter)) { draw(undefined, { keepCard: true }); return; }
  if (!was) return;
  const onFront = was.contains(document.activeElement) ? frontFocus() : null;
  const front = drawFront(card);
  if (canChange) front.addEventListener('pointerdown', event => startDrag(event, front, 'card'));
  was.replaceWith(front);
  onFront?.();
}
export function toggleMember(card, person) {
  card = current(card);
  const on = card.members.includes(person);
  card.members = on ? card.members.filter(one => one !== person) : [...card.members, person];
  return saveCard(card, on ? `/members/${person}` : '/members', on ? 'DELETE' : 'POST', on ? undefined : { person });
}
export function toggleLabel(card, label) {
  card = current(card);
  const on = card.labels.includes(label.id);
  card.labels = on ? card.labels.filter(one => one !== label.id) : held.board.labels.filter(one => one.id === label.id || card.labels.includes(one.id)).map(one => one.id);
  // The label's id is read when the write's turn comes: one made a moment ago has its saved id by then.
  return saveCard(card, () => on ? `/labels/${label.id}` : '/labels', on ? 'DELETE' : 'POST', on ? undefined : () => ({ label: label.id }));
}
/** Space joins the card or leaves it: the open card, else the card front with focus or under the pointer. */
export let hovered = null;

// The peek slides in (work-card.css): a popover opened as it slides stands again under its button once it rests (#3703).
export const cardWindow = el('div', { class: 'card-backdrop', hidden: true, onpointerdown: event => { if (event.target === cardWindow) closeCard(); }, onanimationend: event => { if (event.target.matches('.card-window')) placeCardPopover(event.target); } });
// The open card is a region that reads (#2890, settled.js): its history, read as it opens (comments.js), and each read of
// it after; its window says so as it is drawn.
region('card', () => cardWindow.querySelector('.card-window'));

/**
 * While a card is open the board behind it is inert: no pointer, focus or reader reaches it. Share opened over the card
 * from its comment's @ list (#2940, sharing.js showShare) is not behind it. The side peek and Open full on a computer leave
 * the board's head row usable (#3810): a press in it closes the card first, as a press on the board does, so what the head
 * opens stands where the card was, and the head keeps the keyboard.
 */
// A Table cell's editor (table-cells.js, .cell-host) keeps the whole board behind it, head included (#3810's review).
const wide = matchMedia('(min-width: 750px)'), sidePeekOpen = () => Boolean(cardWindow.querySelector(':scope > .card-back:not(.cell-host)')) && wide.matches;
// A window widened or narrowed with the card open frees or holds the head again, and the peek stands under it.
wide.addEventListener('change', () => { if (!held.opened || cardWindow.hidden) return; boardInert(true); cardWindow.style.setProperty('--card-top', `${Math.max(0, document.querySelector('.board-head')?.getBoundingClientRect().bottom ?? 0)}px`); });
export const boardInert = on => { const head = on && sidePeekOpen(); for (const child of boardPage.children) if (child !== cardWindow && !child.matches('.share-blanket.over-card')) child.inert = on && !(head && child.matches('.board-head')); };
document.addEventListener('click', event => { if (!held.opened || held.quick || held.cell || !sidePeekOpen() || !event.target.closest?.('.board-head')) return; const pressed = event.target.closest('button, a[href], [tabindex]'); closeCard(); pressed?.focus(); }, true);
export function drawCard() {
  // Not under a finger held on a part of it (touch-drag.js): drawn once the hold ends (board.js idle).
  if (held.fingerHeld) { held.drawWaits = []; holdUntilDrawn('card'); return; }
  if (!held.opened || !held.board) { cardWindow.hidden = true; cardWindow.replaceChildren(); boardInert(false); return; }
  const found = foundOf(held.opened);
  if (!found) { cardWindow.hidden = true; boardInert(false); return; }
  const { card, list } = found; if (held.cell) return drawCell(card, list); // a Table cell's popover (table-cells.js): alone, under its cell
  // Focus inside the card stays on the control drawn in its place, or else on the card itself.
  const hadFocus = cardWindow.contains(document.activeElement);
  // A checklist or an item saved meanwhile has its id in place of the one it had on the page.
  const focused = hadFocus ? (document.activeElement.dataset.focus?.replace(/pending-\d+/g, id => savedAs.get(id) ?? id) ?? null) : null;
  // A title being typed goes on in the title drawn in its place, when it is the same card's: it is the person's, and a title
  // drawn from the card would be saved over it at the next key that leaves the box (#2546).
  const titleBox = hadFocus && held.drawnCard === card.id && document.activeElement.id === 'card-title' && document.activeElement.dataset.drawn !== undefined ? document.activeElement : null;
  held.titleTyping = titleBox && titleBox.value !== titleBox.dataset.drawn ? titleBox.value : null;
  // The photo search keeps its caret only when it had the focus: a redraw must not take it from the chosen control.
  const kept = cardWindow.querySelector('.popover input[type="search"]');
  const keptAt = kept === document.activeElement ? [kept.selectionStart, kept.selectionEnd] : null;
  // The description being written keeps its place and its caret (#1373).
  const writing = held.describing && document.activeElement === held.describing.area ? [held.describing.area.selectionStart, held.describing.area.selectionEnd, held.describing.area.scrollTop] : null;
  // Text being typed in the card (an item, a checklist's title) keeps its caret where it was.
  const typing = hadFocus && document.activeElement.matches('textarea[data-focus], input[type="text"][data-focus]') ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  // The card's columns keep their scroll while it is drawn again (#2355); a card opened anew starts at its top.
  const drawn = held.drawnCard === card.id ? cardWindow : null;
  const mainScroll = drawn?.querySelector('.card-main')?.scrollTop ?? 0;
  const sideScroll = drawn?.querySelector('.card-side')?.scrollTop ?? 0, bodyScroll = drawn?.querySelector('.card-body')?.scrollTop ?? 0;
  // On a phone the card's columns do not scroll, the card does: it keeps its place too, or it jumps to its top under a finger
  // on it each time it is drawn again (#2546).
  const windowScroll = drawn?.querySelector('.card-window')?.scrollTop ?? 0;
  // `typingIn`, what was being typed in the card's comments and activity (#1376), keeps its caret.
  const put = (box, typingIn = null, typedAt = null) => {
    // Every window says what the card's reads are, whichever drew it (the card's back, a mirror's or the quick editor, #2890).
    if (box.classList?.contains('card-window')) box.setAttribute('aria-busy', busyOf('card'));
    // The peek slides in when a card is opened anew, not at each redraw of the same card (#3703, work-card.css).
    if (!drawn) box.classList?.add('is-arriving');
    cardWindow.replaceChildren(box);
    cardWindow.classList.remove('is-cell'); cardWindow.classList.toggle('quick', Boolean(held.quick));
    cardWindow.hidden = false;
    // The side peek and Open full stand under the board's head row, which stays in view (#3703, work-card.css).
    cardWindow.style.setProperty('--card-top', `${Math.max(0, document.querySelector('.board-head')?.getBoundingClientRect().bottom ?? 0)}px`);
    boardInert(true);
    const main = box.querySelector('.card-main'), side = box.querySelector('.card-side');
    if (main) main.scrollTop = mainScroll;
    if (side) side.scrollTop = sideScroll;
    // The side peek scrolls its body, the card and its comments as one column (#3703).
    const body = box.querySelector('.card-body'); if (body) body.scrollTop = bodyScroll;
    // A popover stands under the button that opened it (#2351, #2355, #2356): the open card's by Trello's rule
    // (popover-place.js), the quick editor's by its own (fronts.css).
    const shown = box.querySelector('.popover');
    const trigger = shown && popoverTrigger(box);
    if (!placeCardPopover(box) && shown && trigger && !held.popoverFor && !matchMedia('(max-width: 749px)').matches) sideOf(shown, trigger, cardWindow);
    if (typingIn?.isConnected) { typingIn.focus(); if (typedAt) typingIn.setSelectionRange(...typedAt); }
    else {
      // With an attachment open in the viewer, a redraw keeps the focus in the viewer, not on the card behind it.
      if (hadFocus) (focused && box.querySelector(`[data-focus="${focused}"]`) || (held.viewing && cardWindow.querySelector('.viewer')) || box).focus();
      if (typing && document.activeElement.matches('textarea, input[type="text"]')) document.activeElement.setSelectionRange(...typing);
    }
    const searchInput = box.querySelector('.popover input[type="search"]');
    if (searchInput && keptAt) { searchInput.focus(); searchInput.setSelectionRange(...keptAt); }
    if (writing && held.describing?.area.isConnected) { held.describing.area.focus(); held.describing.area.setSelectionRange(writing[0], writing[1]); held.describing.area.scrollTop = writing[2]; }
    // Focusing a control scrolls the card to it or to its top: it is put back where it was after the focus.
    box.scrollTop = windowScroll;
  };
  // The quick editor (#1378) is drawn in the card's place, over its front.
  if (held.quick) return put(drawQuick(card, list));
  if (card.mirrorOf) return put(drawMirror(card, list, found.archived));
  // An archived card is changed by nothing but being sent back to its board or deleted (#1379).
  const live = canChange && !found.archived;

  // The cover band (#2355): 160 px with a cover, a 56 px band with none; the list chip at its start and the round tools
  // at its end, as Trello draws the open card.
  const cover = coverOf(card);
  const head = el('header', { class: `card-window-cover${cover ? (cover.image ? ' image is-image' : ' is-colour') : ' is-none'}`, 'data-cover-colour': cover?.colour ?? undefined },
    cover?.image ? el('img', { src: cover.image, alt: '', loading: 'lazy', decoding: 'async' }) : null,
    // A library photo is shown with whom it is by, as the library asks (#1775).
    cover?.photo ? photoCredit(cover.photo) : null,
    live
      ? el('button', { type: 'button', class: 'card-list', 'data-focus': 'list', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'move'),
        'aria-label': t('moveFromList', list.name), onclick: () => { held.popover = held.popover === 'move' ? null : 'move'; held.fromMenu = false; held.actionsOpen = false; drawCard(); } },
      el('span', { class: 'card-list-name', dir: 'auto', text: list.name }), icon('chevDown', 12))
      : el('span', { class: 'card-list' }, el('span', { class: 'card-list-name', dir: 'auto', text: list.name })),
    el('div', { class: 'card-tools' },
      live ? el('button', { type: 'button', class: 'card-tool', 'data-focus': 'cover-action', 'aria-label': t('cover'), title: t('cover'), 'aria-haspopup': 'dialog',
        'aria-expanded': String(held.popover === 'cover'), onclick: () => openPopover('cover') }, icon('image')) : null,
      // Watching the card is the person's own (#1376): an eye marks it in the band, and the card says so below.
      !visiting && !found.archived && card.watching ? el('button', { type: 'button', class: 'card-tool is-on', 'data-focus': 'watch-tool', 'aria-pressed': 'true',
        'aria-label': t('watchingCard'), title: t('watchingCard'), onclick: () => watchCard(card) }, icon('eye')) : null,
      sizeButton(drawCard, () => cardWindow.querySelector('[data-focus="card-size"]')?.focus()),
      el('button', { type: 'button', class: 'card-tool', 'data-focus': 'actions', 'aria-label': t('actions'), title: t('actions'), 'aria-haspopup': 'menu',
        'aria-expanded': String(held.actionsOpen), onclick: () => { held.actionsOpen = !held.actionsOpen; held.popover = null; drawCard(); cardWindow.querySelector('.card-menu-panel button')?.focus(); } }, icon('more')),
      el('button', { type: 'button', class: 'card-tool card-close', 'data-focus': 'close', 'aria-label': t('closeCard'), title: t('closeCard'), onclick: () => closeCard() }, icon('close'))));
  const title = live ? drawTitle(card) : el('h2', { id: 'card-title', class: 'card-title', dir: 'auto', text: card.name });

  const members = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-members' }, el('h3', { id: 'card-members', class: 'card-data-title', text: t('members') }),
    el('ul', { class: 'faces' }, card.members.map(id => { const person = personOf(id);
      return el('li', {}, live
        ? withPhoto(el('button', { type: 'button', class: `face${agentClass(person)}`, title: person.name, 'aria-label': t('removeCardMember', person.name), onclick: () => toggleMember(card, id) }, initials(person.name)), person)
        : withPhoto(el('span', { class: `face${agentClass(person)}`, title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name)), person)); }),
      live && el('li', {}, el('button', { type: 'button', class: 'face add', 'data-focus': 'members', 'aria-label': t('addMembers'), text: '+', onclick: () => openPopover('members') }))));
  const labels = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-labels' }, el('h3', { id: 'card-labels', class: 'card-data-title', text: t('labels') }),
    el('ul', { class: 'chips' }, held.board.labels.filter(label => card.labels.includes(label.id)).map(label => el('li', {}, chip(label))),
      live && el('li', {}, el('button', { type: 'button', class: 'chip add', 'data-focus': 'labels-action', 'aria-label': t('addLabels'), text: '+', onclick: () => openPopover('labels') }))),
    !canChange && colourBlindSwitch());
  const dates = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-dates' }, el('h3', { id: 'card-dates', class: 'card-data-title', text: t('dates') }), drawDates(card, live));

  // Votes (#1379): who voted, when the board has Voting on or the card has votes.
  const voted = card.voters.includes(myself);
  // Offered nowhere while the board has Voting off (#1386): drawn hidden, so it comes back when Voting does.
  const voting = !held.board.features?.voting;
  // Voting's settings (#2449): with votes hidden, a person sees a card's votes once they voted on it; with votes from the
  // Company, anyone of it who reads the board and changes boards votes, as the store lets them.
  const hiddenVotes = votesHiddenFrom(card);
  const votesFromCompany = held.board.settings?.votingFrom === 'company' && !['viewer', 'guest', 'visitor'].includes(document.body.dataset.role);
  const mayVote = live || (votesFromCompany && !found.archived && !held.board.closed);
  const votes = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-votes', 'data-feature': 'voting', hidden: voting }, el('h3', { id: 'card-votes', class: 'card-data-title', text: t('votes') }),
    el('p', { class: 'vote-count', text: hiddenVotes ? t('votesHiddenUntil') : votesSaid(card.voters.length) }),
    hiddenVotes ? null : el('ul', { class: 'faces' }, card.voters.map(id => { const person = personOf(id); return el('li', {}, el('span', { class: 'face', title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name))); })),
    mayVote ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'vote', 'data-feature': 'voting', hidden: voting, 'aria-pressed': String(voted), text: voted ? t('unvote') : t('vote'), onclick: () => vote(card) }) : null);
  // The card's place, while the board has the Map on (#1389).
  const locationButton = live ? locationAction() : null;
  locationButton?.classList.add('card-back-button');
  const locationItem = live && el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-location-action', 'data-feature': 'map', hidden: !held.board.features?.map },
    el('h3', { id: 'card-location-action', class: 'card-data-title', text: t('location') }), locationButton);
  const data = el('div', { class: 'card-data' },
    el('div', { class: 'card-data-row' }, card.members.length || live ? members : null, card.labels.length || live ? labels : null, locationItem, votes), dates);
  const watchingMark = card.watching ? el('p', { class: 'watching-note' }, el('span', { class: 'mark watching-mark', 'aria-hidden': 'true', text: '◉' }), t('watchingCard')) : null;

  // The action row (#2355): Add, Checklist, Members, Attachment, as Trello draws it.
  const rowButton = (focus, name, text, ic, onclick) => el('button', { type: 'button', class: 'card-back-button', 'data-focus': focus, 'aria-haspopup': 'dialog',
    'aria-expanded': String(held.popover === name), onclick: onclick ?? (() => openPopover(name)) }, icon(ic), el('span', { text }));
  // Watching is the person's own, so a Viewer or an Observer, who changes nothing else, is still offered it (#1376, #2355).
  const watchButton = !visiting && !found.archived && el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'watch',
    'aria-pressed': String(Boolean(card.watching)), onclick: () => watchCard(card) }, icon('eye'), el('span', { text: card.watching ? `◉ ${t('watchingButton')}` : t('watch') }));
  const actrow = live ? el('div', { class: 'card-actrow' },
    rowButton('add-action', 'add', t('cardAdd'), 'plus'),
    rowButton('checklist-action', 'checklist', t('checklist'), 'checkSq'),
    rowButton('members-action', 'members', t('members'), 'userPlus'),
    rowButton('attach-action', 'attach', t('attachmentAction'), 'clip')) : watchButton && el('div', { class: 'card-actrow' }, watchButton);

  // Add's menu (#2355): the card's other parts, each opening the popover it already opens.
  // A row that opens a popover says so; Join and Watch change the card at once and open nothing (#3771).
  const addRow = (focus, text, ic, onclick, extra = {}) => el('button', { type: 'button', class: 'card-add-row', 'data-focus': focus,
    ...extra.name && { 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === extra.name) }, onclick, ...extra.attributes }, icon(ic), el('span', { text }));
  const closeAdd = () => { held.popover = null; drawCard(); cardWindow.querySelector('[data-focus="add-action"]')?.focus(); };
  // What Add offers (#2356), as Trello lists it: each part of the card, then the card's own Join and Watch. The first
  // three are the action row's buttons again, and each opens the popover it opens there, under Add.
  const addMenu = held.popover === 'add' && el('div', { class: 'popover card-add-menu', role: 'dialog', 'aria-label': t('addToCard'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeAdd(); } } },
  popoverHead(t('addToCard'), closeAdd),
  el('div', { class: 'popover-body card-add-list' },
    addRow('labels-action', t('labels'), 'tag', () => openPopover('labels', null, 'labels'), { name: 'labels' }),
    addRow('dates-action', t('dates'), 'clock', () => openPopover('dates', null, 'dates'), { name: 'dates' }),
    addRow('checklist-add', t('checklist'), 'checkSq', () => openPopover('checklist', null, 'checklist'), { name: 'checklist' }),
    addRow('members-add', t('members'), 'userPlus', () => openPopover('members', null, 'members'), { name: 'members' }),
    addRow('attach-add', t('attachmentAction'), 'clip', () => openPopover('attach', null, 'attach'), { name: 'attach' }),
    addRow('cover-add', t('cover'), 'image', () => openPopover('cover', null, 'cover'), { name: 'cover' }),
    fieldsShown().length ? addRow('fields-add', t('customFields'), 'textField', () => openPopover('fields', null, 'fields'), { name: 'fields' }) : null,
    addRow('stickers-action', t('stickers'), 'plug', () => { readMyStickers(); openPopover('stickers', null, 'stickers'); }, { name: 'stickers' }),
    addRow('join', card.members.includes(myself) ? t('leave') : t('join'), 'userPlus', () => toggleMember(card, myself)),
    !visiting && !found.archived && addRow('watch', card.watching ? `◉ ${t('watchingButton')}` : t('watch'), 'eye', () => watchCard(card), { attributes: { 'aria-pressed': String(Boolean(card.watching)) } })));

  const { cardMenu, archivedNote, badge } = drawCardMenu(card, found, live, cardWindow);

  // The compact band that follows the title as the main column scrolls (#2355).
  const sticky = el('div', { class: 'card-sticky', 'aria-hidden': 'true' }, doneButton(card, live, true),
    el('span', { class: 'card-sticky-title', dir: 'auto', text: card.name }),
    live ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'add-s', tabindex: '-1', 'aria-label': t('addToCard'), onclick: () => openPopover('add') }, icon('plus'), el('span', { text: t('cardAdd') })) : null);

  // The card's comments and activity keep what is typed in them while the card is drawn again (drawHistory).
  const typingIn = historyBox.contains(document.activeElement) ? document.activeElement : null;
  const typedAt = typingIn && typeof typingIn.selectionStart === 'number' ? [typingIn.selectionStart, typingIn.selectionEnd, typingIn.selectionDirection] : null;
  const pane = Boolean(held.pane) && !visiting;
  const mainBox = el('div', { class: 'card-main' },
    el('div', { class: 'card-sticky-wrap' }, sticky), archivedNote, badge,
    el('section', { class: 'card-header' }, doneButton(card, live), title), watchingMark, actrow, data,
    drawDescription(card, live), drawCardFields(card, live), drawCardLocation(card, live), drawAttachments(card), drawChecklists(card),
    drawCardButtons(card, live), drawCardActs(card, live));
  const side = pane ? el('aside', { class: 'card-side', 'aria-label': t('commentsActivity') }, historyBox) : null;
  const box = el('section', { class: `card-window card-back${cardSize()}${pane ? '' : ' no-pane'}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'card-title', tabindex: '-1', 'data-open-card': card.id,
    onkeydown: event => cardKeys(event, card, list, found.archived) },
  head, el('div', { class: 'card-body' }, mainBox, side));
  if (held.popover === 'add') box.append(addMenu);
  else if (held.popover) box.append(drawPopover(card, list));
  if (held.actionsOpen && !held.popover) box.append(cardMenu);
  if (held.viewing) box.append(drawViewer(card));
  if (held.droppingOver && live) box.append(el('div', { class: 'drop-here', text: t('dropFiles') }));
  // The card's floating bar (#2355): Power-Ups, Automations and a Comments toggle that puts the pane away.
  if (!visiting) box.append(el('nav', { class: 'card-nav', 'aria-label': t('actions') },
    // Each opens its popover above the bar (card-bar.js, #2551): the card's Power-Ups, Stickers a step of it, and its Automation.
    live ? el('button', { type: 'button', 'data-focus': 'nav-pu', 'aria-haspopup': 'dialog', 'aria-expanded': String(['cardPowerUps', 'stickers'].includes(held.popover)),
      onclick: () => openPopover('cardPowerUps') }, icon('plug'), el('span', { class: 'card-nav-label', text: t('powerUps') })) : null,
    live ? el('button', { type: 'button', 'data-focus': 'nav-auto', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'cardAutomation'),
      onclick: () => openPopover('cardAutomation') }, icon('bolt'), el('span', { class: 'card-nav-label', text: t('automations') })) : null,
    live ? el('span', { class: 'vsep', 'aria-hidden': 'true' }) : null,
    el('button', { type: 'button', 'data-focus': 'nav-comments', 'aria-pressed': String(pane), onclick: () => { held.pane = !held.pane; drawCard(); cardWindow.querySelector('[data-focus="nav-comments"]')?.focus(); } },
      icon('comment'), el('span', { class: 'card-nav-label', text: t('comments') }))));
  if (live) takeFiles(box, card);
  // The viewer is modal: the card behind it is out of reach of the keyboard and of screen readers while it is open.
  if (held.viewing) for (const part of box.children) if (!part.classList.contains('viewer')) part.inert = true;
  held.drawnCard = card.id;
  put(box, typingIn, typedAt);
  watchSticky(box);
}

/** A card put among a list's cards where its saved position places it. */
export function placeByPosition(list, card) {
  const index = list.cards.findIndex(one => one.position != null && one.position > card.position);
  list.cards.splice(index === -1 ? list.cards.length : index, 0, card);
}
/** The open card archived (#1379): off its list, among the board's archived cards, and still open, saying so. */
export function archiveCard(given) {
  const { card, list } = cardOf(given.id) ?? {};
  if (!card) return;
  list.cards.splice(list.cards.indexOf(card), 1);
  card.archivedAt = new Date().toISOString();
  held.board.archivedCards.unshift(card);
  Object.assign(held, { popover: null, actionsOpen: false });
  draw();
  saveCard(card, '', 'PATCH', { archived: true });
  cardWindow.querySelector('[data-focus="restore"]')?.focus();
}
/** An archived card sent back to its list, where its position places it. */
export function restoreCard(given) {
  const card = held.board.archivedCards.find(one => one.id === given.id), list = card && listOf(card.list);
  if (!list) return;
  held.board.archivedCards.splice(held.board.archivedCards.indexOf(card), 1);
  card.archivedAt = null;
  placeByPosition(list, card);
  Object.assign(held, { popover: null, actionsOpen: false });
  draw();
  saveCard(card, '', 'PATCH', { archived: false });
  if (held.opened === card.id) cardWindow.querySelector('[data-focus="archive"]')?.focus();
}
/** The card made a template, or no longer one. */
export function setTemplate(card) {
  card = current(card);
  card.template = !card.template;
  draw();
  saveCard(card, '', 'PATCH', { template: card.template });
}
/** Whether a card's votes are hidden from the person (#2449): the board hides them until they vote, and they have not. */
export const votesHiddenFrom = card => Boolean(held.board?.settings?.votesHidden) && !card.voters.includes(myself);
/** The person's vote on the card, given or taken back. */
export function vote(card) {
  card = current(card);
  const on = !card.voters.includes(myself);
  card.voters = on ? [...card.voters, myself] : card.voters.filter(one => one !== myself);
  held.actionsOpen = false;
  draw();
  saveCard(card, '/vote', on ? 'PUT' : 'DELETE');
}

/**
 * Where a card goes (#1379), or the cards selected together (#1378, `moving`): a board the person may change (this one
 * first), one of its open lists and a position in it. Another board's lists are read when it is chosen; until then there is nowhere to go.
 */
export function drawPlace(card, list, mode, moving = [card.id]) {
  const boardSelect = el('select', { 'data-focus': `${mode}-board`, 'aria-label': t('boardLabel') }, el('option', { value: held.board.id, text: t('currentBoard', held.board.name) }));
  const listSelect = el('select', { 'data-focus': `${mode}-list`, 'aria-label': t('list') });
  const placeSelect = el('select', { 'data-focus': `${mode}-position`, 'aria-label': t('position') });
  let target = { id: held.board.id, name: held.board.name, lists: held.board.lists };
  // The card and its list are looked up when used: a board read again while the form is open has new ones.
  const now = () => cardOf(card.id) ?? { card, list };
  // This board's lists are read from the board as it is now: a reconnect reads it again while the form stays open.
  const into = () => (target?.id === held.board.id ? held.board.lists : target?.lists)?.find(one => one.id === listSelect.value);
  // The cards moving are not among those it goes between: the card, or the cards selected together (#1378).
  const others = chosen => mode === 'move' ? chosen.cards.filter(one => !moving.includes(one.id)) : chosen.cards;
  const fillPlaces = () => {
    const chosen = into();
    if (!chosen) { placeSelect.replaceChildren(); return; }
    const here = now(), count = others(chosen).length + 1;
    // Where it stands now, counting only the cards it is put among (several moved together stand where the first is).
    const before = here.list.cards.slice(0, here.list.cards.indexOf(here.card)).filter(one => mode !== 'move' || !moving.includes(one.id)).length;
    const at = target.id === held.board.id && chosen.id === here.list.id ? before + (mode === 'move' ? 0 : 1) : count - 1;
    placeSelect.replaceChildren(...Array.from({ length: count }, (_, index) => el('option', { value: String(index), selected: index === at,
      text: mode === 'move' && target.id === held.board.id && chosen.id === here.list.id && index === at ? t('currentPosition', String(index + 1)) : String(index + 1) })));
  };
  const fillLists = () => {
    const here = mode === 'fromTemplate' && held.placeIn && target.lists.some(one => one.id === held.placeIn) ? held.placeIn : now().list.id; // a list's foot's (#3702)
    const first = target.id === held.board.id && target.lists.some(one => one.id === here) ? here : target.lists[0]?.id;
    listSelect.replaceChildren(...target.lists.map(one => el('option', { value: one.id, dir: 'auto', selected: one.id === first, text: one.name })));
    fillPlaces();
  };
  fillLists();
  api('GET', 'boards').then(boards => {
    for (const one of boards) if (one.id !== held.board.id && (one.role === 'admin' || one.role === 'member')) boardSelect.append(el('option', { value: one.id, dir: 'auto', text: one.name }));
  }, () => {});
  boardSelect.addEventListener('change', async () => {
    const chosen = boardSelect.value;
    target = null;
    listSelect.replaceChildren();
    placeSelect.replaceChildren();
    if (chosen === held.board.id) target = { id: held.board.id, name: held.board.name, lists: held.board.lists };
    else {
      try { const read = await api('GET', `boards/${chosen}`); if (boardSelect.value === chosen) target = { id: chosen, name: read.name, lists: read.lists }; }
      catch { if (boardSelect.value === chosen) say(t('loadFailed')); return; }
    }
    if (target?.id === boardSelect.value) fillLists();
  });
  listSelect.addEventListener('change', fillPlaces);
  return {
    fields: [el('label', { class: 'field' }, t('boardLabel'), boardSelect), el('div', { class: 'place-row' }, el('label', { class: 'field' }, t('list'), listSelect), el('label', { class: 'field' }, t('position'), placeSelect))],
    /** The place chosen, or null while another board's lists are still being read. */
    chosen: () => {
      const chosen = into();
      if (!target || target.id !== boardSelect.value || !chosen) return null;
      const index = Number(placeSelect.value), rest = others(chosen);
      // The saved positions of what it goes between, read when the write's turn comes. On this board the cards are the
      // page's, one of them perhaps still being added or put back after a refused move, so the nearest saved on each side
      // are taken then (#2279); another board's were read from the API and cannot be pending.
      const neighbours = target.id === held.board.id ? neighboursAmong([...rest.slice(0, index), { position: undefined }, ...rest.slice(index)], index, chosen.cards)
        : () => ({ before: rest[index - 1]?.position, after: rest[index]?.position });
      return { board: target.id, boardName: target.name, list: chosen, index, neighbours, position: () => { const { before, after } = neighbours(); return between(before, after); } };
    },
  };
}
/** Opens a popover, or puts it away when it is open; `from` is its own name when Add's menu opened it, so it stands under Add; `viaMenu` when the actions menu opened it, so its head has a back arrow to the menu. */
export function openPopover(name, about = null, from = null, viaMenu = false) {
  held.popover = held.popover === name && held.popoverFor === about ? null : name; held.popoverFor = held.popover ? about : null; held.popoverFrom = held.popover ? from : null;
  held.fromMenu = Boolean(held.popover) && viaMenu;
  held.editing = null; held.search = ''; held.linkDraft = { url: '', text: '' }; held.actionsOpen = false;
  // The Cover popover's photos are read as it opens, as the board menu's Background panel's are (#1775).
  if (held.popover === 'cover') openCoverPhotos();
  // Attachment › Recent and the card's Automation are read anew each time they open (card-bar.js, #2551).
  if (held.popover === 'attach') held.recentAttach = null;
  if (held.popover === 'cardAutomation') held.cardRules = null;
  drawCard(); cardWindow.querySelector('.popover input, .popover select, .popover button')?.focus();
}

/** A label as a chip: its colour, its name, and in colour-blind mode its hue's pattern. */
// ---------- a card's description (#1373, spec #1365 story 42) ----------
// The description is the Markdown a person writes, kept as written and drawn from it (markdown.js) as elements, never
// as HTML. Pressing it, or "Add a more detailed description", opens its editor: a toolbar, `/` for its commands
// (headings, lists, a quote, a code block, a divider, a link, a mention, an emoji, an image), `@` for the board's
// people, `:` and two letters for emoji, and images pasted, dropped or chosen, each saved as the card's file and
// written into the text where it was put. Save (or Ctrl+Enter) saves it as one change; Cancel (or Escape) leaves it
// as it was. What is being written is kept while the page is open, through the card closing and others' changes, until
// it is saved or cancelled.

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  // Back and forward walk the cards opened from the board and the board between them; the arrows walk in place.
  addEventListener('popstate', () => {
    const at = /\/c\/([0-9a-f-]{36})$/i.exec(location.pathname);
    if (at) openCard(at[1].toLowerCase(), { push: false }); else closeCard(false);
    dispatchEvent(new Event('planboard:address'));
  });
  canvas.addEventListener('pointerover', event => { hovered = event.target.closest?.('[data-card]')?.dataset.card ?? null; });
  canvas.addEventListener('pointerleave', () => { hovered = null; });
  boardPage.append(cardWindow);
}
