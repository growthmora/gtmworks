import { canChange, canvas, el, say, t } from './shared.js';
import { idle, openedHere, write } from './board.js';
import { drawAddList, drawComposer, drawMenu, openComposer, setList } from './list-menu.js';
import { cardOf, openCard, redraw, saveCard } from './card.js';
import { startDrag } from './drag.js';
import { drawHead } from './board-menu.js';
import { held } from './state.js';

// The board drawn (#1368, #1381, #1701): its lists, their heads and card counts, and each Plan card's front, with its
// cover, stickers, badges and age.
export function draw(focus) {
  // Typing in a composer goes on in the one drawn in its place, where the caret was.
  const typing = focus === undefined && document.activeElement?.matches?.('.add-list input, .composer textarea') ? document.activeElement : null;
  focus ??= document.activeElement?.closest?.('.add-list input') ? '.add-list input' : document.activeElement?.closest?.('.composer textarea') ? '.composer textarea' : undefined;
  const kept = new Map([...canvas.querySelectorAll('[data-cards]')].map(cards => [cards.dataset.cards, cards.scrollTop]));
  const lists = el('ol', { class: 'lists', 'aria-label': t('lists') }, held.board.lists.map(drawList));
  // A Drawer keeps its one list (#1394): no list is added to it.
  if (canChange && !held.board.drawer) lists.append(drawAddList());
  canvas.replaceChildren(lists);
  for (const cards of canvas.querySelectorAll('[data-cards]')) cards.scrollTop = kept.get(cards.dataset.cards) ?? 0;
  holdPinned();
  drawHead();
  redraw();
  if (focus) canvas.querySelector(focus)?.focus();
  if (typing) canvas.querySelector(focus)?.setSelectionRange(typing.selectionStart, typing.selectionEnd, typing.selectionDirection);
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

function drawList(list) {
  const over = list.cardLimit != null && list.cards.length > list.cardLimit;
  const folded = list.collapsed && !openedHere.has(list.id);
  const look = { class: `list${list.pinned ? ' pinned' : ''}${folded ? ' collapsed' : ''}${over ? ' over-limit' : ''}`, 'data-list': list.id, 'data-colour': list.colour ?? undefined, 'aria-label': list.name };
  // A collapsed list is a narrow strip with its name and how many cards it holds; pressing it opens it again. A
  // Viewer, who changes nothing on the board, opens it for themselves alone.
  if (folded) {
    const strip = el('li', look,
      el('button', { type: 'button', class: 'expand', 'aria-label': t('expandList', list.name),
        onclick: () => { if (held.dragged) return; if (canChange) setList(list, 'collapsed', false); else { openedHere.add(list.id); draw(); } } },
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
        write('PATCH', () => `lists/${list.id}`, { name }).then(changed => { if (!changed) list.name = before; });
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
  const item = el('li', look, head);
  if (over) item.append(el('p', { class: 'limit-note', text: t('overLimit') }));
  if (held.menu === list.id) item.append(drawMenu(list));
  // The board's names are the people's own words, each read in its own direction, whichever way the page reads.
  const cards = el('ol', { class: 'cards', 'data-cards': list.id, 'aria-label': t('cardsIn', list.name) });
  if (held.composer?.list === list.id && held.composer.after === null) cards.append(drawComposer(list));
  for (const card of list.cards) {
    // A card front opens the card at its own address on a press, or Enter once it has focus (#1372); a mirror's front
    // opens the card it shows (#1379).
    cards.append(drawFront(card));
    if (held.composer?.list === list.id && held.composer.after === card.id) cards.append(drawComposer(list));
  }
  item.append(cards);
  if (held.composer?.list === list.id && held.composer.after === 'end') item.append(drawComposer(list));
  else if (canChange) item.append(el('button', { type: 'button', class: 'add-card', text: `+ ${t('addCard')}`, onclick: () => openComposer(list.id, 'end') }));
  if (canChange) head.addEventListener('pointerdown', event => startDrag(event, item, 'list'));
  if (canChange) for (const card of cards.querySelectorAll('.card')) card.addEventListener('pointerdown', event => startDrag(event, card, 'card'));
  return item;
}

/**
 * A Plan card's front on its list (#1372): it opens the card at its own address on a press, or Enter once it has focus.
 * As the board's settings say (#1381): its cover, half (a band above its name) or full (the whole front, its name over
 * it), unless the board turns covers off (#1375); its name; whether it is complete, when the board shows that; and, with
 * card aging on, how long nobody has changed it (a week, two, four or more), which fades or wears it. Its badges follow
 * its name (badgesOf). The stickers placed on it (#1375) sit over it, and a Member drags one to move it. A mirror
 * (#1379) shows the card it shows and that card's board, or that it shows a card the person may not see.
 */
export function drawFront(card) {
  const mirror = card.mirrorOf ? card.mirror ?? { hidden: true } : null;
  const name = mirror ? (mirror.hidden ? t('mirrorHidden') : mirror.name) : card.name;
  const open = () => {
    if (!mirror) return openCard(card.id);
    if (mirror.hidden) return;
    // The card it shows opens at its own address: on this board in place, on another as its page.
    if (cardOf(mirror.id)) openCard(mirror.id); else location.assign(new URL(`c/${mirror.id}`, document.baseURI));
  };
  // As the board's settings say (#1381): with card aging on, how long nobody has changed it fades or wears it, and a
  // complete card says so when the board shows that. A mirror's age and completeness are its card's, which it does not hold.
  const settings = held.board.settings ?? {};
  const age = !mirror && settings.cardAging && settings.cardAging !== 'off' ? ageOf(card.touched) : 0;
  const cover = mirror || settings.covers === false ? null : coverOf(card);
  const front = el('li', { class: `card${cover ? ` has-cover cover-${card.cover.size}` : ''}${mirror ? ' mirror' : ''}${mirror?.hidden ? ' hidden-mirror' : ''}`, 'data-card': card.id, dir: 'auto', 'data-age': age || undefined, tabindex: '0',
    'aria-label': mirror?.hidden ? t('mirrorHidden') : t('openCard', name ?? ''), 'data-cover-colour': cover ? card.cover?.colour ?? undefined : undefined,
    onclick: () => { if (!held.dragged) open(); },
    onkeydown: event => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); open(); } } },
  cover && el('span', { class: 'card-cover', 'aria-hidden': 'true' }, cover.image ? el('img', { src: cover.image, alt: '', draggable: 'false' }) : null),
  el('span', { class: 'card-name', text: name }), badgesOf(card, mirror));
  if (!mirror && card.complete && settings.showComplete !== false) {
    front.classList.add('complete');
    front.append(el('span', { class: 'badge complete-badge', role: 'img', 'aria-label': t('cardComplete'), title: t('cardComplete') }));
  }
  if (card.stickers?.length) {
    front.append(el('span', { class: 'stickers', 'aria-hidden': 'true' }, card.stickers.map(sticker => {
      const image = el('img', { class: 'sticker', src: stickerImage(sticker), alt: '', draggable: 'false', 'data-sticker': sticker.id,
        style: `left: ${sticker.x}%; top: ${sticker.y}%; transform: translate(-50%, -50%) rotate(${sticker.rotate}deg)` });
      if (canChange) image.addEventListener('pointerdown', event => moveSticker(event, card, sticker, front, image));
      return image;
    })));
  }
  return front;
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
/** A file's address, behind the gate: shown in place, or saved. */
export const fileAddress = (file, save = false) => `api/files/${file}${save ? '?download' : ''}`;
/** A sticker's image: gtmworks's own by its name, or one a person uploaded. */
export const stickerImage = sticker => sticker.file ? fileAddress(sticker.file) : `stickers/${sticker.sticker}.svg`;
/** A card's cover: its image's address, or its colour alone; null when it has none. */
export function coverOf(card) {
  if (!card.cover) return null;
  if (card.cover.colour) return { colour: card.cover.colour, image: null };
  const attachment = card.attachments?.find(one => one.id === card.cover.attachment);
  return attachment?.file ? { colour: null, image: fileAddress(attachment.file) } : null;
}
/**
 * A sticker moved on a card front (#1375): carried under the pointer, and saved where it is let go, in hundredths of
 * the front across from its left edge and down. A sticker is stuck on the front as on a picture, so it stands where it
 * was put for everyone, whichever way their page or the card's name reads.
 */
function moveSticker(event, card, sticker, front, image) {
  if (event.button !== 0 || sticker.id.startsWith('pending-')) return;
  event.stopPropagation();
  event.preventDefault();
  const box = front.getBoundingClientRect();
  const startX = event.clientX, startY = event.clientY;
  let moved = false, x = sticker.x, y = sticker.y;
  held.dragging = true;
  image.setPointerCapture?.(event.pointerId);
  const follow = move => {
    if (!moved && Math.hypot(move.clientX - startX, move.clientY - startY) < 3) return;
    moved = true;
    x = Math.round(Math.min(100, Math.max(0, (move.clientX - box.left) / box.width * 100)) * 10) / 10;
    y = Math.round(Math.min(100, Math.max(0, (move.clientY - box.top) / box.height * 100)) * 10) / 10;
    image.style.left = `${x}%`;
    image.style.top = `${y}%`;
  };
  const end = () => {
    image.removeEventListener('pointermove', follow);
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
  image.addEventListener('pointerup', end, { once: true });
  image.addEventListener('pointercancel', end, { once: true });
}

/** A card's checklist items, ticked and in all (#1374). */
export const progressOf = card => { const items = (card.checklists ?? []).flatMap(checklist => checklist.items); return { done: items.filter(item => item.checked).length, total: items.length }; };
/** How many votes a card has, in the words of the page's language for that number (#1379). */
export const votesSaid = count => t({ one: 'votesOne', two: 'votesTwo', few: 'votesFew' }[new Intl.PluralRules(document.documentElement.lang).select(count)] ?? 'votesCount', String(count));
/**
 * A card front's badges: a mark when the card has a description, read out as such (#1373), how many files and links
 * are attached (#1375), how many of its checklist items are ticked of all of them, marked once all are (#1374), the
 * eye of a card the person watches (#1376); and the template badge, its votes, and for a mirror the board of the card
 * it shows (#1379).
 */
function badgesOf(card, mirror = null) {
  const badges = [];
  if (!mirror && card.description) badges.push(el('span', { class: 'badge-description', role: 'img', 'aria-label': t('hasDescription'), title: t('hasDescription') }));
  const { done, total } = progressOf(card);
  const count = card.attachments?.length ?? 0;
  if (count) badges.push(el('span', { class: 'badge-attachments', role: 'img', 'aria-label': t('attachmentsBadge', count), title: t('attachmentsBadge', count) },
    clip(), el('span', { 'aria-hidden': 'true', text: String(count) })));
  if (total) badges.push(el('span', { class: `badge checklist-badge${done === total ? ' all-done' : ''}`, role: 'img', 'aria-label': t('checklistBadge', done, total), title: t('checklistBadge', done, total) },
    el('span', { 'aria-hidden': 'true', text: '☑ ' }), el('bdi', { dir: 'ltr', text: t('cardCount', done, total) })));
  if (card.watching) badges.push(el('span', { class: 'mark watching-mark', role: 'img', title: t('watchingCard'), 'aria-label': t('watchingCard'), text: '◉' }));
  if (card.template) badges.push(el('span', { class: 'badge template', text: t('templateBadge') }));
  if (mirror) badges.push(el('span', { class: 'badge mirror', title: t('mirrorOf'), text: mirror.hidden ? t('mirrorBadge') : t('mirrorFrom', mirror.boardName) }));
  if (card.voters?.length > 0) badges.push(el('span', { class: 'badge votes', 'aria-label': votesSaid(card.voters.length), text: `▲ ${card.voters.length}` }));
  return badges.length ? el('div', { class: 'badges' }, badges) : null;
}

/** A card that takes a list past its card limit says so, besides the list's own mark (#1380). */
export const warnPast = list => { if (list.cardLimit != null && list.cards.length > list.cardLimit) say(t('passedLimit', list.name)); };
/** How many cards a list holds against its card limit, when it has one. */
function countOf(list) {
  // A list's head says how many cards it holds when it is collapsed, or when the board shows card counts (#1381).
  if (list.cardLimit == null) return list.collapsed || held.board.settings?.cardCounts ? el('span', { class: 'count', 'aria-label': t('cardsCounted', list.cards.length), text: String(list.cards.length) }) : null;
  return el('span', { class: 'count limit', 'aria-label': t('cardCountLabel', list.cards.length, list.cardLimit), text: t('cardCount', list.cards.length, list.cardLimit) });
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
  return [name, ...marks, el('button', { type: 'button', class: 'list-menu-button', 'aria-label': t('listActions', list.name), 'aria-expanded': held.menu === list.id ? 'true' : 'false', text: '⋯',
    onclick: () => { held.menu = held.menu === list.id ? null : list.id; held.panel = 'menu'; draw(held.menu ? `[data-list="${list.id}"] .list-menu button` : `[data-list="${list.id}"] .list-menu-button`); } })];
}

// ---------- the list menu (#1380) ----------
