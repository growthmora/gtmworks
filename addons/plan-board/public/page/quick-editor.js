import { canvas, el, rtl, say, t } from './shared.js';
import { archiveCard, cardWindow, closeCard, drawCard, foundOf, openCard, openPopover, redrawFront, saveCard } from './card.js';
import { drawPopover } from './card-popovers.js';
import { keepFocusIn } from './card-keys.js';
import { held } from './state.js';

// The quick editor (#1378, spec #1365 story 34): opened from a card front's edit button, or E on the front with focus or
// under the pointer, by a Member. It stands over the card's front with the card's name to change, saved by Save or Enter,
// and the card's commonest acts beside it: open the card, its labels, members, cover and dates, move, copy, copy its
// link, mirror and archive. Each act is the open card's own popover, drawn in the editor (card-popovers.js), so a card
// changes the same way from either. It has no address of its own: Escape, a press outside it or Save closes it, and
// leaves the board's address as it was.
/** Whether the open card is shown as its quick editor, and the name typed in it, kept while the board is drawn again. */
Object.assign(held, { quick: false, quickDraft: null });

/** The quick editor of a card on the board, over its front; an archived card or one still being saved has none. */
export function openQuick(id) {
  const found = foundOf(id);
  if (!found || found.archived || id.startsWith('pending-')) return;
  if (!held.opened) held.windowKept = document.activeElement;
  Object.assign(held, { opened: id, quick: true, quickDraft: null, popover: null, popoverFor: null, editing: null, search: '' });
  drawCard();
  // The name, to type over at once; a mirror's, which is not its own to change, leaves the focus on its first act.
  const name = cardWindow.querySelector('.quick-name:not(:disabled)');
  if (name) { name.focus(); name.select(); } else cardWindow.querySelector('.quick-actions button:not(:disabled)')?.focus();
}

/** The quick editor of a card: its name, Save, and its acts. */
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
  const copyLink = () => {
    const link = new URL(`c/${card.id}`, document.baseURI).href;
    navigator.clipboard?.writeText(link).then(() => say(t('linkCopied')), () => say(link));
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
    el('button', { type: 'button', 'data-focus': 'quick-link', text: t('copyLink'), onclick: copyLink }),
    !mirror && act('mirror', t('mirrorAction')),
    el('button', { type: 'button', 'data-focus': 'quick-archive', text: t('archiveCard'), onclick: archive }));
  const box = el('section', { class: 'card-window quick-editor', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('quickEditor', card.name ?? ''), tabindex: '-1', 'data-open-card': card.id,
    onkeydown: event => quickKeys(event) },
  el('div', { class: 'quick-card' }, name, !mirror && el('button', { type: 'button', class: 'primary', 'data-focus': 'quick-save', text: t('save'), onclick: save })),
  actions, held.popover && drawPopover(card, list));
  place(box, card.id);
  return box;
}

/** The editor over its card's front, where the front is on the screen; on a narrow screen it stands in the middle (styles/card.css). */
function place(box, id) {
  const front = canvas.querySelector(`[data-card="${id}"]`)?.getBoundingClientRect();
  if (!front) return;
  const top = Math.max(8, Math.min(front.top, innerHeight - 320));
  box.style.insetBlockStart = `${top}px`;
  // Its popovers end at the window's foot, and scroll inside it (fronts.css).
  box.style.setProperty('--quick-top', `${top}px`);
  box.style.insetInlineStart = `${Math.max(8, rtl ? innerWidth - front.right : front.left)}px`;
  box.style.setProperty('--front-width', `${front.width}px`);
  requestAnimationFrame(() => fit(box));
}
/** The most a popover of the editor takes across, with its gap (styles/card.css `.popover`). */
const popoverRoom = 336;
/**
 * The editor kept inside the window, measured once drawn: moved up, and back from the window's end, when it runs past
 * them; its popovers beyond it where there is room for one, else on its near side, else over it (either way round in
 * Arabic).
 */
function fit(box) {
  if (!box.isConnected || matchMedia('(max-width: 640px)').matches) return;
  const edge = 8;
  const drawn = box.getBoundingClientRect();
  // Up from the window's foot when its acts run past it.
  const below = drawn.bottom - (innerHeight - edge);
  if (below > 0) {
    const top = Math.max(edge, drawn.top - below);
    box.style.insetBlockStart = `${top}px`;
    box.style.setProperty('--quick-top', `${top}px`);
  }
  const over = rtl ? edge - drawn.left : drawn.right - (innerWidth - edge);
  if (over > 0) box.style.insetInlineStart = `${Math.max(edge, parseFloat(box.style.insetInlineStart) - over)}px`;
  const now = box.getBoundingClientRect();
  const beyond = rtl ? now.left : innerWidth - now.right, near = rtl ? innerWidth - now.right : now.left;
  box.dataset.popovers = beyond >= popoverRoom ? 'beyond' : near >= popoverRoom ? 'near' : 'over';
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
