import { readOrder } from './read-order.js';
import { api, cutShort, el, failedWith, t } from './shared.js';
import { boardId } from './board.js';
import { drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { visiting } from './who.js';
import { held } from './state.js';

/** When this area is read: its panel is in the board menu as it is read, after the collections' (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['collections'] };

// The calendar link (#1383, spec #1365 story 24), from the board menu: the person's own link to this board, which adds
// its cards and checklist items with a due date to their calendar. They make it, copy it, regenerate it (the old one
// stops at once) and switch it off. The feed itself is the Add-on's (../../routes/calendar.mjs).
/** The person's link as the API answers it (its path under the Add-on's address), null for none, undefined until read. */
let link;
const address = path => new URL(path, document.baseURI).href;

/** Whether a change is on its way: one at a time; its answer is newer than any read asked before it. */
let changing = false;
const linkReads = readOrder();
async function readLink() {
  if (changing) return;
  link = undefined;
  try { const taken = await linkReads.take(() => api('GET', `boards/${boardId}/calendar`)); if (!taken) return; link = taken.answer.link; } catch { held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'calendar') drawBoardMenu();
}
/** The link made (again, under a new address) or switched off. */
async function change(method, said) {
  if (changing) return;
  changing = true;
  linkReads.fence();
  held.menuSaid = '';
  drawBoardMenu();
  try {
    const made = await api(method, `boards/${boardId}/calendar`);
    held.menuSaid = said;
    // Saved with its answer cut (#3618): the link is read back as the store holds it; unread, it is said saved.
    if (!cutShort(made)) link = made.link;
    else link = await linkReads.take(() => api('GET', `boards/${boardId}/calendar`)).then(taken => taken?.answer.link, () => { held.menuSaid = t('changeCutShort'); return undefined; });
  } catch (error) { held.menuSaid = failedWith(error); }
  changing = false;
  drawBoardMenu();
  document.getElementById(link ? 'calendar-url' : 'make-calendar-link')?.focus();
}
function drawCalendar(body) {
  if (!held.board?.features?.calendarSync) { body.append(el('p', { class: 'note', text: t('calendarSyncOff') })); return; }
  body.append(el('p', { class: 'note', text: t('calendarSaid') }));
  if (link === undefined) { body.append(el('p', { class: 'empty', text: '…' })); return; }
  if (!link) {
    body.append(el('button', { type: 'button', class: 'primary', id: 'make-calendar-link', disabled: changing, text: t('makeCalendarLink'), onclick: () => change('POST', '') }));
    return;
  }
  const url = el('input', { type: 'text', id: 'calendar-url', class: 'calendar-url', readonly: true, dir: 'ltr', value: address(link), 'aria-label': t('yourCalendarLink') });
  url.addEventListener('focus', () => url.select());
  body.append(el('label', { for: 'calendar-url', text: t('yourCalendarLink') }), url,
    el('div', { class: 'row' },
      el('button', { type: 'button', id: 'copy-calendar-link', text: t('copyLink'), onclick: async () => {
        try { await navigator.clipboard.writeText(address(link)); held.menuSaid = t('linkCopied'); } catch { url.select(); }
        drawBoardMenu();
      } }),
      el('button', { type: 'button', id: 'regenerate-calendar-link', disabled: changing, text: t('regenerateCalendarLink'), onclick: () => change('POST', t('calendarRegenerated')) }),
      el('button', { type: 'button', class: 'danger', id: 'switch-off-calendar-link', disabled: changing, text: t('switchOffCalendar'), onclick: () => change('DELETE', t('calendarSwitchedOff')) })));
}

morePanels.push({
  name: 'calendar', title: 'calendarLink', draw: drawCalendar, open: readLink,
  // Anyone signed in who reads the board has their own; a visitor has no calendar of it.
  // Offered nowhere while the board has Calendar sync off (#1386).
  item: () => visiting || !held.board?.features?.calendarSync ? null : el('button', { type: 'button', id: 'menu-calendar', text: t('calendarLink'), onclick: () => showPanel('calendar') }),
});
