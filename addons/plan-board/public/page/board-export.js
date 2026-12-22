import { boardPage, el, notice, qrCode, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { closeBoardMenu, morePanels, showPanel } from './board-menu.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board menu's Print and export panel (#1382, spec #1365 story 20): the board printed as it is, saved as JSON or as
// CSV (the Add-on makes both, routes/board-export.mjs), and its link with a QR code of it in its own panel. Anyone who
// reads the board has it: a board's Observer and a Company Viewer too.
const frameAt = boardPage.dataset.frame;
const linkOf = () => new URL(`${frameAt}/b/${boardId}`, location.origin).href;
const publicBoard = () => (held.visibility ?? held.board?.visibility) === 'public';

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
  const link = linkOf();
  const linkInput = el('input', { type: 'text', readonly: true, value: link, dir: 'ltr', id: 'board-link', 'aria-label': t('boardLink'), onfocus: event => event.target.select() });
  body.append(
    el('label', { class: 'field' }, t('boardLink'), linkInput),
    el('p', { class: 'hint', text: t('exportSaid') }),
    el('div', { class: 'menu-sep', role: 'separator' }),
    el('div', { class: 'board-menu-items' },
      el('button', { type: 'button', id: 'print-board', text: t('printBoard'), onclick: () => printBoard(close) }),
      el('a', { class: 'button', id: 'export-csv', href: `api/boards/${boardId}/export.csv`, download: '', text: t('exportCsv') }),
      el('a', { class: 'button', id: 'export-json', href: `api/boards/${boardId}/export.json`, download: '', text: t('exportJson') }),
      el('button', { type: 'button', id: 'show-board-qr', text: t('showQr'), onclick: () => showPanel('qr') })),
    el('button', { type: 'button', id: 'copy-board-link', text: t('copyLink'),
      onclick: () => navigator.clipboard?.writeText(link).then(() => notice(t('linkCopied')), () => {}) }));
}

/** The board's QR code in its own panel, as the reference draws it, with the board's visibility note and a download. */
function drawQrPanel(body) {
  body.classList.add('board-export');
  const qr = qrCode(linkOf(), 'qrCodeBoard');
  body.append(qr, el('p', { class: 'hint', text: t(publicBoard() ? 'qrSaidPublic' : 'qrSaid') }),
    el('button', { type: 'button', id: 'download-board-qr', text: t('download'), onclick: () => downloadQr(qr) }));
}

/** The QR code saved as an SVG file, as the download the reference's QR panel offers. */
function downloadQr(qr) {
  const svg = qr.querySelector('svg');
  if (!svg) return;
  const copy = svg.cloneNode(true);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', '512');
  copy.setAttribute('height', '512');
  copy.querySelector('.qr-ground')?.setAttribute('fill', '#FFFFFF');
  copy.querySelector('.qr-dark')?.setAttribute('fill', '#000000');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  const anchor = el('a', { href: url, download: 'board-qr.svg' });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The Print, export and share panel added to the board menu, and its QR code's own panel. */
export function start() {
  morePanels.push({ name: 'export', title: 'printExport', width: 304, draw: drawExportPanel,
    item: () => el('button', { type: 'button', id: 'menu-export', text: t('printExport'), onclick: () => showPanel('export') }) });
  morePanels.push({ name: 'qr', title: 'qrCodeTitle', width: 304, back: 'export', draw: drawQrPanel, item: null });
}
