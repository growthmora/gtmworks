import { readOrder } from './read-order.js';
import { api, el, notice, say, t, tn } from './shared.js';
import { reading, region } from './settled.js';

// The boards home's and the workspace's own states on the page (#2458; the server draws them, ../../workspace-pages.mjs):
// Most popular templates' category and its Close, undone at once or from the gallery; the dates in the person's own
// time; the workspace's Export, saved as a file and added to its list; and Create Workspace's popover, for the install owner.

// Most popular templates: a category chosen shows its templates alone; all of them with none chosen.
const categoryFilter = /** @type {HTMLSelectElement|null} */ (document.getElementById('template-category-filter'));
categoryFilter?.addEventListener('change', () => {
  // With none chosen the row shows its first four (work-home.css), as the layout draws it.
  document.querySelector('#templates .tpl-grid')?.toggleAttribute('data-filtered', Boolean(categoryFilter.value));
  for (const tile of document.querySelectorAll('#templates .tpl-tile')) {
    /** @type {HTMLElement} */ (tile).hidden = Boolean(categoryFilter.value) && tile.getAttribute('data-category') !== categoryFilter.value;
  }
});
/** Most popular templates put away, or shown again: the person's own choice. @param {boolean} dismissed */
const dismissTemplates = dismissed => api('PUT', 'me/templates-dismissed', { dismissed });
const templates = document.getElementById('templates');
document.getElementById('templates-dismiss')?.addEventListener('click', async () => {
  if (!templates) return;
  try { await dismissTemplates(true); } catch { notice(t('saveFailed')); return; }
  // Put away at once, with Undo in its place; the gallery shows it again later.
  const undo = el('button', { type: 'button', class: 'btn', id: 'templates-undo', text: t('undo'), onclick: async () => {
    try { await dismissTemplates(false); location.reload(); } catch { notice(t('saveFailed')); }
  } });
  const hidden = el('p', { class: 'note templates-hidden', id: 'templates-hidden', role: 'status' }, el('span', { text: t('templatesHiddenSaid') }), ' ', undo);
  templates.replaceWith(hidden);
  undo.focus();
});
document.getElementById('templates-show')?.addEventListener('click', async () => {
  try { await dismissTemplates(false); location.reload(); } catch { notice(t('saveFailed')); }
});

// A date the server wrote is written again in the person's own time.
const language = 'en-US';
/** @param {Element} time */
function localTime(time) {
  const at = new Date(time.getAttribute('datetime') ?? '');
  if (Number.isNaN(at.getTime())) return;
  time.textContent = time.getAttribute('data-local') === 'date'
    ? at.toLocaleDateString(language, { day: 'numeric', month: 'short', ...at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' } })
    : at.toLocaleString(language, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
document.querySelectorAll('time[data-local]').forEach(localTime);

// The workspace's Export: the file the API writes, saved under the name it gives; then the list read again.
const exportsList = document.getElementById('exports');
// The past exports are busy while they are read again (#2890).
region('exports', () => exportsList);
for (const button of document.querySelectorAll('[data-format]')) {
  button.addEventListener('click', async () => {
    // With Include attachments, the JSON comes as a ZIP archive holding it and every attached file (#3704).
    const files = /** @type {HTMLInputElement|null} */ (document.getElementById('export-attachments'))?.checked;
    const format = button.getAttribute('data-format') === 'json' && files ? 'zip' : button.getAttribute('data-format');
    /** @type {HTMLButtonElement} */ (button).disabled = true;
    say(t('exportMaking'));
    try {
      const answer = await fetch(new URL(`api/workspace/export.${format}`, document.baseURI), { credentials: 'same-origin' });
      if (!answer.ok) throw new Error(String(answer.status));
      const named = /filename\*=UTF-8''([^;]+)/.exec(answer.headers.get('content-disposition') ?? '');
      const name = named ? decodeURIComponent(named[1]) : `workspace.${format}`;
      const link = el('a', { href: URL.createObjectURL(await answer.blob()), download: name, hidden: true });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      say(t('exportReady', name));
    } catch { notice(t('exportFailed')); return; }
    finally { /** @type {HTMLButtonElement} */ (button).disabled = false; }
    // The file is saved: a list that cannot be read again keeps the one shown, and the export still says it is ready.
    await drawExports().catch(() => {});
  });
}
/** The past exports, the newest first, drawn again after one is made. */
const exportReads = readOrder();
const drawExports = () => reading('exports', async () => {
  if (!exportsList) return;
  const taken = await exportReads.take(() => api('GET', 'workspace/exports'));
  if (!taken) return;
  const exports = taken.answer;
  exportsList.replaceChildren(...exports.map((/** @type {any} */ one) => {
    const time = el('time', { datetime: one.madeAt, 'data-local': 'datetime', text: one.madeAt });
    localTime(time);
    return el('li', { class: 'od-row' }, el('span', { text: tn(one.boards, 'exportRow', one.format.toUpperCase(), String(one.boards), one.by || t('someone')) }), ' ', time);
  }));
  const none = document.getElementById('no-exports');
  if (none) none.hidden = exports.length > 0;
});

// Create Workspace's popover, beside its button in the left navigation.
const createWs = document.getElementById('create-workspace');
const createWsPop = document.getElementById('create-workspace-pop');
/** @param {boolean} open */
function showCreateWs(open) {
  if (!createWs || !createWsPop) return;
  createWsPop.hidden = !open;
  createWs.setAttribute('aria-expanded', String(open));
  if (!open) { createWs.focus(); return; }
  const at = createWs.getBoundingClientRect(), width = createWsPop.getBoundingClientRect().width || 304;
  const left = at.left;
  createWsPop.style.left = `${Math.round(Math.max(8, Math.min(left, window.innerWidth - width - 8)))}px`;
  createWsPop.style.top = `${Math.round(at.bottom + 8)}px`;
  document.getElementById('create-workspace-close')?.focus();
}
createWs?.addEventListener('click', () => showCreateWs(createWsPop?.hidden ?? false));
document.getElementById('create-workspace-close')?.addEventListener('click', () => showCreateWs(false));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && createWsPop && !createWsPop.hidden) { event.preventDefault(); showCreateWs(false); } });
