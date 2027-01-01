import { sectionAsks } from '../device-section-asks.mjs';

export const kanbanBoard = /** @type {const} */ ({
 kanban: { path: 'work/kanban', asks: ['card', 'board'] },
 'new-task': { path: 'work/new', asks: ['card', 'board'] },
 // Work itself is no screen: its read says which board it opens.
 section: { path: 'work', asks: sectionAsks, given: { path: 'work' } },
});
