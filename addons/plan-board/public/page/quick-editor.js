import { addressInApp, canvas, copyLink, el, notice, t } from './shared.js';
import { archiveCard, cardWindow, closeCard, drawCard, foundOf, openCard, openPopover, redrawFront, saveCard } from './card.js';
import { drawPopover } from './card-popovers.js';
import { keepFocusIn } from './card-keys.js';
import { held } from './state.js';
import { drawFront } from './lists.js';
import { closeOpenMenu } from './list-menu.js';
import { handCard, handsOver } from './hand-over.js';

// The quick editor (#1378, spec #1365 story 34): opened from a card front's edit button, or E on the front with focus or
// under the pointer, by a Member. It stands over the card's front, dimming the board as Trello does (#2352), with the
// card's name to change, saved by Save or Enter, and the card's commonest acts beside it: open the card, its labels,
// members, cover and dates, move, copy, copy its link, mirror, hand to an Agent (#5150) and archive. Each act is the open card's own popover, drawn
// in the editor (card-popovers.js), so a card changes the same way from either. It has no address of its own: Escape, a
// press outside it or Save closes it, and leaves the board's address as it was.
/** Whether the open card is shown as its quick editor, and the name typed in it, kept while the board is drawn again. */
Object.assign(held, { quick: false, quickDraft: null });

/** The quick editor of a card on the board, over its front; an archived card or one still being saved has none. */
export function openQuick(id) {
  const found = foundOf(id);
  if (!found || found.archived || id.startsWith('pending-')) return;
  if (!held.opened) held.windowKept = document.activeElement;
  // A list's menu open when the editor opens from the keyboard goes away, as a press on the board would close it (#2352).
  closeOpenMenu();
  Object.assign(held, { opened: id, quick: true, quickDraft: null, popover: null, popoverFor: null, editing: null, search: '' });
  // An opening of its own, as openCard's: a card button's press that set out before it is not this one's to close (#2670).
  held.opening++;
  drawCard();
  // The name, to type over at once; a mirror's, which is not its own to change, leaves the focus on its first act.
  const name = cardWindow.querySelector('.quick-name:not(:disabled)');
  if (name) { name.focus(); name.select(); } else cardWindow.querySelector('.quick-actions button:not(:disabled)')?.focus();
}

/** The quick editor of a card: its front, its name to change, Save, and its acts. */
export function drawQuick(card, list) {
  const mirror = Boolean(card.mirrorOf);
  const name = el('textarea', { class: 'quick-name', rows: '3', dir: 'auto', maxlength: '16384', 'aria-label': t('cardTitle'), 'data-focus': 'quick-name', disabled: mirror });
  name.value = held.quickDraft ?? (mirror ? card.mirror?.name ?? t('mirrorHidden') : card.name);
  name.addEventListener('input', () => { held.quickDraft = name.value; });
  const save = () => {
    const named = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!mirror && named && named !== card.name) {
      card.name = named;
      redrawFront(card);
      saveCard(card, '', 'PATCH', { name: named }, { draw: false });
    }
    closeCard();
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); save(); } });
  const act = (popover, text) => el('button', { type: 'button', 'data-focus': `${popover}-action`, 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === popover), text, onclick: () => openPopover(popover) });
  const full = () => {
    // The card opened whole, at its own address, from its quick editor: the focus goes back where it was before either.
    const kept = held.windowKept;
    held.quick = false; held.quickDraft = null; held.opened = null;
    openCard(card.id);
    held.windowKept = kept;
  };
  const copy = () => {
    const link = addressInApp(`c/${card.id}`);
    copyLink(card.name, link).then(() => notice(t('linkCopied')), () => notice(link));
  };
  const archive = () => { archiveCard(card); closeCard(); };
  const actions = el('div', { class: 'quick-actions', role: 'group', 'aria-label': t('actions') },
    el('button', { type: 'button', 'data-focus': 'quick-open', text: t('openCardAction'), onclick: full }),
    !mirror && act('labels', t('editLabels')),
    !mirror && act('members', t('changeMembers')),
    !mirror && act('cover', t('changeCover')),
    !mirror && act('dates', t('editDates')),
    act('move', t('moveAction')),
    !mirror && act('copy', t('copyAction')),
    el('button', { type: 'button', 'data-focus': 'quick-link', text: t('copyLink'), onclick: copy }),
    !mirror && act('mirror', t('mirrorAction')),
    handsOver && el('button', { type: 'button', 'data-focus': 'quick-hand-over', 'aria-haspopup': 'dialog', text: t('handOverCard'), onclick: () => handCard(card) }),
    el('button', { type: 'button', 'data-focus': 'quick-archive', text: t('archiveCard'), onclick: archive }));
  const box = el('section', { class: 'card-window quick-editor', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('quickEditor', card.name ?? ''), tabindex: '-1', 'data-open-card': card.id,
    onkeydown: event => quickKeys(event) },
  el('div', { class: 'quick-card' }, previewOf(card, name), !mirror && el('button', { type: 'button', class: 'primary', 'data-focus': 'quick-save', text: t('save'), onclick: save })),
  actions, held.popover && drawPopover(card, list));
  place(box, card.id);
  if (held.popover) requestAnimationFrame(placePopover);
  return box;
}

/**
 * The card as its front draws it (#2352), with the name as the editor's field: the cover, labels, badges and faces stay,
 * and nothing on the card itself acts (the buttons beside it do), so a press in it only writes its name.
 */
function previewOf(card, name) {
  const preview = el('div', { class: 'card quick-card-front' });
  const front = drawFront(card);
  preview.className = `${front.className} quick-card-front`;
  preview.append(...[...front.childNodes]);
  for (const part of ['data-cover-colour', 'data-age']) if (front.hasAttribute(part)) preview.setAttribute(part, front.getAttribute(part));
  for (const part of ['.front-edit', '.front-complete', '.stickers']) preview.querySelector(part)?.remove();
  preview.querySelectorAll('[tabindex]').forEach(part => part.removeAttribute('tabindex'));
  // A link the front draws is a decoration here: without its address, Tab and Enter cannot leave the editor and lose the draft (#2352).
  preview.querySelectorAll('a[href]').forEach(link => link.removeAttribute('href'));
  preview.removeAttribute('dir');
  preview.removeAttribute('aria-label');
  const title = preview.querySelector('.card-title-text');
  if (title) title.replaceWith(name); else (preview.querySelector('.card-name') ?? preview).append(name);
  return preview;
}

/** The editor over its card's front, where the front is on the screen; on a narrow screen it stands in the middle (fronts.css). */
function place(box, id) {
  const front = canvas.querySelector(`[data-card="${id}"]`)?.getBoundingClientRect();
  if (!front) return;
  const top = Math.max(8, Math.min(front.top, innerHeight - 420));
  box.style.insetBlockStart = `${top}px`;
  // Its popovers end at the window's foot, and scroll inside it (fronts.css).
  box.style.setProperty('--quick-top', `${top}px`);
  box.style.insetInlineStart = `${Math.max(8, front.left)}px`;
  box.style.setProperty('--front-width', `${Math.max(front.width, 256)}px`);
  requestAnimationFrame(fit);
}
/**
 * The quick editor on the page, or none. A redraw that keeps a search box being typed in keeps the editor around it too
 * (draw-in.js), so the one `drawQuick` built is not always the one a person sees (#5498).
 */
const shownEditor = () => cardWindow.querySelector('.quick-editor');
/**
 * A side button's popover where Trello puts it (#2352): 304 px wide, its start edge on the button's and its top 8 px
 * below it, kept 4 px inside the window (either way round in Arabic).
 */
function placePopover() {
  const box = shownEditor();
  if (!box || matchMedia('(max-width: 749px)').matches) return;
  const shown = box.querySelector('.popover');
  const trigger = box.querySelector('.quick-actions [data-focus$="-action"][aria-expanded="true"]');
  if (!shown || !trigger) return;
  const width = Math.min(304, innerWidth - 8), at = trigger.getBoundingClientRect();
  const left = Math.min(Math.max(4, at.left), innerWidth - width - 4);
  let top = at.bottom + 8;
  const height = shown.getBoundingClientRect().height;
  if (top + height > innerHeight - 4) top = Math.max(4, innerHeight - 4 - height);
  shown.style.position = 'fixed';
  shown.style.insetInlineStart = 'auto'; shown.style.insetInlineEnd = 'auto'; shown.style.insetBlockStart = 'auto'; shown.style.insetBlockEnd = 'auto';
  shown.style.width = `${width}px`;
  shown.style.left = `${left}px`;
  shown.style.top = `${top}px`;
  shown.dataset.placed = 'true';
}
/** The most a popover of the editor takes across, with its gap (fronts.css `.popover`). */
const popoverRoom = 336;
/**
 * The editor kept inside the window, measured once drawn: moved up, and back from the window's end, when it runs past
 * them; its popovers beyond it where there is room for one, else on its near side, else over it (either way round in
 * Arabic).
 */
function fit() {
  const box = shownEditor();
  if (!box || matchMedia('(max-width: 640px)').matches) return;
  const edge = 8;
  const drawn = box.getBoundingClientRect();
  // Up from the window's foot when its acts run past it.
  const below = drawn.bottom - (innerHeight - edge);
  if (below > 0) {
    const top = Math.max(edge, drawn.top - below);
    box.style.insetBlockStart = `${top}px`;
    box.style.setProperty('--quick-top', `${top}px`);
  }
  const over = drawn.right - (innerWidth - edge);
  if (over > 0) box.style.insetInlineStart = `${Math.max(edge, parseFloat(box.style.insetInlineStart) - over)}px`;
  const now = box.getBoundingClientRect();
  const beyond = innerWidth - now.right, near = now.left;
  box.dataset.popovers = beyond >= popoverRoom ? 'beyond' : near >= popoverRoom ? 'near' : 'over';
  // Its acts on the side with room for them, as Trello turns them round (#2352); under 750 px they are already under the card.
  if (innerWidth > 749) box.classList.toggle('flip', beyond < 200);
}

/** The editor's keys: Tab stays in it; Escape closes its popover, else the editor. */
function quickKeys(event) {
  if (event.key === 'Tab') return keepFocusIn(event);
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  if (held.popover) {
    const was = held.popover;
    held.popover = null; held.popoverFor = null; held.editing = null;
    drawCard();
    cardWindow.querySelector(`[data-focus="${was}-action"]`)?.focus();
  } else closeCard();
}
