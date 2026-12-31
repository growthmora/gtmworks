import { el, say, t } from './shared.js';
import { icon } from '../card-icons.js';
import { named } from '../meant.mjs';
import { holds } from '../folded.mjs';
import { channelOf } from '../pieces.mjs';
import { channelNamed } from './content-parts.js';
import { cardOf, cardWindow, openCard, saveCard } from './card.js';
import { held } from './state.js';

// A Plan card that is another channel of a piece (#5556, ../../store/pieces.mjs): the card menu's popover that says which
// card it is another channel of, and the open card's section that names the piece's other cards and can take this one out.
/** The other open cards of a card's piece on the board, with their lists. */
const others = card => card.piece ? held.board.lists.flatMap(list => list.cards.filter(one => one.piece === card.piece && one.id !== card.id)) : [];

function join(card, other) {
  held.popover = null;
  held.search = '';
  saveCard(card, '/piece', 'PUT', { of: other.id }, { saved: made => { const joined = cardOf(other.id)?.card; if (joined) Object.assign(joined, { piece: made.piece, channels: made.ofChannels }); } })
    .then(made => { if (made) say(t('pieceJoined', card.name, other.name)); });
  cardWindow.querySelector('[data-focus="actions"]')?.focus();
}
/** The cards of the board this one may be another channel of, found by name or number. @param {any} card @param {any} shell @param {(words: string) => HTMLElement} searchBox */
export function drawPiecePopover(card, shell, searchBox) {
  const typed = held.search.trim().replace(/^#/, '');
  const candidates = named(held.board.lists.flatMap(list => list.cards).filter(one => one.id !== card.id && !one.mirrorOf && !one.id.startsWith('pending-') && !(card.piece && one.piece === card.piece)), held.search,
    (one, words) => holds(one.name, words) || (typed && String(one.number) === typed));
  return shell(t('pieceTitle'), el('p', { class: 'hint', text: t('pieceSaid') }), searchBox(t('searchCards')),
    candidates.length ? el('ul', { class: 'picks' }, candidates.map(one => el('li', {}, el('button', { type: 'button', 'data-focus': `piece-${one.id}`, onclick: () => join(card, one) },
      one.number != null && el('span', { class: 'muted', text: `#${one.number}` }), el('bdi', { text: one.name }))))) : el('p', { class: 'empty', text: t('noMatches') }));
}
/** The open card's section of its piece: nothing for a card that is no channel of another. */
export function drawCardPiece(card, live) {
  const channels = others(card);
  if (!channels.length) return null;
  return el('section', { class: 'card-piece card-section', 'aria-labelledby': 'card-piece-title' },
    el('div', { class: 'card-section-head' }, icon('link', 20), el('h3', { id: 'card-piece-title', text: t('pieceSection') })),
    el('div', { class: 'card-section-body' },
      el('ul', { class: 'piece-cards' }, channels.map(one => el('li', {}, el('button', { type: 'button', class: 'piece-open', 'data-focus': `piece-open-${one.id}`, onclick: () => openCard(one.id) },
        el('bdi', { text: one.name }), el('span', { class: 'card-number' }, one.channels?.length ? [el('span', { class: 'channels-named' }, one.channels.map(channelNamed)), one.number ? el('bdi', { text: `#${one.number}` }) : null] : el('bdi', { text: channelOf({ ...one, name: '' }) })))))),
      live && el('div', { class: 'row' }, el('button', { type: 'button', class: 'card-back-button', 'data-focus': 'piece-leave', text: t('pieceLeave'),
        onclick: () => { saveCard(card, '/piece', 'DELETE').then(made => { if (made) { say(t('pieceLeft', card.name)); cardWindow.querySelector('[data-focus="actions"]')?.focus(); } }); } }))));
}
