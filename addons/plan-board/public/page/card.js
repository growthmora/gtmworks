import { api, boardPage, canChange, canvas, colours, colourWords, el, photoCredit, say, t, visitor } from './shared.js';
import { drawCardActs } from './acts.js';
import { drawCardButtons } from './buttons.js';
import { boardId, listOf, write } from './board.js';
import { coverOf, draw, drawFront, drawShownView, frontFocus, progressOf, votesSaid } from './lists.js';
import { drawDescription } from './description.js';
import { drawPopover } from './card-popovers.js';
import { drawAttachments, drawViewer, openCoverPhotos, readMyStickers, upload } from './attachments.js';
import { drawChecklists, forgetChecklists, savedAs } from './checklists.js';
import { cardKeys } from './card-keys.js';
import { historyBox, startHistory, watchCard } from './comments.js';
import { startDrag } from './drag.js';
import { visiting } from './who.js';
import { roleOf } from '../card-role.mjs';
import { drawQuick } from './quick-editor.js';
import { drawCardFields } from './custom-fields.js';
import { drawCardLocation, locationAction } from './map.js';
import { held } from './state.js';
import { day, when } from './activity-words.js';
import { chip } from './front-parts.js';
import { filterOn } from '../card-filter.mjs';
import { icon } from '../card-icons.mjs';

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
export { day, when };
const pad = number => String(number).padStart(2, '0');
export const localDate = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
export const localTime = at => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
export const personOf = id => held.board.people.find(person => person.id === id) ?? { id, name: '?' };
export const initials = name => [...name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? '')].join('').toUpperCase() || '?';

/** The open card: its id, the popover open in it, and what the popovers hold while they are open. */
Object.assign(held, { opened: null, popover: null, editing: null, search: '', windowKept: null });
// The open card's own parts (#2355): its comments and activity pane, its actions menu and its compact band once the title
// scrolls away. The pane is the person's own and stays as they leave it; the other two close with the card.
Object.assign(held, { pane: true, actionsOpen: false, drawnCard: null });
let colourBlind = boardPage.classList.contains('colour-blind');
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
  const another = held.opened !== id || held.quick;
  // A card opened whole is never in the quick editor, nor holds another card's draft there (#1378).
  held.opened = id; held.popover = null; held.actionsOpen = false; held.editing = null; held.search = ''; held.viewing = null; held.quick = false; held.quickDraft = null;
  if (another) startHistory(id);
  forgetChecklists();
  if (push) address(`c/${id}`, replace);
  drawCard();
  cardWindow.querySelector('.card-window').focus();
}
export function closeCard(push = true) {
  if (!held.opened) return;
  const was = held.opened;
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
    || (canvas.dataset.view && canvas.dataset.view !== 'board' ? document.querySelector('#view-switch [aria-pressed="true"]') : null);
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
export function saveCard(card, path, method, body, { draw: now = true, front = false, saved, refused, path: at, headers } = {}) {
  if (now) { if (front) draw(); else drawCard(); }
  changing.set(card, (changing.get(card) ?? 0) + 1);
  const where = () => { if (at) return at(); const asked = typeof path === 'function' ? path() : path; return asked === '' || asked.startsWith('/') ? `cards/${card.id}${asked}` : asked; };
  return write(method, where, body, { headers }).then(made => {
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
  const on = card.members.includes(person);
  card.members = on ? card.members.filter(one => one !== person) : [...card.members, person];
  return saveCard(card, on ? `/members/${person}` : '/members', on ? 'DELETE' : 'POST', on ? undefined : { person });
}
export function toggleLabel(card, label) {
  const on = card.labels.includes(label.id);
  card.labels = on ? card.labels.filter(one => one !== label.id) : held.board.labels.filter(one => one.id === label.id || card.labels.includes(one.id)).map(one => one.id);
  // The label's id is read when the write's turn comes: one made a moment ago has its saved id by then.
  return saveCard(card, () => on ? `/labels/${label.id}` : '/labels', on ? 'DELETE' : 'POST', on ? undefined : () => ({ label: label.id }));
}
/** Space joins the card or leaves it: the open card, else the card front with focus or under the pointer. */
export let hovered = null;

export const cardWindow = el('div', { class: 'card-backdrop', hidden: true, onpointerdown: event => { if (event.target === cardWindow) closeCard(); } });

/** While a card is open the board behind it is inert: no pointer, focus or reader reaches it. */
const boardInert = on => { for (const child of boardPage.children) if (child !== cardWindow) child.inert = on; };
export function drawCard() {
  if (!held.opened || !held.board) { cardWindow.hidden = true; cardWindow.replaceChildren(); boardInert(false); return; }
  const found = foundOf(held.opened);
  if (!found) { cardWindow.hidden = true; boardInert(false); return; }
  const { card, list } = found;
  // Focus inside the card stays on the control drawn in its place, or else on the card itself.
  const hadFocus = cardWindow.contains(document.activeElement);
  // A checklist or an item saved meanwhile has its id in place of the one it had on the page.
  const focused = hadFocus ? (document.activeElement.dataset.focus?.replace(/pending-\d+/g, id => savedAs.get(id) ?? id) ?? null) : null;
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
  const sideScroll = drawn?.querySelector('.card-side')?.scrollTop ?? 0;
  // `typingIn`, what was being typed in the card's comments and activity (#1376), keeps its caret.
  const put = (box, typingIn = null, typedAt = null) => {
    cardWindow.replaceChildren(box);
    cardWindow.classList.toggle('quick', Boolean(held.quick));
    cardWindow.hidden = false;
    boardInert(true);
    const main = box.querySelector('.card-main'), side = box.querySelector('.card-side');
    if (main) main.scrollTop = mainScroll;
    if (side) side.scrollTop = sideScroll;
    // A popover about one checklist or item opens below what opened it.
    const anchor = held.popoverFor && box.querySelector(`[data-anchor="${held.popover}:${held.popoverFor}"]`);
    const shown = box.querySelector('.popover');
    if (anchor && shown) shown.style.insetBlockStart = `${anchor.offsetTop + anchor.offsetHeight + 4}px`;
    // A popover stands below the button that opened it, on the side that lets that button close it again (#2351, #2355).
    const trigger = shown && !held.popoverFor && (box.querySelector(`[data-focus="${held.popover}-action"]`) ?? box.querySelector(`[data-focus="${held.popover}"]`));
    if (shown && trigger && !matchMedia('(max-width: 749px)').matches) {
      const card = cardWindow.getBoundingClientRect(), at = trigger.getBoundingClientRect();
      const atLeft = at.left + at.width / 2 < card.left + card.width / 2;
      shown.dataset.side = atLeft === (document.documentElement.dir === 'rtl') ? 'start' : 'end';
      const below = at.bottom - card.top + 4;
      shown.style.insetBlockStart = `${below + shown.offsetHeight <= card.height - 8 ? Math.max(56, below) : Math.max(8, at.top - card.top - shown.offsetHeight - 4)}px`;
    }
    if (typingIn?.isConnected) { typingIn.focus(); if (typedAt) typingIn.setSelectionRange(...typedAt); }
    else {
      if (hadFocus) (focused && box.querySelector(`[data-focus="${focused}"]`) || box).focus();
      if (typing && document.activeElement.matches('textarea, input[type="text"]')) document.activeElement.setSelectionRange(...typing);
    }
    const searchInput = box.querySelector('.popover input[type="search"]');
    if (searchInput && keptAt) { searchInput.focus(); searchInput.setSelectionRange(...keptAt); }
    if (writing && held.describing?.area.isConnected) { held.describing.area.focus(); held.describing.area.setSelectionRange(writing[0], writing[1]); held.describing.area.scrollTop = writing[2]; }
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
    cover?.image ? el('img', { src: cover.image, alt: '' }) : null,
    // A library photo is shown with whom it is by, as the library asks (#1775).
    cover?.photo ? photoCredit(cover.photo) : null,
    live
      ? el('button', { type: 'button', class: 'card-list', 'data-focus': 'list', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'move'),
        'aria-label': t('moveFromList', list.name), onclick: () => { held.popover = held.popover === 'move' ? null : 'move'; held.actionsOpen = false; drawCard(); } },
      el('span', { class: 'card-list-name', dir: 'auto', text: list.name }), icon('chevDown', 12))
      : el('span', { class: 'card-list' }, el('span', { class: 'card-list-name', dir: 'auto', text: list.name })),
    el('div', { class: 'card-tools' },
      live ? el('button', { type: 'button', class: 'card-tool', 'data-focus': 'cover-action', 'aria-label': t('cover'), title: t('cover'), 'aria-haspopup': 'dialog',
        'aria-expanded': String(held.popover === 'cover'), onclick: () => openPopover('cover') }, icon('image')) : null,
      // Watching the card is the person's own (#1376): an eye marks it in the band, and the card says so below.
      !visiting && !found.archived && card.watching ? el('button', { type: 'button', class: 'card-tool is-on', 'data-focus': 'watch-tool', 'aria-pressed': 'true',
        'aria-label': t('watchingCard'), title: t('watchingCard'), onclick: () => watchCard(card) }, icon('eye')) : null,
      el('button', { type: 'button', class: 'card-tool', 'data-focus': 'actions', 'aria-label': t('actions'), title: t('actions'), 'aria-haspopup': 'menu',
        'aria-expanded': String(held.actionsOpen), onclick: () => { held.actionsOpen = !held.actionsOpen; held.popover = null; drawCard(); cardWindow.querySelector('.card-menu-panel button')?.focus(); } }, icon('more')),
      el('button', { type: 'button', class: 'card-tool card-close', 'data-focus': 'close', 'aria-label': t('closeCard'), title: t('closeCard'), onclick: () => closeCard() }, icon('close'))));
  const title = live ? drawTitle(card) : el('h2', { id: 'card-title', class: 'card-title', dir: 'auto', text: card.name });

  const members = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-members' }, el('h3', { id: 'card-members', class: 'card-data-title', text: t('members') }),
    el('ul', { class: 'faces' }, card.members.map(id => { const person = personOf(id);
      return el('li', {}, live
        ? el('button', { type: 'button', class: 'face', title: person.name, 'aria-label': t('removeCardMember', person.name), onclick: () => toggleMember(card, id) }, initials(person.name))
        : el('span', { class: 'face', title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name))); }),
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
  const votes = el('section', { class: 'card-field card-data-item', 'aria-labelledby': 'card-votes', 'data-feature': 'voting', hidden: voting }, el('h3', { id: 'card-votes', class: 'card-data-title', text: t('votes') }),
    el('p', { class: 'vote-count', text: votesSaid(card.voters.length) }),
    el('ul', { class: 'faces' }, card.voters.map(id => { const person = personOf(id); return el('li', {}, el('span', { class: 'face', title: person.name, 'aria-label': person.name, role: 'img' }, initials(person.name))); })),
    live ? el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'vote', 'data-feature': 'voting', hidden: voting, 'aria-pressed': String(voted), text: voted ? t('unvote') : t('vote'), onclick: () => vote(card) }) : null);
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
  const actrow = live ? el('div', { class: 'card-actrow' },
    rowButton('add-action', 'add', t('cardAdd'), 'plus'),
    rowButton('checklist-action', 'checklist', t('checklist'), 'checkSq'),
    rowButton('members-action', 'members', t('members'), 'userPlus'),
    rowButton('attach-action', 'attach', t('attachmentAction'), 'clip')) : null;

  // Add's menu (#2355): the card's other parts, each opening the popover it already opens.
  const addRow = (focus, text, ic, onclick, extra = {}) => el('button', { type: 'button', class: 'card-add-row', 'data-focus': focus, 'aria-haspopup': 'dialog',
    'aria-expanded': String(held.popover === extra.name), onclick, ...extra.attributes }, icon(ic), el('span', { text }));
  const addMenu = held.popover === 'add' && el('div', { class: 'popover card-add-menu', role: 'dialog', 'aria-label': t('addToCard'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); held.popover = null; drawCard(); cardWindow.querySelector('[data-focus="add-action"]')?.focus(); } } },
  el('div', { class: 'popover-head' }, el('h3', { text: t('addToCard') }), el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×',
    onclick: () => { held.popover = null; drawCard(); cardWindow.querySelector('[data-focus="add-action"]')?.focus(); } })),
  el('div', { class: 'card-add-list' },
    addRow('labels-action', t('labels'), 'textField', () => openPopover('labels'), { name: 'labels' }),
    addRow('dates-action', t('dates'), 'clock', () => openPopover('dates'), { name: 'dates' }),
    addRow('cover-action', t('cover'), 'image', () => openPopover('cover'), { name: 'cover' }),
    addRow('stickers-action', t('stickers'), 'checkSq', () => { readMyStickers(); openPopover('stickers'); }, { name: 'stickers' }),
    addRow('join', card.members.includes(myself) ? t('leave') : t('join'), 'userPlus', () => toggleMember(card, myself)),
    !visiting && !found.archived && addRow('watch', card.watching ? `◉ ${t('watchingButton')}` : t('watch'), 'eye', () => watchCard(card), { attributes: { 'aria-pressed': String(Boolean(card.watching)), 'aria-haspopup': undefined } })));

  // The card's actions menu (#1379, story 53): move, copy, mirror, make template, merge, share and archive; an archived
  // card says so and is sent back to the board or deleted. Opened by the band's ⋯ (#2355).
  const action = (focus, name, text) => el('button', { type: 'button', 'data-focus': focus, 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === name), text, onclick: () => openPopover(name) });
  const cardMenu = el('div', { class: 'card-menu card-menu-panel', role: 'group', 'aria-label': t('actions') },
    live && action('move-action', 'move', t('moveAction')),
    live && card.template && action('fromTemplate-action', 'fromTemplate', t('createFromTemplate')),
    live && action('copy-action', 'copy', t('copyAction')),
    live && action('mirror-action', 'mirror', t('mirrorAction')),
    live && el('button', { type: 'button', 'data-focus': 'template', 'aria-pressed': String(card.template), text: t('makeTemplate'), onclick: () => setTemplate(card) }),
    live && action('merge-action', 'merge', t('mergeAction')),
    !visitor && action('share-action', 'share', t('shareAction')),
    live && el('button', { type: 'button', 'data-focus': 'archive', text: t('archiveCard'), onclick: () => archiveCard(card) }));
  const archivedNote = found.archived && el('div', { class: 'archived-note card-banner', role: 'note' }, el('p', { text: t('cardArchived') }),
    canChange && el('div', { class: 'row' },
      el('button', { type: 'button', 'data-focus': 'restore', text: t('sendToBoard'), onclick: () => restoreCard(card) }),
      el('button', { type: 'button', class: 'danger', 'data-focus': 'delete-action', 'aria-haspopup': 'dialog', text: t('delete'), onclick: () => openPopover('delete') })));
  const badge = card.template && el('p', { class: 'template-note card-banner is-template' }, el('span', { class: 'badge template', text: t('templateBadge') }), ' ', t('templateSaid'));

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
  const box = el('section', { class: `card-window card-back${pane ? '' : ' no-pane'}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'card-title', tabindex: '-1', 'data-open-card': card.id,
    onkeydown: event => cardKeys(event, card, list, found.archived) },
  head, el('div', { class: 'card-body' }, mainBox, side));
  if (held.popover === 'add') box.append(addMenu);
  else if (held.popover) box.append(drawPopover(card, list));
  if (held.actionsOpen && !held.popover) box.append(cardMenu);
  if (held.viewing) box.append(drawViewer(card));
  if (held.droppingOver && live) box.append(el('div', { class: 'drop-here', text: t('dropFiles') }));
  // The card's floating bar (#2355): Power-Ups, Automations and a Comments toggle that puts the pane away.
  if (!visiting) box.append(el('nav', { class: 'card-nav', 'aria-label': t('actions') },
    live ? el('button', { type: 'button', 'data-focus': 'nav-pu', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'stickers'),
      onclick: () => { readMyStickers(); openPopover('stickers'); } }, icon('plug'), el('span', { class: 'card-nav-label', text: t('powerUps') })) : null,
    live ? el('button', { type: 'button', 'data-focus': 'nav-auto', onclick: () => {
      const target = box.querySelector('.card-buttons, .card-acts');
      if (!target) return;
      target.scrollIntoView({ block: 'start' });
      target.querySelector('button:not([disabled])')?.focus();
    } }, icon('bolt'), el('span', { class: 'card-nav-label', text: t('automations') })) : null,
    live ? el('span', { class: 'vsep', 'aria-hidden': 'true' }) : null,
    el('button', { type: 'button', 'data-focus': 'nav-comments', 'aria-pressed': String(pane), onclick: () => { held.pane = !held.pane; drawCard(); cardWindow.querySelector('[data-focus="nav-comments"]')?.focus(); } },
      icon('comment'), el('span', { class: 'card-nav-label', text: t('comments') }))));
  if (live) {
    // Files dragged onto the open card are attached to it, and so is a file pasted while it is open (#1375); one its
    // description's editor took as an image (#1373) is that editor's alone.
    box.addEventListener('dragover', event => {
      if (event.defaultPrevented || ![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
      event.preventDefault();
      if (!held.droppingOver) { held.droppingOver = true; drawCard(); }
    });
    box.addEventListener('dragleave', event => { if (held.droppingOver && !box.contains(event.relatedTarget)) { held.droppingOver = false; drawCard(); } });
    box.addEventListener('drop', event => {
      if (event.defaultPrevented || !event.dataTransfer?.files?.length) return;
      event.preventDefault();
      held.droppingOver = false;
      for (const file of event.dataTransfer.files) upload(card, file);
      drawCard();
    });
    box.addEventListener('paste', event => {
      const pasted = [...(event.clipboardData?.files ?? [])];
      if (event.defaultPrevented || !pasted.length) return;
      event.preventDefault();
      for (const file of pasted) upload(card, file);
    });
  }
  // The viewer is modal: the card behind it is out of reach of the keyboard and of screen readers while it is open.
  if (held.viewing) for (const part of box.children) if (!part.classList.contains('viewer')) part.inert = true;
  held.drawnCard = card.id;
  put(box, typingIn, typedAt);
  watchSticky(box);
}

/** The compact band is shown once the title has scrolled out of the main column (#2355), and its controls with it. */
function watchSticky(box) {
  const main = box.querySelector('.card-main'), header = box.querySelector('.card-header'), sticky = box.querySelector('.card-sticky');
  if (!main || !header || !sticky) return;
  const shown = () => {
    const on = header.getBoundingClientRect().bottom - 24 < main.getBoundingClientRect().top;
    sticky.classList.toggle('is-on', on);
    sticky.setAttribute('aria-hidden', String(!on));
    const add = sticky.querySelector('[data-focus="add-s"]');
    if (add) add.tabIndex = on ? 0 : -1;
  };
  main.addEventListener('scroll', shown, { passive: true });
  shown();
}

/** A card marked complete or not from its circle (#2355), as its front marks it (#1378). */
function toggleComplete(card) {
  card.complete = !card.complete;
  draw();
  saveCard(card, '', 'PATCH', card.due ? { complete: card.complete, due: card.due } : { complete: card.complete });
}

/** The mark of done beside the open card's title, and the small one in its compact band. */
function doneButton(card, live, small = false) {
  const classes = `card-done${card.complete ? ' is-done' : ''}${small ? ' small' : ''}`;
  if (!live) return el('span', { class: classes, role: 'img', 'aria-label': t(card.complete ? 'markIncomplete' : 'markComplete', card.name) }, icon(card.complete ? 'checkCircle' : 'circle'));
  return el('button', { type: 'button', class: classes, 'data-focus': small ? 'done-s' : 'done', role: 'checkbox', 'aria-checked': String(Boolean(card.complete)),
    'aria-label': t(card.complete ? 'markIncomplete' : 'markComplete', card.name), title: card.complete ? t('markIncomplete') : t('markCompleteShort'),
    onclick: () => toggleComplete(card) }, icon(card.complete ? 'checkCircle' : 'circle'));
}

/**
 * A mirror card open (#1379): the card it shows, as the person may see it, a link to it, and the mirror's own acts,
 * Move, Share and Archive (or Send to board and Delete once archived).
 */
function drawMirror(card, list, archived) {
  const mirror = card.mirror ?? { hidden: true };
  const live = canChange && !archived;
  const action = (focus, name, text) => el('button', { type: 'button', 'data-focus': focus, 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === name), text, onclick: () => openPopover(name) });
  return el('section', { class: 'card-window mirror-window', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'card-title', tabindex: '-1', 'data-open-card': card.id,
    onkeydown: event => cardKeys(event, card, list, archived) },
  el('header', { class: 'card-head' }, el('p', { class: 'card-list' }, t('inList'), el('bdi', { text: list.name })),
    el('button', { type: 'button', class: 'card-close', 'data-focus': 'close', 'aria-label': t('closeCard'), text: '×', onclick: () => closeCard() })),
  archived && el('div', { class: 'archived-note', role: 'note' }, el('p', { text: t('cardArchived') }),
    canChange && el('div', { class: 'row' },
      el('button', { type: 'button', 'data-focus': 'restore', text: t('sendToBoard'), onclick: () => restoreCard(card) }),
      el('button', { type: 'button', class: 'danger', 'data-focus': 'delete-action', 'aria-haspopup': 'dialog', text: t('delete'), onclick: () => openPopover('delete') }))),
  el('p', { class: 'mirror-note' }, el('span', { class: 'badge mirror', text: t('mirrorBadge') }), ' ', mirror.hidden ? t('mirrorHiddenSaid') : t('mirrorFrom', mirror.boardName)),
  el('h2', { id: 'card-title', class: 'card-title', dir: 'auto', text: mirror.hidden ? t('mirrorHidden') : mirror.name }),
  !mirror.hidden && el('div', { class: 'card-fields' },
    mirror.labels.length > 0 && el('ul', { class: 'chips', 'aria-label': t('labels') }, mirror.labels.map(label => el('li', {}, chip(label)))),
    mirror.due && el('p', {}, el('span', { class: 'muted', text: `${t('dueDate')} ` }), when(mirror.due), mirror.complete ? el('span', { class: 'badge done', text: t('complete') }) : null)),
  !mirror.hidden && el('p', {}, el('a', { href: `c/${mirror.id}`, 'data-focus': 'source', text: t('openMirrored') })),
  el('div', { class: 'card-menu', role: 'group', 'aria-label': t('actions') },
    live && action('move-action', 'move', t('moveAction')),
    !visitor && action('share-action', 'share', t('shareAction')),
    live && el('button', { type: 'button', 'data-focus': 'archive', text: t('archiveCard'), onclick: () => archiveCard(card) })),
  held.popover && drawPopover(card, list));
}

/** A card put among a list's cards where its saved position places it. */
export function placeByPosition(list, card) {
  const index = list.cards.findIndex(one => one.position != null && one.position > card.position);
  list.cards.splice(index === -1 ? list.cards.length : index, 0, card);
}
/** The open card archived (#1379): off its list, among the board's archived cards, and still open, saying so. */
export function archiveCard(card) {
  const found = cardOf(card.id);
  if (!found) return;
  found.list.cards.splice(found.list.cards.indexOf(found.card), 1);
  card.archivedAt = new Date().toISOString();
  held.board.archivedCards.unshift(card);
  held.popover = null;
  held.actionsOpen = false;
  draw();
  saveCard(card, '', 'PATCH', { archived: true });
  cardWindow.querySelector('[data-focus="restore"]')?.focus();
}
/** An archived card sent back to its list, where its position places it. */
function restoreCard(card) {
  const list = listOf(card.list);
  if (!list || !held.board.archivedCards.includes(card)) return;
  held.board.archivedCards.splice(held.board.archivedCards.indexOf(card), 1);
  card.archivedAt = null;
  placeByPosition(list, card);
  held.popover = null;
  held.actionsOpen = false;
  draw();
  saveCard(card, '', 'PATCH', { archived: false });
  if (held.opened === card.id) cardWindow.querySelector('[data-focus="archive"]')?.focus();
}
/** The card made a template, or no longer one. */
function setTemplate(card) {
  card.template = !card.template;
  draw();
  saveCard(card, '', 'PATCH', { template: card.template });
}
/** The person's vote on the card, given or taken back. */
export function vote(card) {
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
    const here = now().list.id;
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
    fields: [el('label', { class: 'field' }, t('boardLabel'), boardSelect), el('label', { class: 'field' }, t('list'), listSelect), el('label', { class: 'field' }, t('position'), placeSelect)],
    /** The place chosen, or null while another board's lists are still being read. */
    chosen: () => {
      const chosen = into();
      if (!target || target.id !== boardSelect.value || !chosen) return null;
      const index = Number(placeSelect.value), rest = others(chosen);
      return { board: target.id, boardName: target.name, list: chosen, index, before: rest[index - 1], after: rest[index] };
    },
  };
}
export function openPopover(name, about = null) {
  held.popover = held.popover === name && held.popoverFor === about ? null : name; held.popoverFor = held.popover ? about : null; held.editing = null; held.search = ''; held.linkDraft = { url: '', text: '' }; held.actionsOpen = false;
  // The Cover popover's photos are read as it opens, as the board menu's Background panel's are (#1775).
  if (held.popover === 'cover') openCoverPhotos();
  drawCard(); cardWindow.querySelector('.popover input, .popover select, .popover button')?.focus();
}

/** A label as a chip: its colour, its name, and in colour-blind mode its hue's pattern. */
// The person's settings are saved one after another, in the order they were changed, so the last change is the one kept.
let settingsSaved = Promise.resolve();
export function colourBlindSwitch() {
  return el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: colourBlind, 'data-focus': 'colour-blind', onchange: event => {
    colourBlind = event.target.checked;
    boardPage.classList.toggle('colour-blind', colourBlind);
    const value = colourBlind;
    settingsSaved = settingsSaved.then(() => api('PUT', 'me/settings', { colourBlind: value })).catch(() => say(t('saveFailed')));
  } }), t('colourBlind'));
}

// ---------- a board's labels (#1372, #1646) ----------
// Made, edited and deleted from the open card's labels and from the board menu's (#1646), the same way: the page
// has the change at once, and it is saved through the board's queue of writes, an activity entry each, which the
// store sends to everyone on the board.
/** Shown again wherever the board's labels are drawn, once a label made has the store's id. */
function drawTitle(card) {
  const text = el('textarea', { id: 'card-title', class: 'card-title', rows: '1', dir: 'auto', maxlength: '16384', 'aria-label': t('cardTitle'), 'data-focus': 'title' });
  text.value = card.name;
  const fit = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px`; };
  queueMicrotask(fit);
  text.addEventListener('input', fit);
  const finish = keep => {
    const name = text.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (keep && name && name !== card.name) {
      card.name = name;
      // Its front drawn again: a new name may make it a separator or a link card (#1378).
      redrawFront(card);
      // Saved without drawing the card again now: the control the person pressed to leave the title still gets the press.
      saveCard(card, '', 'PATCH', { name }, { draw: false });
    } else text.value = card.name;
  };
  text.addEventListener('keydown', event => {
    // Enter or Escape leaves the title, and the keys go on to the card: the arrows, Space and Escape work at once.
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); text.value = card.name; text.blur(); cardWindow.querySelector('.card-window')?.focus(); }
  });
  text.addEventListener('blur', () => finish(true));
  return text;
}

/** A card's dates (#2355): its due date in its state, a tick for done, and the button that opens the Dates form. */
function drawDates(card, editable) {
  if (!card.start && !card.due) return el('p', { class: 'empty card-dates-empty', text: t('noDates') });
  const at = card.due ? new Date(card.due) : null;
  const state = !at ? null : card.complete ? 'done' : at < new Date() ? 'over' : at.getTime() - Date.now() < 86400000 ? 'soon' : 'due';
  const lozenge = { soon: ['card-lozenge soon', t('dueSoonLoz')], over: ['card-lozenge over', t('overdue')], done: ['card-lozenge done', t('complete')] }[state];
  const text = card.start && card.due ? `${day(card.start)} – ${when(card.due)}` : card.due ? when(card.due) : day(card.start);
  const tick = !card.due ? null : editable
    ? el('input', { type: 'checkbox', class: 'card-due-tick', checked: Boolean(card.complete), 'data-focus': 'due-complete', 'aria-label': t('markDueComplete'),
      onchange: event => { const due = card.due; card.complete = event.target.checked; saveCard(card, '', 'PATCH', { complete: card.complete, due }); } })
    : el('span', { class: `card-due-tick${card.complete ? ' is-done' : ''}`, 'aria-hidden': 'true' });
  const shown = [el('span', { class: 'card-due-text', dir: 'auto', text }), lozenge && el('span', { class: lozenge[0], text: lozenge[1] })];
  const shownButton = editable && card.due
    ? el('button', { type: 'button', class: 'card-due-button', 'data-focus': 'dates', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'dates'), onclick: () => openPopover('dates') }, ...shown, icon('chevDown', 12))
    : el('span', { class: 'card-due-button' }, ...shown);
  // The repeat and reminder are read under the date, as the card always read them; Trello keeps them in its Dates form.
  const extra = [];
  if (card.repeat) extra.push(el('p', { class: 'card-date-meta' }, el('span', { class: 'muted', text: `${t('repeat')} ` }), repeatWords[card.repeat]));
  if (card.reminder !== null && card.reminder !== undefined) extra.push(el('p', { class: 'card-date-meta' }, el('span', { class: 'muted', text: `${t('reminder')} ` }), reminderWords[card.reminder]));
  return el('div', { class: 'dates' }, el('div', { class: 'card-due' }, tick, shownButton), ...extra);
}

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
