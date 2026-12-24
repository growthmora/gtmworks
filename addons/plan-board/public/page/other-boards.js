import { readOrder } from './read-order.js';
import { api, el } from './shared.js';
import { held } from './state.js';

// The Company's other boards a card or a list may go to, for the panels that move or copy one (card.js, list-menu.js): those
// the person may change (a Member or Admin of it; one they only read or observe would refuse it, #1642), added to the
// panel's select as they are read.
/**
 * @param {HTMLSelectElement} boardSelect
 * @returns {(id: string) => Promise<{ id: string, name: string, lists: any[] } | null>} reads the board chosen, with its lists; null when another was chosen meanwhile
 */
export function otherBoards(boardSelect) {
  readOrder().ask(() => api('GET', 'boards'), boards => {
    for (const one of boards) if (one.id !== held.board.id && (one.role === 'admin' || one.role === 'member')) boardSelect.append(el('option', { value: one.id, dir: 'auto', text: one.name }));
  });
  const chosen = readOrder();
  return async id => {
    const taken = await chosen.take(() => api('GET', `boards/${id}`), { anew: true });
    return taken && { id, name: taken.answer.name, lists: taken.answer.lists };
  };
}
