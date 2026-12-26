import { readOrder } from './read-order.js';
import { api, el, t } from './shared.js';
import { holds } from '../folded.mjs';
import { named as ones } from '../meant.mjs';

// A Plan card or a board mentioned in a comment or a description (#2455): offered in the @ list beside the board's
// people and the person's Agents, found by the board's search among the cards and boards the person reads, and drawn as
// a link that opens it, named as the Add-on tells this reader (store/mention-links.mjs). One the reader may not read, or
// one archived, closed or gone, is drawn as plain words with no title.
/** What the Add-on said of each card and board mentioned on this page: its name and board, or null when not this reader's. */
const named = { card: new Map(), board: new Map() };
/** The ids waiting to be asked about, asked together once the page has drawn. */
const waiting = { card: new Set(), board: new Set() };
let asking = null;

/** The words a hidden mention is drawn with: @ and "card" or "board", never a title. */
const hiddenWords = kind => `@${t(kind === 'card' ? 'mentionHiddenCard' : 'mentionHiddenBoard')}`;
/** A mention's contents as known now: a link that opens the card or board, or its plain words. */
function fill(mention, kind, id) {
  const one = named[kind].get(id);
  if (!one) {
    mention.replaceChildren(el('bdi', { text: hiddenWords(kind) }));
    mention.className = `mention link-mention hidden-${kind}`;
    return;
  }
  const name = one.name ?? '';
  mention.className = `mention link-mention ${kind}-mention`;
  mention.replaceChildren(el('a', { href: `${kind === 'card' ? 'c' : 'b'}/${id}`, 'aria-label': t(kind === 'card' ? 'mentionOpenCard' : 'mentionOpenBoard', name),
    onclick: event => event.stopPropagation() }, el('bdi', { text: `@${name}` })));
}
/** Asks the Add-on, once, about every mention waiting, then fills each on the page. */
function askSoon() {
  if (asking) return;
  asking = Promise.resolve().then(async () => {
    const cards = [...waiting.card].slice(0, 100), boards = [...waiting.board].slice(0, 100);
    for (const id of cards) waiting.card.delete(id);
    for (const id of boards) waiting.board.delete(id);
    const read = await api('GET', `mentioned?cards=${cards.join(',')}&boards=${boards.join(',')}`).catch(() => ({ cards: [], boards: [] }));
    for (const id of cards) named.card.set(id, read.cards.find(one => one.id === id) ?? null);
    for (const id of boards) named.board.set(id, read.boards.find(one => one.id === id) ?? null);
    for (const [kind, ids] of [['card', cards], ['board', boards]])
      for (const id of ids) for (const mention of document.querySelectorAll(`[data-mention-${kind}="${id}"]`)) fill(mention, kind, id);
    asking = null;
    if (waiting.card.size || waiting.board.size) askSoon();
  });
}

/** A card or board mention drawn (a `card` or `board` piece of public/markdown.js), filled once its name is known. */
export function linkMention(piece) {
  const kind = piece.kind, id = piece[kind];
  const mention = el('span', { class: 'mention link-mention', [`data-mention-${kind}`]: id });
  if (named[kind].has(id)) fill(mention, kind, id);
  else { mention.append(el('bdi', { text: hiddenWords(kind) })); waiting[kind].add(id); askSoon(); }
  return mention;
}

/** A card's or board's name as a comment box writes it after its @, as this reader may know it. `key` is `card:<id>` or `board:<id>`. */
export function linkName(key) {
  const [kind, id] = key.split(':');
  const one = named[kind]?.get(id);
  if (one) return one.name ?? '';
  if (!named[kind]?.has(id)) { waiting[kind]?.add(id); askSoon(); }
  return t(kind === 'card' ? 'mentionHiddenCard' : 'mentionHiddenBoard');
}

/** The cards and boards the person reads whose names hold what was typed after an @, for the @ list: the latest search wins. */
const searches = readOrder();
export async function linksFound(typed) {
  const query = typed.trim();
  if (query.length < 1) return [];
  // Each asked for by its name: a word many newer cards hold in their text would leave out the card named by it.
  const quoted = `"${query.replaceAll('"', ' ')}"`;
  const by = (op, limit) => api('GET', `search?q=${encodeURIComponent(op + quoted)}&limit=${limit}`);
  const both = (await searches.take(() => Promise.all([by('name:', 20), by('board:', 1)]), { anew: true }).catch(() => null))?.answer;
  if (!both) return null;
  const found = { cards: both[0].cards, boards: both[1].boards };
  const held = list => ones(list, query, (one, words) => holds(one.name, words));
  const cards = held(found.cards.filter(card => !card.archived && !card.board.closed)).slice(0, 4)
    .map(card => ({ kind: 'card', id: card.id, name: card.name ?? '', sub: t('mentionCardOn', card.board.name) }));
  const boards = held(found.boards.filter(board => !board.closed)).slice(0, 3)
    .map(board => ({ kind: 'board', id: board.id, name: board.name, sub: t('mentionBoardKind') }));
  for (const one of [...cards, ...boards]) named[one.kind].set(one.id, { id: one.id, name: one.name });
  return [...cards, ...boards];
}

/** A card's or board's line in an @ list: its mark, its name, and where it is ("Card on <board>", or "Board"). */
export const linkOption = item => [el('span', { class: `link-mark ${item.kind}-mark`, 'aria-hidden': 'true', text: item.kind === 'card' ? '▭' : '▦' }),
  el('span', { class: 'link-stack' }, el('bdi', { text: item.name ?? '' }), el('span', { class: 'muted link-sub', text: item.sub }))];
