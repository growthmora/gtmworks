import { boardPage, canChange, el, notice, say, t } from './shared.js';
import { boardId, refresh, write } from './board.js';
import { draw } from './lists.js';
import { cardOf, drawPlace } from './card.js';
import { labelText } from './activity-words.js';
import { chip } from './front-parts.js';
import { held } from './state.js';

/** When this area starts: once the board menu is there, after the filter, as the page has always set them going (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['filter'] };

// Plan cards selected together (#1378, spec #1365 story 35): a Member presses a card front with Shift (or presses Shift
// and Enter on it) to select it, up to 20 cards of the board, and a bar along the board's foot moves, copies, labels,
// marks complete or not, or archives them all at once, in one write the store makes in one transaction
// (store/bulk.mjs). Escape or Clear lets the selection go. Archived cards are sent back or deleted together from the
// board menu's Archived items (#1381).
/** The most cards selected together, as recorded. */
const largest = 20;
/** The cards selected, in the order they were, and the bar's open panel ('move', 'copy' or 'labels'). */
Object.assign(held, { selected: [], bulkPanel: null, bulkBusy: false });
export const isSelected = id => held.selected.includes(id);
const bar = el('div', { class: 'bulk-bar', role: 'region', hidden: true });

/** A card front selected, or let go; a 21st is refused, and said so. */
export function selectFront(card) {
  if (isSelected(card.id)) held.selected = held.selected.filter(id => id !== card.id);
  else if (held.selected.length >= largest) { notice(t('selectionFull', String(largest))); return; }
  else held.selected = [...held.selected, card.id];
  draw(`[data-card="${card.id}"]`);
  say(held.selected.length ? t('selectedCount', String(held.selected.length)) : t('selectionCleared'));
}
/** The selection let go. */
function clear() {
  held.selected = []; held.bulkPanel = null;
  draw();
}

/** The cards selected that are still on the board, in their order. */
const chosen = () => held.selected.map(cardOf).filter(Boolean);
/**
 * One act on every card selected, then the board read again with them as they are now. `late` gives the fields of the
 * write that depend on the page's saved cards, worked out when the write's turn comes (#2279).
 */
async function act(body, done, late) {
  const selected = chosen().map(found => found.card).filter(card => !card.id.startsWith('pending-'));
  const cards = selected.map(card => card.id);
  // Marked complete naming each card's due date as shown, as a card marked alone does: sent again, it marks none twice.
  if (body.act === 'complete') body = { ...body, dues: selected.map(card => card.due ?? null) };
  // One act at a time: a second press while the first is on its way would act on the same cards again (a repeating
  // card marked complete twice moves on twice); the bar's acts are off until the answer, and a failed one may be tried
  // again. A copy keeps its panel and its request key open until the answer comes (#1814), so a copy whose answer was
  // lost is sent again with the same key and makes one copy.
  if (!cards.length || held.bulkBusy) return;
  if (body.act !== 'copy') held.bulkPanel = null;
  held.bulkBusy = true;
  drawBar();
  let made;
  try { made = await write('POST', `boards/${boardId}/cards/bulk`, () => ({ cards, ...body, ...late?.() })); } finally { held.bulkBusy = false; drawBar(); }
  if (!made) return;
  held.bulkPanel = null;
  held.selected = [];
  refresh();
  say(t(done, String(made.cards.length)));
}
/** Where the cards selected go, n positions between the two cards they go between, in the order they were selected. */
const positions = (before, after, count) => Array.from({ length: count }, (_, index) => after !== undefined
  ? (before ?? 0) + (after - (before ?? 0)) * (index + 1) / (count + 1)
  : before !== undefined ? before + 16384 * (index + 1) : 2 ** 47 + 16384 * index);

/** The bar along the board's foot, while cards are selected: how many, and what to do with them. */
export function drawBar() {
  // Cards gone from the board (archived, moved or deleted by anyone) are no longer selected.
  held.selected = held.selected.filter(id => cardOf(id));
  if (!canChange || !held.selected.length) { bar.hidden = true; bar.replaceChildren(); held.bulkPanel = null; return; }
  const count = held.selected.length;
  const keepFocus = bar.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  const open = (panel, text) => el('button', { type: 'button', 'data-focus': `bulk-${panel}`, 'aria-expanded': String(held.bulkPanel === panel), text,
    onclick: () => { held.bulkPanel = held.bulkPanel === panel ? null : panel; drawBar(); bar.querySelector('.bulk-panel select, .bulk-panel button')?.focus(); } });
  bar.setAttribute('aria-label', t('selectedCount', String(count)));
  bar.replaceChildren(...[
    el('p', { class: 'bulk-count', text: t('selectedCount', String(count)) }),
    el('div', { class: 'bulk-acts', role: 'group', 'aria-label': t('bulkActions') },
      open('move', t('moveAction')), open('copy', t('copyAction')), open('labels', t('labels')),
      el('button', { type: 'button', 'data-focus': 'bulk-complete', text: t('markCompleteShort'), onclick: () => act({ act: 'complete', complete: true }, 'bulkCompleted') }),
      el('button', { type: 'button', 'data-focus': 'bulk-incomplete', text: t('markIncomplete'), onclick: () => act({ act: 'complete', complete: false }, 'bulkIncomplete') }),
      el('button', { type: 'button', 'data-focus': 'bulk-archive', text: t('archiveCard'), onclick: () => act({ act: 'archive' }, 'bulkArchived') }),
      el('button', { type: 'button', class: 'bulk-clear', 'data-focus': 'bulk-clear', text: t('clearSelection'), onclick: () => { clear(); say(t('selectionCleared')); } })),
    held.bulkPanel && keptPanel()].filter(Boolean));
  bar.hidden = false;
  if (!held.bulkPanel) kept = { key: '', panel: null };
  for (const button of bar.querySelectorAll('.bulk-acts button')) button.disabled = held.bulkBusy;
  if (keepFocus) bar.querySelector(`[data-focus="${keepFocus}"]`)?.focus();
}

/**
 * The panel drawn again with the bar: where the cards go is kept as chosen while the board is drawn again around it
 * (someone else's change, say), for the same panel and the same cards; the labels' panel is drawn as they are now.
 */
let kept = { key: '', panel: null };
function keptPanel() {
  const key = `${held.bulkPanel}:${held.selected.join()}`;
  if (held.bulkPanel !== 'labels' && kept.key === key && kept.panel) return kept.panel;
  kept = { key, panel: drawPanel() };
  return kept.panel;
}
/** The bar's panel: where the cards go (Move, Copy), or the board's labels to put on them all or take off (Labels). */
function drawPanel() {
  const shell = (title, ...body) => el('div', { class: 'bulk-panel popover', role: 'dialog', 'aria-label': title,
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); const was = held.bulkPanel; held.bulkPanel = null; drawBar(); bar.querySelector(`[data-focus="bulk-${was}"]`)?.focus(); } } },
  el('div', { class: 'popover-head' }, el('h3', { text: title })), ...body);
  if (held.bulkPanel === 'labels') {
    const cards = chosen().map(found => found.card).filter(card => !card.mirrorOf);
    return shell(t('labels'), el('ul', { class: 'picks labels' }, held.board.labels.map(label => {
      const on = cards.length > 0 && cards.every(card => card.labels.includes(label.id));
      return el('li', {}, el('button', { type: 'button', 'data-focus': `bulk-label-${label.id}`, 'aria-pressed': String(on), 'aria-label': t(on ? 'bulkLabelOff' : 'bulkLabelOn', labelText(label)),
        onclick: () => act({ act: 'label', label: label.id, on: !on }, on ? 'bulkUnlabelled' : 'bulkLabelled') }, chip(label, { 'aria-hidden': 'true' }), on ? el('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }) : null));
    })));
  }
  const mode = held.bulkPanel;
  const [first] = chosen();
  const place = drawPlace(first.card, first.list, mode, held.selected);
  // One request key for this panel's copy (#1814): sent again after an answer that never came, it makes no second copy.
  // The panel is kept while the copy is answered, and a new key comes with the panel drawn again after it closes.
  const request = mode === 'copy' ? crypto.randomUUID() : null;
  const go = () => {
    const where = place.chosen();
    if (!where) return;
    const count = chosen().length;
    // Between the nearest neighbours saved when the write's turn comes: a card still being added, or put back after a
    // refused move, anchors nothing (#2279).
    act({ act: mode, board: where.board, list: where.list.id, ...(request ? { request } : {}) },
      where.board === held.board.id ? (mode === 'move' ? 'bulkMoved' : 'bulkCopied') : (mode === 'move' ? 'bulkMovedAway' : 'bulkCopiedAway'),
      () => { const { before, after } = where.neighbours(); return { positions: positions(before, after, count) }; });
  };
  return shell(t(mode === 'move' ? 'bulkMoveTitle' : 'bulkCopyTitle'), ...place.fields,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', 'data-focus': `bulk-${mode}-go`, text: t(mode === 'move' ? 'move' : 'copyAction'), onclick: go })));
}

/** What this area sets going once every area of the page is read: its bar, and Escape letting the selection go. */
export function start() {
  boardPage.append(bar);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || held.opened || !held.selected.length) return;
    event.preventDefault();
    // An open panel closes first, wherever the focus is (a card just selected, say), and its button takes the focus.
    if (held.bulkPanel) { const was = held.bulkPanel; held.bulkPanel = null; drawBar(); bar.querySelector(`[data-focus="bulk-${was}"]`)?.focus(); return; }
    clear();
    say(t('selectionCleared'));
  });
}
