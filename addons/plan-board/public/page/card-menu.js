import { canChange, el, t, visitor } from './shared.js';
import { icon } from '../card-icons.js';
import { watchCard } from './comments.js';
import { held } from './state.js';
import { visiting } from './who.js';
import { handCard, handsOver } from './hand-over.js';
import { archiveCard, drawCard, myself, openPopover, restoreCard, setTemplate, toggleMember } from './card.js';

// The open card's actions menu and its two banners (#2357), kept beside the dialog (card.js) so the dialog's file stays one
// area of the board (#1701): the menu the band's ⋯ opens, the archived card's note and the template card's note.

/** The menu, the archived note and the template note of `card`, drawn for the person looking at it; `live` is when they may change it. */
export function drawCardMenu(card, found, live, cardWindow) {
  // The card's actions menu (#1379, story 53; Trello's popover of rows, #2357): move, copy, mirror, make template, merge and
  // watch, then share, hand to an Agent (#5150) and archive; an archived card says so and is sent back to the board or deleted. Opened by the band's
  // ⋯ (#2355), it stands under it as a popover, and each panel it opens has a back arrow to it.
  const row = (focus, name, text, onclick, attributes = {}, tick = null) => el('button', { type: 'button', class: 'card-action', 'data-focus': focus, ...attributes, onclick }, icon(name), el('span', { text }), tick);
  const action = (focus, name, iconName, text) => row(focus, iconName, text, () => openPopover(name, null, null, true), { 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === name) });
  const closeMenu = () => { held.actionsOpen = false; drawCard(); cardWindow.querySelector('[data-focus="actions"]')?.focus(); };
  // Trello's menu has no head (Join, Move, Copy, Mirror, Make template, Watch, then Share and Archive); an archived card's is
  // Share, Send to board and Delete. Merge and Another channel of, which Trello lacks, stand last.
  const menuRows = [
    live && row('join-action', 'userPlus', card.members.includes(myself) ? t('leave') : t('join'), () => toggleMember(card, myself)),
    live && action('move-action', 'move', 'move', t('moveAction')),
    live && action('copy-action', 'copy', 'copy', t('copyAction')),
    live && action('mirror-action', 'mirror', 'mirror', t('mirrorAction')),
    live && row('template', 'template', card.template ? t('convertToCard') : t('makeTemplate'), () => setTemplate(card), { 'aria-pressed': String(card.template) }),
    !visiting && !found.archived && row('watch-action', 'eye', t('watch'), () => watchCard(card), { 'aria-pressed': String(Boolean(card.watching)) }, card.watching ? icon('check') : null)];
  const menuEnd = [
    !visitor && action('share-action', 'share', 'share', t('shareAction')),
    handsOver && row('hand-over', 'hand', t('handOverCard'), () => { closeMenu(); handCard(card); }, { 'aria-haspopup': 'dialog' }),
    live && row('archive', 'archive', t('archiveCard'), () => archiveCard(card)),
    found.archived && canChange && row('restore-action', 'move', t('sendToBoard'), () => restoreCard(card)),
    found.archived && canChange && action('delete-action', 'delete', 'trash', t('delete')),
    live && action('merge-action', 'merge', 'merge', t('mergeAction')),
    live && !card.mirrorOf && action('piece-action', 'piece', 'link', t('pieceAction'))].filter(Boolean);
  const cardMenu = el('div', { class: 'popover card-menu-popover', role: 'dialog', 'aria-label': t('actions'), onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(); } } },
    el('div', { class: 'popover-body' }, el('div', { class: 'card-menu card-menu-panel', role: 'group', 'aria-label': t('actions') },
      ...menuRows.filter(Boolean), menuRows.some(Boolean) && menuEnd.length ? el('hr', { class: 'card-menu-sep' }) : null, ...menuEnd)));
  const archivedNote = found.archived && el('div', { class: 'archived-note card-banner', role: 'note' }, icon('archive', 20), el('p', { text: t('cardArchived') }),
    canChange && el('div', { class: 'row' },
      el('button', { type: 'button', 'data-focus': 'restore', onclick: () => restoreCard(card) }, icon('move'), el('span', { text: t('sendToBoard') })),
      el('button', { type: 'button', class: 'danger', 'data-focus': 'delete-banner', 'aria-haspopup': 'dialog', onclick: () => openPopover('delete') }, icon('trash'), el('span', { text: t('delete') }))));
  const badge = card.template && el('div', { class: 'template-note card-banner is-template', role: 'note' }, el('p', { text: t('templateSaid') }),
    live && el('button', { type: 'button', class: 'primary', 'data-focus': 'fromTemplate-action', 'aria-haspopup': 'dialog', 'aria-expanded': String(held.popover === 'fromTemplate'), text: t('createFromTemplate'), onclick: () => openPopover('fromTemplate') }));
  return { cardMenu, archivedNote, badge };
}
