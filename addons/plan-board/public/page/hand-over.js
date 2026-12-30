import { inWork, notice, t } from './shared.js';

// Hand to an Agent (#5150): the open card's menu and the quick editor open gtmworks's own window for it (app/hand-over.tsx),
// which is drawn in the page around this one. Offered inside that page to whoever's Role there writes: a Viewer, a Guest and
// a visitor hand nothing over.
export const handsOver = inWork && document.body.dataset.makesBoards === 'true';
/** Opens the window with the card's name and description, as they are drawn here; the page says when it has no window. */
export function handCard(card) {
  const detail = { card: card.id, name: card.name ?? '', words: [card.name, card.description?.trim()].filter(Boolean).join('\n\n') };
  if (parent.dispatchEvent(new parent.CustomEvent('planboard:hand', { detail, cancelable: true }))) notice(t('handOverNone'));
}
