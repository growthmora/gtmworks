import { boardPage, el, qrCode, say, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { closeBoardMenu, morePanels, showPanel } from './board-menu.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board menu's Print and export panel (#1382, spec #1365 story 20): the board printed as it is, saved as JSON or as
// CSV (the Add-on makes both, routes/board-export.mjs), and its link with a QR code of it. Anyone who reads the board
// has it: a board's Observer and a Company Viewer too.
const frameAt = boardPage.dataset.frame;

/**
 * The board printed: the menu closed first, so the page prints the board's lists and Plan cards alone (backgrounds.css),
 * until the browser says printing is over. A card printed from its Share takes the page back first (card-popovers.js).
 */
function printBoard(close) {
  close();
  document.body.classList.add('printing-board');
  const done = () => { document.body.classList.remove('printing-board'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

/** The panel. @param {HTMLElement} body */
function drawExportPanel(body) {
  const close = closeBoardMenu;
  body.classList.add('board-export');
  const link = new URL(`${frameAt}/b/${boardId}`, location.origin).href;
  const linkInput = el('input', { type: 'text', readonly: true, value: link, dir: 'ltr', id: 'board-link', 'aria-label': t('boardLink'), onfocus: event => event.target.select() });
  body.append(
    el('div', { class: 'board-menu-items' },
      el('button', { type: 'button', id: 'print-board', text: t('printBoard'), onclick: () => printBoard(close) }),
      el('a', { class: 'button', id: 'export-json', href: `api/boards/${boardId}/export.json`, download: '', text: t('exportJson') }),
      el('a', { class: 'button', id: 'export-csv', href: `api/boards/${boardId}/export.csv`, download: '', text: t('exportCsv') })),
    el('p', { class: 'hint', text: t('exportSaid') }),
    el('label', { class: 'field' }, t('boardLink'), linkInput),
    el('button', { type: 'button', id: 'copy-board-link', text: t('copyLink'),
      onclick: () => navigator.clipboard?.writeText(link).then(() => say(t('linkCopied')), () => {}) }),
    qrCode(link, 'qrCodeBoard'),
    el('p', { class: 'hint', text: t((held.visibility ?? held.board?.visibility) === 'public' ? 'qrSaidPublic' : 'qrSaid') }));
}

/** The Print, export and share panel added to the board menu. */
export function start() {
  morePanels.push({ name: 'export', title: 'printExport', width: 304, draw: drawExportPanel,
    item: () => el('button', { type: 'button', id: 'menu-export', text: t('printExport'), onclick: () => showPanel('export') }) });
}
