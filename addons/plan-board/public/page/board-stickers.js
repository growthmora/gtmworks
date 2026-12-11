import { canChange, canvas, el, say, t } from './shared.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { foundOf } from './card.js';
import { fileAddress } from './lists.js';
import { ownStickers, placeSticker, readMyStickers, stickerWords } from './attachments.js';
import { visiting } from './who.js';
import { held } from './state.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board's Stickers panel (#2448, spec #2350, the reference's `#stickers`): from the board's ⋯ menu, the sticker sheet,
// gtmworks's own stickers and the person's own uploads (the team pack: the only uploads the store lets them place), each
// dragged onto a card front and placed there as from the open card's Stickers popover (attachments.js placeSticker):
// the same record, the same activity entry, the same live change to everyone on the board, moved and removed from the
// card. Dragging is not the only way: a sticker pressed (or chosen with Enter) is held, and the next card front pressed
// or chosen with Enter takes it; Escape lets it go. A Viewer sees the sheet and places nothing, as the store refuses them.

/** The type a dragged sticker is carried under, so a file or a card dragged over a front is never taken for one. */
const carried = 'application/x-plan-board-sticker';
/** The sticker held to be placed by a press on a card front, or null. */
Object.assign(held, { stickerHeld: null });

/** A sticker as the panel offers it: gtmworks's own by its name, or one of the person's uploads by its id and file. */
const ownOf = name => ({ sticker: name, file: null });
const uploadOf = upload => ({ upload: upload.id, sticker: null, file: upload.file });
const nameOf = (chosen, index) => chosen.sticker ? stickerWords(chosen.sticker) : t('yourSticker', String(index + 1));

/** A sticker placed on the card a front stands for, where it was let go, in hundredths of the front across and down. */
function placeOn(front, chosen, point) {
  const found = foundOf(front.dataset.card);
  if (!found || found.card.id.startsWith('pending-')) return;
  let at = null;
  if (point) {
    const box = front.getBoundingClientRect();
    at = { x: Math.round(Math.min(100, Math.max(0, (point.x - box.left) / box.width * 100))), y: Math.round(Math.min(100, Math.max(0, (point.y - box.top) / box.height * 100))) };
  }
  if (placeSticker(found.card, chosen, at)) say(t('boardStickerPlaced', found.card.name));
}

/** The held sticker let go: nothing is placed. */
function letGo() {
  if (!held.stickerHeld) return;
  held.stickerHeld = null;
  canvas.classList.remove('sticker-holding');
  if (held.menuOpen && held.menuPanel === 'stickers') drawBoardMenu();
}

/** One sticker of the sheet: dragged onto a card, or pressed to be held for the next card pressed. */
function tile(chosen, index, image) {
  const name = nameOf(chosen, index);
  const key = chosen.sticker ?? chosen.upload;
  const holding = held.stickerHeld && (held.stickerHeld.sticker ?? held.stickerHeld.upload) === key;
  const button = el('button', { type: 'button', class: 'sticker-pick board-sticker', id: `board-sticker-${key}`, draggable: canChange ? 'true' : 'false',
    'aria-pressed': String(Boolean(holding)), 'aria-label': t('boardStickerHold', name), title: name, disabled: !canChange,
    onclick: () => {
      if (holding) { letGo(); return; }
      held.stickerHeld = chosen;
      canvas.classList.add('sticker-holding');
      say(t('boardStickerHeld', name));
      drawBoardMenu();
    } }, el('img', { src: image, alt: '', draggable: 'false' }));
  button.addEventListener('dragstart', event => {
    if (!canChange) { event.preventDefault(); return; }
    event.dataTransfer.setData(carried, JSON.stringify(chosen));
    event.dataTransfer.effectAllowed = 'copy';
  });
  return el('li', {}, button);
}

function drawStickers(body) {
  body.classList.add('board-stickers');
  body.append(el('p', { class: 'note', text: t(canChange ? 'boardStickersNote' : 'boardStickersViewer') }),
    el('h3', { text: t('boardStickersStandard') }),
    el('ul', { class: 'sticker-grid' }, ownStickers.map((name, index) => tile(ownOf(name), index, `stickers/${name}.svg`))));
  if (canChange) {
    body.append(el('h3', { text: t('boardStickersTeam') }));
    if (held.myStickers === null) body.append(el('p', { class: 'empty', text: t('loadFailed') }));
    else if (!held.myStickersRead && !held.myStickers.length) body.append(el('p', { class: 'empty', text: '…' }));
    else if (!held.myStickers.length) body.append(el('p', { class: 'empty', text: t('boardStickersNoUploads') }));
    else body.append(el('ul', { class: 'sticker-grid' }, held.myStickers.map((upload, index) => tile(uploadOf(upload), index, fileAddress(upload.file)))));
  }
  if (held.stickerHeld) body.append(el('p', { class: 'note board-sticker-held', role: 'status', id: 'board-sticker-held',
    text: t('boardStickerHeld', nameOf(held.stickerHeld, (held.myStickers ?? []).findIndex(one => one.id === held.stickerHeld.upload))) }));
}

/** A card front under a point or an event, on the board's own canvas. */
const frontOf = target => target?.closest?.('#canvas [data-card]') ?? null;

export function start() {
  if (visiting) return;
  const redraw = () => { if (held.menuOpen && held.menuPanel === 'stickers') drawBoardMenu(); };
  morePanels.push({
    name: 'stickers', title: 'stickers',
    item: () => el('button', { type: 'button', id: 'menu-stickers', text: t('stickers'), onclick: () => showPanel('stickers') }),
    open: () => readMyStickers(redraw),
    back: () => { letGo(); showPanel('menu'); },
    closed: letGo,
    draw: drawStickers,
  });
  // A sticker dragged from the panel over a card front is offered to it; let go there, it is placed where it fell.
  canvas.addEventListener('dragover', event => {
    if (!canChange || !event.dataTransfer?.types?.includes(carried) || !frontOf(event.target)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  canvas.addEventListener('drop', event => {
    const front = frontOf(event.target), said = event.dataTransfer?.getData(carried);
    if (!canChange || !front || !said) return;
    event.preventDefault();
    event.stopPropagation();
    let chosen;
    try { chosen = JSON.parse(said); } catch { return; }
    if (!chosen || (typeof chosen.sticker !== 'string' && typeof chosen.upload !== 'string')) return;
    placeOn(front, chosen, { x: event.clientX, y: event.clientY });
  });
  // A held sticker goes on the next card front pressed, or chosen with Enter, instead of opening the card.
  const take = (event, point) => {
    if (!held.stickerHeld) return;
    const front = frontOf(event.target);
    if (!front) return;
    event.preventDefault();
    event.stopPropagation();
    const chosen = held.stickerHeld;
    held.stickerHeld = null;
    canvas.classList.remove('sticker-holding');
    placeOn(front, chosen, point);
    if (held.menuOpen && held.menuPanel === 'stickers') drawBoardMenu();
  };
  canvas.addEventListener('click', event => take(event, { x: event.clientX, y: event.clientY }), true);
  canvas.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && event.target.matches?.('[data-card]')) take(event, null); }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && held.stickerHeld) { event.preventDefault(); event.stopPropagation(); letGo(); } }, true);
  // The panel closed lets the held sticker go (its `closed`); so does a press anywhere but a card once it is.
  document.addEventListener('pointerdown', event => { if (held.stickerHeld && !held.menuOpen && !frontOf(event.target)) letGo(); });
}
