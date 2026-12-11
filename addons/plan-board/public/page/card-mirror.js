import { canChange, el, t, visitor } from './shared.js';
import { held } from './state.js';
import { when } from './activity-words.js';
import { chip } from './front-parts.js';
import { cardKeys } from './card-keys.js';
import { drawPopover } from './card-popovers.js';
import { archiveCard, closeCard, openPopover, restoreCard } from './card.js';

// Kept beside the dialog (card.js) so that file stays one area of the board (#1701).
/**
 * A mirror card open (#1379): the card it shows, as the person may see it, a link to it, and the mirror's own acts,
 * Move, Share and Archive (or Send to board and Delete once archived).
 */
export function drawMirror(card, list, archived) {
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
