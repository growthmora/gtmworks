import { el, notice, t } from './shared.js';
import { boardId, write } from './board.js';
import { closed, drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { drawShownView } from './lists.js';
import { held } from './state.js';
import { isAdmin } from './who.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// The board's schedule list (#5556, store/focus.mjs), as Focus and the Calendar read it: one of the board's open lists,
// found by its id, so renamed or moved it is the same one, and archived or never named there is none. An Admin names it in
// the board menu's own panel, here.
export const scheduleList = () => held.board?.lists.find(list => list.id === held.board.content?.schedule) ?? null;
/** The schedule's own cards: those with a due date and not complete, the nearest first, and those with none. */
export function scheduled() {
  const cards = (scheduleList()?.cards ?? []).filter(card => !card.mirrorOf);
  return { dated: cards.filter(card => card.due && !card.complete).sort((one, other) => Date.parse(one.due) - Date.parse(other.due)), undated: cards.filter(card => !card.due) };
}
/** Whether the person may name the schedule list. */
export const namesSchedule = () => isAdmin && !closed && Boolean(held.board?.content);

let saving = false;
/** The list picked in the panel and not yet saved, kept over its redraws: a closed select changes with each arrow press (#5891); null while none is. @type {string|null} */
let picked = null;
/** The schedule list the panel was last drawn with: one named elsewhere meanwhile draws it again, as does a picked list that is gone, and no other change does, so a select held open stays open. */
let drawnWith = '';
const named = () => scheduleList()?.id ?? '';
const pickGone = () => Boolean(picked) && !held.board.lists.some(list => list.id === picked);
async function choose(list) {
  saving = true;
  held.menuSaid = '';
  drawBoardMenu();
  const made = await write('PUT', `boards/${boardId}/schedule-list`, { list: list || null }, { usable: answer => 'schedule' in answer });
  if (made && held.board?.content) held.board.content.schedule = made.schedule;
  held.menuSaid = made ? t('scheduleSaved') : t('saveFailed');
  if (made) picked = null; else notice(t('saveFailed'));
  saving = false;
  drawShownView();
  drawBoardMenu();
  document.getElementById('schedule-list')?.focus();
}
function drawPanel(body) {
  drawnWith = named();
  if (picked === drawnWith || pickGone()) picked = null;
  const shown = picked ?? drawnWith;
  const select = el('select', { id: 'schedule-list', disabled: saving, onchange: () => { picked = select.value === named() ? null : select.value; save.disabled = picked === null; } },
    el('option', { value: '', selected: !shown, text: t('scheduleNone') }), held.board.lists.map(list => el('option', { value: list.id, selected: list.id === shown, dir: 'auto', text: list.name })));
  const save = el('button', { type: 'button', class: 'primary', id: 'save-schedule-list', disabled: saving || picked === null, text: t('save'), onclick: () => choose(select.value) });
  body.append(el('p', { class: 'note', text: t('scheduleSaid') }), el('label', { for: 'schedule-list', text: t('scheduleList') }), el('div', { class: 'row' }, select, save));
}
export const start = () => {
  morePanels.push({ name: 'schedule', title: 'scheduleList', draw: drawPanel, open: () => { picked = null; }, live: () => !saving && (drawnWith !== named() || pickGone()),
    item: () => namesSchedule() ? el('button', { type: 'button', id: 'menu-schedule', text: t('scheduleList'), onclick: () => showPanel('schedule') }) : null });
};
