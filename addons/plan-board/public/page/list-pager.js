import { canvas, el, t } from './shared.js';
import { held } from './state.js';
import { shown } from './filter.js';

// The list pager (#3702, design-reference-layout's phone board): on a phone a list fills the screen, so a row of chips
// names every list with its count, and a chip brings its list into view. The list in view is the current chip. It is the
// board's first row, inside the canvas over the lists (.board-wrap > .m-pager), so lists.js puts it back each time it
// draws the board; work-look.css shows it on a phone and on the board's own view only.

const pager = el('nav', { class: 'list-pager', id: 'list-pager', 'aria-label': t('listPagerName') });
let placed = false;

/** The list whose start is nearest the canvas's start: the one in view. */
function inView() {
  const start = canvas.getBoundingClientRect().left;
  let best = null, gap = Infinity;
  for (const list of canvas.querySelectorAll('.lists > .list[data-list]')) {
    const off = Math.abs(list.getBoundingClientRect().left - start);
    if (off < gap) { gap = off; best = list.dataset.list; }
  }
  return best;
}

/** Marks the chip of the list in view. */
function markCurrent() {
  const current = inView();
  for (const chip of pager.querySelectorAll('.list-chip')) chip.setAttribute('aria-current', String(chip.dataset.for === current));
}

/** The pager for the board as it is drawn now. */
export function drawPager() {
  if (!held.board) return;
  if (!placed) {
    placed = true;
    canvas.addEventListener('scroll', () => requestAnimationFrame(markCurrent), { passive: true });
  }
  if (canvas.firstChild !== pager) canvas.prepend(pager);
  pager.replaceChildren(...held.board.lists.map(list => [list, list.cards.filter(shown).length]).map(([list, count]) => el('button', { type: 'button', class: 'list-chip', 'data-for': list.id,
    'aria-label': t('listPagerChip', list.name, count),
    onclick: () => canvas.querySelector(`.lists > .list[data-list="${list.id}"]`)?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) },
    el('bdi', { class: 'list-chip-name', text: list.name }), el('span', { class: 'list-chip-count', text: String(count) }))));
  markCurrent();
}
