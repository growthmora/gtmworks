import { canChange, canvas, colourOf, el, say, t, tn } from './shared.js';
import { drawListActs } from './acts.js';
import { locationBadge } from './map.js';
import { boardId, current, currentList, holdUntilDrawn, idle, openedHere, write } from './board.js';
import { drawAddList, drawComposer, drawMenu, keptMenu, openComposer, placeMenu, setList } from './list-menu.js';
import { cardOf, initials, openCard, openPopover, personOf, redraw, saveCard, votesHiddenFrom } from './card.js';
import { agentClass, withPhoto } from './faces.js';
import { labelText } from './activity-words.js';
import { roleOf } from '../card-role.mjs';
import { drawBar, isSelected, selectFront } from './bulk.js';
import { drawPager } from './list-pager.js';
import { openQuick } from './quick-editor.js';
import { startDrag } from './drag.js';
import { drawHead } from './board-menu.js';
import { fieldBadges } from './custom-fields.js';
import { held } from './state.js';
import { offerAgain, offeredIn } from './card-words.js';
import { chip, datesBadge } from './front-parts.js';
import { icon } from './plan-icons.js';
import { platformsBadge } from './content-parts.js';
import { cardSent } from './sent-marks.js';
import { collapsedByFilter, matchesOf, shown } from './filter.js';
import { filterOn } from '../card-filter.mjs';
import { noteBoardPlace, putBackBoard } from '../board-place.mjs';
import { drawView, keepViewFocus } from './views.js';

// Where the board stands is kept as it is scrolled, and it is put back there when the page draws it first (#5353).
const parts = { list: '[data-cards]', listId: 'cards', card: '[data-card]', cardId: 'card' };
canvas.addEventListener('scroll', event => { if (canvas.querySelector('.lists')) noteBoardPlace(boardId, canvas, event.target, parts); }, { capture: true, passive: true });

/** What another area says under a list's head, each given the list: an element, or null (entering.js, #5841). */
export const listLines = [];

// The board drawn (#1368, #1381, #1701): its lists, their heads and card counts, and each Plan card's front, with its
// cover, stickers, badges and age.
/**
 * @param {string} [focus] what to focus once drawn
 * @param {{keepCard?:boolean}} [options] `keepCard`: the open card's window is left as it is, so a title being written or
 * a button being pressed in it is not drawn over (#1888)
 */
export function draw(focus, { keepCard = false } = {}) {
  // Not under a finger held on a part of it (touch-drag.js): drawn once the hold ends.
  // The open card it draws again stays busy too, until it is drawn (#3082).
  if (held.fingerHeld) { held.drawWaits ??= [focus, { keepCard }]; holdUntilDrawn('board', ...(held.view === 'dashboard' ? ['dashboard'] : []), ...(!keepCard && held.opened ? ['card'] : [])); return; }
  // The Table or the Calendar view (#1387) is drawn in the board's place, from the same board, with the same head.
  if (drawShownView()) { if (!keepCard) redraw(); return; }
  const onFront = focus === undefined ? frontFocus() : null;
  // Typing in a composer goes on in the one drawn in its place, where the caret was.
  const typing = focus === undefined && document.activeElement?.matches?.('.add-list input, .composer textarea') ? document.activeElement : null;
  // The names its list offers stay offered under it (#5302): closed, Enter added the card with half a name in its title.
  const offered = typing && offeredIn(typing);
  focus ??= document.activeElement?.closest?.('.add-list input') ? '.add-list input' : document.activeElement?.closest?.('.composer textarea') ? '.composer textarea' : undefined;
  const again = canvas.querySelector('.lists'), scrolled = new Map([...canvas.querySelectorAll('[data-cards]')].map(cards => [cards.dataset.cards, cards.scrollTop]));
  const lists = el('ol', { class: 'lists', 'aria-label': t('lists') }, held.board.lists.map(drawList));
  if (canChange) lists.append(drawAddList());
  // The open list menu stands outside the scrolled lists, as Trello's popover does (#2352), so a pinned list cannot hold it.
  // A form in it (keptMenu) never leaves the page as the lists are drawn anew, so its focus stays too.
  const menuList = held.menu && held.board.lists.find(one => one.id === held.menu);
  const kept = menuList ? keptMenu(menuList) : null;
  for (const child of [...canvas.childNodes]) if (child !== kept) child.remove();
  canvas.prepend(lists);
  if (menuList && !kept) canvas.append(drawMenu(menuList));
  if (again) for (const cards of canvas.querySelectorAll('[data-cards]')) cards.scrollTop = scrolled.get(cards.dataset.cards) ?? 0;
  else putBackBoard(boardId, canvas, parts);
  holdPinned();
  placeMenu();
  drawHead();
  drawBar();
  drawPager();
  if (!keepCard) redraw();
  if (focus) canvas.querySelector(focus)?.focus();
  onFront?.();
  const box = typing && canvas.querySelector(focus);
  box?.setSelectionRange(typing.selectionStart, typing.selectionEnd, typing.selectionDirection);
  if (box && offered) offerAgain(box, offered);
}

/** A pinned list stays in view at the board's start while the board scrolls (#1380): each after the pinned before it, as wide as they are drawn. */
function holdPinned() {
  const lists = canvas.querySelector('.lists');
  if (!lists) return;
  const gap = parseFloat(getComputedStyle(lists).columnGap) || 0;
  let offset = 0;
  for (const pinned of lists.querySelectorAll(':scope > .list.pinned')) {
    pinned.style.insetInlineStart = `${offset}px`;
    offset += pinned.getBoundingClientRect().width + gap;
  }
}

/** The lists the filter collapsed that the person opened on this page, drawn open until the filter changes (#1866). */
const openedByFilter = new Set();
/** A changed filter draws its lists as they are again (#1866). */
export const forgetFilterOpened = () => openedByFilter.clear();

/**
 * A list's card limit as the board shows it: its own while the board has List Limits on (#2449), none while it is off,
 * though the list keeps it for when the feature is turned on again.
 */
const limitOf = list => held.board?.features?.listLimits ? list.cardLimit ?? null : null;
function drawList(list) {
  const over = limitOf(list) != null && list.cards.length > limitOf(list);
  const byFilter = collapsedByFilter(list);
  const folded = (list.collapsed || byFilter) && !openedHere.has(list.id) && !openedByFilter.has(list.id);
  const look = { class: `list${list.pinned ? ' pinned' : ''}${folded ? ' collapsed' : ''}${over ? ' over-limit' : ''}`, 'data-list': list.id, 'data-colour': list.colour ?? undefined, 'aria-label': list.name };
  // A collapsed list is a narrow strip with its name and how many cards it holds; pressing it opens it again. A
  // Viewer, who changes nothing on the board, opens it for themselves alone.
  if (folded) {
    const strip = el('li', look,
      el('button', { type: 'button', class: 'expand', 'aria-label': t('expandList', list.name),
        onclick: () => {
          if (held.dragged) return;
          // A list the filter collapsed opens for this page alone, its stored collapse untouched (#1866).
          if (byFilter) { openedByFilter.add(list.id); draw(); }
          else if (canChange) setList(list, 'collapsed', false);
          else { openedHere.add(list.id); draw(); }
        } },
      el('span', { class: 'expand-name', dir: 'auto', text: list.name }), countOf(list)));
    if (canChange) strip.firstChild.addEventListener('pointerdown', event => startDrag(event, strip, 'list'));
    return strip;
  }
  const head = el('div', { class: 'list-head' });
  if (held.renaming === list.id) {
    const input = el('input', { type: 'text', class: 'list-name-input', value: list.name, maxlength: '512', 'aria-label': t('listName') });
    let done = false;
    const finish = keep => {
      if (done) return;
      done = true;
      held.renaming = null;
      const name = input.value.trim();
      if (keep && name && name !== list.name) {
        const before = list.name;
        list.name = name;
        // The list the board holds by the time a refusal comes (#3082).
        write('PATCH', () => `lists/${list.id}`, { name }).then(changed => { if (!changed) currentList(list).name = before; });
      }
      // Others' changes held while the name was being changed.
      queueMicrotask(idle);
    };
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); finish(true); draw(`[data-list="${list.id}"] .list-name`); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); draw(`[data-list="${list.id}"] .list-name`); }
    });
    // Leaving the name for another control puts the name back in place there and nothing else: the control pressed
    // stays, so its press still does what it does.
    input.addEventListener('blur', () => {
      if (done) return;
      finish(true);
      head.replaceChildren(...headOf(list));
      item.setAttribute('aria-label', list.name);
      cards.setAttribute('aria-label', t('cardsIn', list.name));
    });
    head.append(input);
    queueMicrotask(() => { input.focus(); input.select(); });
  } else head.append(...headOf(list));
  const item = el('li', look, head, listLines.map(line => line(list)));
  if (over) item.append(el('p', { class: 'limit-note', text: t('overLimit') }));
  // The board's names are the people's own words, each read in its own direction, whichever way the page reads.
  const cards = el('ol', { class: 'cards', 'data-cards': list.id, 'aria-label': t('cardsIn', list.name) });
  if (held.composer?.list === list.id && held.composer.after === null) cards.append(drawComposer(list));
  for (const card of list.cards) {
    // A card front opens the card at its own address on a press, or Enter once it has focus (#1372); a mirror's front
    // opens the card it shows (#1379). A card the board's filter hides is not drawn (#1390).
    if (shown(card)) cards.append(drawFront(card));
    if (held.composer?.list === list.id && held.composer.after === card.id) cards.append(drawComposer(list));
  }
  item.append(cards);
  // A card being made from an image here (#1385), while the person decides on it.
  const making = drawListActs(list);
  if (making) item.append(making);
  if (held.composer?.list === list.id && held.composer.after === 'end') item.append(drawComposer(list));
  else if (canChange) item.append(el('div', { class: 'list-foot' }, el('button', { type: 'button', class: 'add-card', text: `+ ${t('addCard')}`, onclick: () => openComposer(list.id, 'end') }),
    templateButton(list)), held.templateMenu === list.id ? templateMenu(list) : '');
  if (canChange) head.addEventListener('pointerdown', event => startDrag(event, item, 'list'));
  if (canChange) for (const card of cards.querySelectorAll('.card')) card.addEventListener('pointerdown', event => startDrag(event, card, 'card'));
  return item;
}

/**
 * A Plan card's front on its list (#1372): it opens the card at its own address on a press, or Enter once it has focus.
 * As the board's settings say (#1381): its cover, half (a band above its name) or full (the whole front, its name over
 * it), unless the board turns covers off (#1375); its name; and, with card aging on, how long nobody has changed it (a
 * week, two, four or more), which fades or wears it. The stickers placed on it (#1375) sit over it, and a Member drags
 * one to move it. A mirror (#1379) shows the card it shows and that card's board, or that it shows a card the person
 * may not see.
 * Everything the card holds shows on it (#1378, story 32): its labels, as bars or with their names (`;` turns their
 * names on and off), its name, its badges and its members' faces; while the board shows the complete status, a box
 * marks it complete or not, checked on a complete card. A Member presses its edit button, or E, for the quick editor,
 * and Shift with a press (or Shift and Enter) selects it among the cards changed together (story 35). A card named
 * three hyphens is a separator, drawn as a line across its list, and one named by a web address is a link card, to
 * that page or to one of the Company's Plan boards (story 36, card-role.mjs).
 */
export function drawFront(card) {
  const mirror = card.mirrorOf ? card.mirror ?? { hidden: true } : null;
  const role = mirror ? null : roleOf(card.name, location.origin);
  const name = mirror ? (mirror.hidden ? t('mirrorHidden') : mirror.name) : card.name;
  const open = () => {
    if (!mirror) return openCard(card.id);
    if (mirror.hidden) return;
    // The card it shows opens at its own address: on this board in place, on another as its page.
    if (cardOf(mirror.id)) openCard(mirror.id); else location.assign(new URL(`c/${mirror.id}`, document.baseURI));
  };
  // Shift with a press selects the card, or lets it go, among those changed together (#1378).
  const press = event => {
    if (held.dragged) return;
    if (event.shiftKey && canChange && !card.id.startsWith('pending-')) { event.preventDefault(); selectFront(card); return; }
    open();
  };
  // As the board's settings say (#1381): with card aging on, how long nobody has changed it fades or wears it, and a
  // complete card says so when the board shows that. A mirror's age and completeness are its card's, which it does not hold.
  const settings = held.board.settings ?? {};
  const age = !mirror && settings.cardAging && settings.cardAging !== 'off' ? ageOf(card.touched) : 0;
  const cover = mirror || role || settings.covers === false ? null : coverOf(card);
  const selected = isSelected(card.id);
  // A board's preview is the board the name now names: one it linked before a rename is not shown in its place.
  const kind = role?.role === 'board' && card.linked?.board !== role.board ? 'link' : role?.role;
  const said = kind === 'separator' ? t('separatorCard') : mirror?.hidden ? t('mirrorHidden') : t('openCard', kind === 'board' ? card.linked.hidden ? t('boardHidden') : card.linked.name : name ?? '');
  const front = el('li', { class: `card${cover ? ` has-cover cover-${card.cover.size}` : ''}${mirror ? ' mirror' : ''}${mirror?.hidden ? ' hidden-mirror' : ''}${kind ? ` ${kind}-card` : ''}${selected ? ' selected' : ''}`,
    'data-card': card.id, dir: 'auto', 'data-age': age || undefined, tabindex: '0', 'aria-label': selected ? t('selectedCard', said) : said,
    'data-cover-colour': cover ? card.cover?.colour ?? undefined : undefined,
    onclick: press,
    onkeydown: event => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); press(event); } } });
  if (kind === 'separator') {
    front.append(el('span', { class: 'separator-line', 'aria-hidden': 'true' }));
    if (canChange) front.append(editButton(card, t('separatorCard')));
    return front;
  }
  const marked = !mirror && settings.showComplete !== false;
  if (marked && card.complete) front.classList.add('complete');
  front.append(...[
    cover && el('span', { class: 'card-cover', 'aria-hidden': 'true' }, cover.image ? el('img', { src: cover.front ?? cover.image, alt: '', draggable: 'false',
      loading: 'lazy', decoding: 'async', onerror: event => {
        // A front copy not made yet falls back to the original image (#3916); the server already sends the original then.
        if (cover.front && event.currentTarget.getAttribute('src') === cover.front) event.currentTarget.setAttribute('src', cover.image);
      } }) : null),
    !mirror && labelsOf(card),
    kind === 'link' ? linkOf(role.url) : kind === 'board' ? boardLinkOf(card.linked) : el('span', { class: 'card-name' },
      marked && (canChange || card.complete) && completeBox(card, name),
      el('span', { class: 'card-title-text', text: name })),
    badgesOf(card, mirror), cardSent(card, held.board.lists.find(list => list.id === card.list || list.cards.includes(card)))].filter(Boolean));
  if (canChange && !card.id.startsWith('pending-')) front.append(editButton(card, name ?? ''));
  if (card.stickers?.length) {
    front.append(el('span', { class: 'stickers', 'aria-hidden': 'true' }, card.stickers.map(sticker => {
      const image = el('img', { class: 'sticker', src: stickerImage(sticker), alt: '', draggable: 'false', 'data-sticker': sticker.id,
        style: `left: ${sticker.x}%; top: ${sticker.y}%; transform: translate(-50%, -50%) rotate(${sticker.rotate}deg)` });
      if (canChange) image.addEventListener('pointerdown', event => moveSticker(event, card, sticker, front, image));
      return image;
    })));
  }
  // A full cover with a picture on the card has its name over a shade: said by the card, as a rule that looks for the
  // picture (`:has(img)`) made the browser style every card's name again at each change of the board (#5319).
  if (cover && card.cover.size === 'full' && front.querySelector('img')) front.classList.add('cover-photo');
  return front;
}
/**
 * Where the keyboard is on a card front, to put it back once the front is drawn again (#1378): on the front itself, or
 * on its complete box or its link, so the arrow keys, E and `;` go on working there. Returns nothing when the focus is elsewhere.
 */
export function frontFocus() {
  const active = document.activeElement;
  const front = active?.closest?.('#canvas [data-card]');
  if (!front) return null;
  const id = front.dataset.card, part = active.matches('.front-complete') ? ' .front-complete' : active.matches('.link-preview a, .board-preview a') ? ' .card-name a' : '';
  return () => (canvas.querySelector(`[data-card="${CSS.escape(id)}"]${part}`) ?? canvas.querySelector(`[data-card="${CSS.escape(id)}"]`))?.focus();
}
/** The edit button on a card front, shown under the pointer or with the front's focus: the quick editor (#1378). */
const editButton = (card, name) => el('button', { type: 'button', class: 'front-edit front-act', 'aria-label': t('quickEdit', name), title: t('quickEdit', name),
  onclick: event => { event.stopPropagation(); if (!held.dragged) openQuick(card.id); } });
/**
 * The complete box before a card's name (#1378, story 33): checked on a complete card; a Member checks it or not. A card
 * with a due date is marked naming it, as its dates are; one with none is marked complete itself.
 */
function completeBox(card, name) {
  const box = el(canChange ? 'button' : 'span', { class: 'front-complete front-act', role: 'checkbox', 'aria-checked': String(Boolean(card.complete)),
    'aria-label': t('markComplete', name ?? ''), title: card.complete ? t('markIncomplete') : t('markCompleteShort') });
  if (!canChange) return box;
  box.type = 'button';
  box.addEventListener('click', event => {
    event.stopPropagation();
    if (held.dragged || card.id.startsWith('pending-')) return;
    toggleComplete(card);
  });
  return box;
}
/**
 * The Table or the Calendar view (#1387) drawn again in the board's place, with the board's head, the keyboard put back
 * where it was; the open card is left as it is. False when the Board view is shown, which `draw` draws itself.
 */
export function drawShownView() {
  // Where the keyboard is, read before the view is drawn: the Map view moves its map, and a pin's focus with it, as it draws.
  const back = keepViewFocus();
  const view = drawView();
  if (!view) return false;
  canvas.replaceChildren(view);
  drawHead();
  drawBar();
  back();
  return true;
}
/**
 * A card marked complete or not, from its front, its row of the Table or its day of the Calendar (#1387): drawn at once,
 * then saved. A card with a due date is marked naming it, as its dates are; one with none is marked complete itself.
 */
export function toggleComplete(card) {
  card = current(card);
  card.complete = !card.complete;
  draw();
  saveCard(card, '', 'PATCH', card.due ? { complete: card.complete, due: card.due } : { complete: card.complete });
}
/** Whether a card front shows its labels' names, as the person last chose with `;` on this browser (#1378). */
const namesKey = 'plan-board:label-names';
Object.assign(held, { labelNames: (() => { try { return localStorage.getItem(namesKey) === 'true'; } catch { return false; } })() });
// The cards with unread notifications, as the notification socket tells them (#3702, notes-live.js), every board's: the board is drawn again with the
// counts only when one of its own cards' changed, so a reading about other boards' cards does not draw it again under a
// person's pointer.
Object.assign(held, { unreadCards: {} });
const unreadHere = byCard => JSON.stringify(Object.entries(byCard).filter(([id]) => cardOf(id)).sort());
document.addEventListener('planboard:unread', event => {
  const before = unreadHere(held.unreadCards);
  held.unreadCards = event.detail ?? {};
  if (held.board && unreadHere(held.unreadCards) !== before) draw(undefined, { keepCard: true });
});
/** Label names shown on every card front, or bars alone, as `;` turns them (#1378). */
export function toggleLabelNames() {
  held.labelNames = !held.labelNames;
  try { localStorage.setItem(namesKey, String(held.labelNames)); } catch { /* kept for this page alone */ }
  draw();
  say(t(held.labelNames ? 'labelNamesShown' : 'labelNamesHidden'));
}
/** A card's labels on its front, in the board's order: bars of their colours, or chips with their names. */
function labelsOf(card) {
  const labels = held.board.labels.filter(label => card.labels?.includes(label.id));
  if (!labels.length) return null;
  return el('ul', { class: `front-labels${held.labelNames ? ' named' : ''}`, 'aria-label': t('labels') },
    labels.map(label => { const colour = colourOf(label.colour);
      return el('li', {}, held.labelNames ? chip(label) : el('span', { class: `label-bar pattern-${colour.hue}`, role: 'img', 'aria-label': labelText(label), title: labelText(label), style: `--label: ${colour.value}; --ink: ${colour.ink}` })); }));
}
/** A press on a link of a front follows it; with Shift it selects the card instead, as a press on the front does. */
const shiftToFront = event => { if (event.shiftKey) event.preventDefault(); else event.stopPropagation(); };
/** A link card's front (#1378): the site it points to and its address, which opens the page beside the board. */
function linkOf(url) {
  const address = new URL(url);
  return el('span', { class: 'card-name link-preview' },
    el('a', { href: address.href, target: '_blank', rel: 'noopener noreferrer', class: 'front-act', dir: 'ltr', onclick: shiftToFront },
      el('span', { class: 'link-site', text: address.hostname }), el('span', { class: 'link-address', text: address.href })));
}
/** A link to a Plan board of the Company (#1378): its name and a way to it, or that it is a board the person may not see. */
function boardLinkOf(linked) {
  return el('span', { class: 'card-name board-preview' }, el('span', { class: 'badge', text: t('boardTag') }), ' ',
    linked.hidden ? el('span', { class: 'muted', text: t('boardHidden') })
      : el('a', { href: new URL(`b/${linked.board}`, document.baseURI).href, class: 'front-act', dir: 'auto', text: linked.name, onclick: shiftToFront }));
}
/** How old a Plan card is for card aging: 0 under a week since it was last changed, then 1, 2 (two weeks) and 3 (four). */
export const ageOf = touched => {
  const days = touched ? (Date.now() - Date.parse(touched)) / 86400000 : 0;
  return days >= 28 ? 3 : days >= 14 ? 2 : days >= 7 ? 1 : 0;
};
/** A paperclip, drawn for gtmworks. */
function clip() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M10.5 4.5 5.2 9.8a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a3 3 0 0 0-4.2-4.2L3.1 7.7a4.5 4.5 0 0 0 6.4 6.4l4-4');
  path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.5'); path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
}
/** A file's address, behind the gate: shown in place, saved, or its front-sized copy for a card front (#3916). */
export const fileAddress = (file, save = false, front = false) => `api/files/${file}${save ? '?download' : front ? '?front' : ''}`;
/** A sticker's image: gtmworks's own by its name, or one a person uploaded. */
export const stickerImage = sticker => sticker.file ? fileAddress(sticker.file) : `stickers/${sticker.sticker}.svg`;
/** A card's cover: its image's address, its front-sized copy's, or its colour alone; a library photo with whom it is by
 * (#1775); null when it has none. */
export function coverOf(card) {
  if (!card.cover) return null;
  if (card.cover.colour) return { colour: card.cover.colour, image: null };
  if (card.cover.photo) return { colour: null, image: card.cover.photo.image, photo: card.cover.photo };
  const attachment = card.attachments?.find(one => one.id === card.cover.attachment);
  return attachment?.file ? { colour: null, image: fileAddress(attachment.file), front: fileAddress(attachment.file, false, true) } : null;
}
/**
 * A sticker moved on a card front (#1375): carried under the pointer, and saved where it is let go, in hundredths of
 * the front across from its left edge and down. A sticker is stuck on the front as on a picture, so it stands where it
 * was put for everyone, whichever way their page or the card's name reads.
 */
function moveSticker(event, card, sticker, front, image) {
  // Another finger carrying something owns the drag (#1397): this press moves nothing.
  if (event.button !== 0 || sticker.id.startsWith('pending-') || held.dragging) return;
  event.stopPropagation();
  event.preventDefault();
  const box = front.getBoundingClientRect();
  const startX = event.clientX, startY = event.clientY;
  let moved = false, x = sticker.x, y = sticker.y;
  held.dragging = true;
  image.setPointerCapture?.(event.pointerId);
  // Only the finger that pressed it moves it and lets it go: another on the same sticker changes nothing.
  const follow = move => {
    if (move.pointerId !== event.pointerId || (!moved && Math.hypot(move.clientX - startX, move.clientY - startY) < 3)) return;
    moved = true;
    x = Math.round(Math.min(100, Math.max(0, (move.clientX - box.left) / box.width * 100)) * 10) / 10;
    y = Math.round(Math.min(100, Math.max(0, (move.clientY - box.top) / box.height * 100)) * 10) / 10;
    image.style.left = `${x}%`;
    image.style.top = `${y}%`;
  };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    image.removeEventListener('pointermove', follow);
    image.removeEventListener('pointerup', end);
    image.removeEventListener('pointercancel', end);
    held.dragging = false;
    if (moved) {
      held.dragged = true;
      setTimeout(() => { held.dragged = false; });
      Object.assign(sticker, { x, y });
      saveCard(card, '', 'PATCH', { x, y }, { draw: false, path: () => `stickers/${sticker.id}` });
    }
    queueMicrotask(idle);
  };
  image.addEventListener('pointermove', follow);
  image.addEventListener('pointerup', end);
  image.addEventListener('pointercancel', end);
}

/** A card's checklist items, ticked and in all (#1374). */
export const progressOf = card => { const items = (card.checklists ?? []).flatMap(checklist => checklist.items); return { done: items.filter(item => item.checked).length, total: items.length }; };
/** How many votes a card has, in the words of the page's language for that number (#1379). */
export const votesSaid = count => t({ one: 'votesOne', two: 'votesTwo', few: 'votesFew' }[new Intl.PluralRules(document.documentElement.lang).select(count)] ?? 'votesCount', String(count));
/**
 * A card front's badges, in the order recorded (#1378, story 32): the eye of a card the person watches (#1376), its
 * dates in their state, a mark when it has a description (#1373), how many comments it has (#1376), how many files and
 * links are attached (#1375), how many of its checklist items are ticked of all of them, marked once all are (#1374),
 * its location (#1389), its votes and the template badge, and for a mirror the board of the card it shows (#1379); then
 * its members' faces.
 */
function badgesOf(card, mirror = null) {
  const badges = [];
  // How many of the person's notifications about the card are unread (#3702), from the notification socket (notes-live.js tellUnread).
  const unread = held.unreadCards?.[card.id] ?? 0;
  if (unread) badges.push(el('span', { class: 'badge badge-unread', role: 'img', 'aria-label': tn(unread, 'unreadBadge', unread), title: tn(unread, 'unreadBadge', unread) },
    icon('bell', 12), el('span', { 'aria-hidden': 'true', text: String(unread) })));
  if (card.watching) badges.push(el('span', { class: 'mark watching-mark', role: 'img', title: t('watchingCard'), 'aria-label': t('watchingCard'), text: '◉' }));
  // A complete card's dates say so only when the board shows complete status (#1381).
  const completeShown = held.board.settings?.showComplete !== false;
  const dates = mirror ? (mirror.hidden ? null : datesBadge({ due: mirror.due, complete: completeShown && mirror.complete })) : datesBadge(completeShown ? card : { start: card.start, due: card.due });
  if (dates) badges.push(dates);
  // The platforms its newest submission is for (#5837).
  const logos = mirror ? null : platformsBadge(card);
  if (logos) badges.push(logos);
  if (!mirror && card.description) badges.push(el('span', { class: 'badge-description', role: 'img', 'aria-label': t('hasDescription'), title: t('hasDescription') }));
  if (!mirror && card.comments > 0) badges.push(el('span', { class: 'badge-comments', role: 'img', 'aria-label': t('commentsBadge', card.comments), title: t('commentsBadge', card.comments) },
    el('span', { class: 'bubble', 'aria-hidden': 'true' }), el('span', { 'aria-hidden': 'true', text: String(card.comments) })));
  const { done, total } = progressOf(card);
  const count = card.attachments?.length ?? 0;
  if (count) badges.push(el('span', { class: 'badge-attachments', role: 'img', 'aria-label': t('attachmentsBadge', count), title: t('attachmentsBadge', count) },
    clip(), el('span', { 'aria-hidden': 'true', text: String(count) })));
  if (total) badges.push(el('span', { class: `badge checklist-badge${done === total ? ' all-done' : ''}`, role: 'img', 'aria-label': t('checklistBadge', done, total), title: t('checklistBadge', done, total) },
    el('span', { 'aria-hidden': 'true', text: '☑ ' }), el('bdi', { dir: 'ltr', text: t('cardCount', done, total) })));
  // A mirror's location is its card's, shown when the person reads that card's board (#1389).
  const place = mirror ? !mirror.hidden && mirror.location && locationBadge({ location: mirror.location }) : locationBadge(card);
  if (place) badges.push(place);
  if (held.board.features?.voting && card.voters?.length > 0 && !votesHiddenFrom(card)) badges.push(el('span', { class: 'badge votes', 'aria-label': votesSaid(card.voters.length), text: `▲ ${card.voters.length}` }));
  if (card.template) badges.push(el('span', { class: 'badge template', text: t('templateBadge') }));
  // The Custom Fields the board shows on fronts, each with a value (#1386).
  if (!mirror) badges.push(...fieldBadges(card));
  if (mirror) badges.push(el('span', { class: 'badge mirror', title: t('mirrorOf'), text: mirror.hidden ? t('mirrorBadge') : t('mirrorFrom', mirror.boardName) }));
  // Up to three faces, then how many more (#1378).
  const shown = card.members?.length > 3 ? card.members.slice(0, 2) : card.members ?? [];
  const more = (card.members?.length ?? 0) - shown.length;
  const faces = !mirror && card.members?.length ? el('ul', { class: 'faces front-faces', 'aria-label': t('members') },
    shown.map(id => { const person = personOf(id); return el('li', {}, withPhoto(el('span', { class: `face small${agentClass(person)}`, role: 'img', title: person.name, 'aria-label': person.name, 'data-initials': initials(person.name) }), person)); }),
    more > 0 && el('li', {}, el('span', { class: 'face small more', role: 'img', 'aria-label': tn(more, 'moreMembers', more), title: tn(more, 'moreMembers', more), 'data-initials': `+${more}` }))) : null;
  return badges.length || faces ? el('div', { class: 'badges' }, badges, faces) : null;
}
// ---------- a card from a template, at a list's foot (#3702, TRELLO-GAPS a/composer) ----------
/** The button beside Add a card that lists the board's card templates. */
const templateButton = list => el('button', { type: 'button', class: 'add-template', 'aria-label': t('createFromTemplateIn', list.name), title: t('createFromTemplate'),
  'aria-haspopup': 'menu', 'aria-expanded': String(held.templateMenu === list.id),
  onclick: () => {
    held.templateMenu = held.templateMenu === list.id ? null : list.id;
    // One menu on the page: pressed from the keyboard, no press outside an open list menu has closed it.
    held.menu = null;
    draw(held.templateMenu ? '.template-menu button, .template-menu .note' : `[data-list="${list.id}"] .add-template`);
  } }, icon('template'));
/** Closes the open templates menu without drawing the board, so what was pressed stays and its press still works. */
export function closeTemplateMenu({ focus = false } = {}) {
  if (!held.templateMenu) return;
  held.templateMenu = null;
  canvas.querySelector('.template-menu')?.remove();
  const button = canvas.querySelector('.add-template[aria-expanded="true"]');
  button?.setAttribute('aria-expanded', 'false');
  if (focus) button?.focus();
}
// Escape closes it wherever the focus is, as the board switcher's does, and puts the keyboard back on its button.
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || !held.templateMenu) return;
  event.preventDefault();
  closeTemplateMenu({ focus: true });
});
// A press outside closes it, once it is a whole press and before what was pressed does its work: the menu stands in its
// list, so gone at the pointer's way down it would move the list's foot from under the pointer. A button pressed from
// the keyboard is a click too.
document.addEventListener('click', event => { if (!event.target.closest('.template-menu, .add-template')) closeTemplateMenu(); }, true);
/** The board's card templates: one picked opens it with Create card from template, this list chosen (card-popovers.js). */
function templateMenu(list) {
  const templates = held.board.lists.flatMap(one => one.cards).filter(card => card.template && !card.id.startsWith('pending-'));
  return el('div', { class: 'template-menu', role: 'menu', 'aria-label': t('cardTemplates') },
    el('p', { class: 'template-menu-title', text: t('cardTemplates') }),
    templates.length ? templates.map(card => el('button', { type: 'button', role: 'menuitem', class: 'template-pick', dir: 'auto', text: card.name,
      onclick: () => { held.templateMenu = null; held.placeIn = list.id; draw(); openCard(card.id); openPopover('fromTemplate'); } }))
      : el('p', { class: 'note', tabindex: '-1', text: t('noCardTemplates') }));
}
/** A card that takes a list past its card limit says so, besides the list's own mark (#1380). */
export const warnPast = list => { if (limitOf(list) != null && list.cards.length > limitOf(list)) say(t('passedLimit', list.name)); };
/** How many cards a list holds against its card limit, when it has one. */
function countOf(list) {
  const cap = limitOf(list);
  const limit = cap == null ? null : el('span', { class: 'count limit', 'aria-label': t('cardCountLabel', list.cards.length, cap), text: t('cardCount', list.cards.length, cap) });
  // A filtered list says how many of its cards match of how many it holds, as Trello's `m/n` (#2353); a card limit it
  // also has keeps its own count beside it (#2460).
  if (filterOn(held.filter)) {
    const matched = matchesOf(list);
    const matching = el('span', { class: 'count', 'aria-label': t(matched === 1 ? 'filterListMatch' : 'filterListMatches', String(matched)), text: `${matched}/${list.cards.length}` });
    return limit ? el('span', { class: 'counts' }, matching, limit) : matching;
  }
  // A list's head says how many cards it holds when it is collapsed, or when the board shows card counts (#1381).
  if (cap == null) return list.collapsed || held.board.settings?.cardCounts ? el('span', { class: 'count', 'aria-label': tn(list.cards.length, 'cardsCounted', list.cards.length), text: String(list.cards.length) }) : null;
  return limit;
}

/** A list's head: its name, which a Member presses to rename it, what is set on it, and its menu's button. */
function headOf(list) {
  const name = el('h2', { dir: 'auto' }, canChange
    ? el('button', { type: 'button', class: 'list-name', text: list.name, 'aria-label': t('renameList', list.name), onclick: () => { if (held.dragged) return; held.renaming = list.id; held.menu = null; draw(); } })
    : el('span', { class: 'list-name', text: list.name }));
  const marks = [
    list.pinned && el('span', { class: 'mark pinned-mark', title: t('pinned'), 'aria-label': t('pinned'), role: 'img', text: '⊤' }),
    list.watching && el('span', { class: 'mark watching-mark', title: t('watching'), 'aria-label': t('watching'), role: 'img', text: '◉' }),
    countOf(list),
  ].filter(Boolean);
  if (!canChange) return [name, ...marks];
  return [name, ...marks, el('button', { type: 'button', class: 'list-menu-button', 'aria-label': t('listActions', list.name), 'aria-haspopup': 'menu', 'aria-expanded': held.menu === list.id ? 'true' : 'false', text: '⋯',
    onclick: () => {
      const open = held.menu !== list.id;
      held.menu = open ? list.id : null; held.menuAt = null; held.panel = 'menu'; held.colourOpen = false; held.listAutoOpen = true;
      draw(open ? '.list-menu .mi' : `[data-list="${list.id}"] .list-menu-button`);
    } })];
}

// ---------- the list menu (#1380) ----------
