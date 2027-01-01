import { el, notice, t } from './shared.js';
import { boardId, write } from './board.js';
import { closed, morePanels, showPanel } from './board-menu.js';
import { drawShownView } from './lists.js';
import { pickAndSave } from './pick-save.js';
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

const choice = pickAndSave({ id: 'schedule-list', label: 'scheduleList', none: 'scheduleNone', saved: 'scheduleSaved', options: () => held.board.lists, named: () => scheduleList()?.id ?? '',
  async save(list) {
    const made = await write('PUT', `boards/${boardId}/schedule-list`, { list }, { usable: answer => 'schedule' in answer });
    if (made && held.board?.content) held.board.content.schedule = made.schedule;
    if (!made) notice(t('saveFailed'));
    drawShownView();
    return made ? null : t('saveFailed');
  } });
export const start = () => {
  morePanels.push({ name: 'schedule', title: 'scheduleList', open: choice.open, live: choice.live, draw: body => { body.append(el('p', { class: 'note', text: t('scheduleSaid') })); choice.draw(body); },
    item: () => namesSchedule() ? el('button', { type: 'button', id: 'menu-schedule', text: t('scheduleList'), onclick: () => showPanel('schedule') }) : null });
};
