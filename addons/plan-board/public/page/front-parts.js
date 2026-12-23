import { colourOf, colourWords, el, locale, t } from './shared.js';
import { labelText } from './activity-words.js';

// A Plan card's parts as its front draws them (#1378, #1395): a label's chip and the card's dates in their state. A board
// (card.js, lists.js) and My cards (me.js) draw them alike; they read nothing of a board's page.
/** A label as a chip: its colour, its pattern in colour-blind mode, and its name or, for a screen reader, its colour's. */
export function chip(label, extra = {}) {
  const colour = colourOf(label.colour);
  return el('span', { class: `chip label pattern-${colour.hue}`, dir: 'auto', style: `--label: ${colour.value}; --ink: ${colour.ink}`, title: labelText(label), ...extra }, label.name || el('span', { class: 'visually-hidden', text: colourWords(label.colour) }));
}
/** A date as a card front says it: its day and month, and its year when it is not this one. */
const short = iso => { const at = new Date(iso); return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).format(at); };
/** A card's dates' state now: `done`, `overdue`, `soon` (due within a day), `due`, or `start` with no due date. @param {{due?:string|null,complete?:boolean}} card */
export const dueState = card => {
  const now = Date.now(), due = card.due ? Date.parse(card.due) : null;
  return card.complete ? 'done' : due === null ? 'start' : due < now ? 'overdue' : due - now < 86400000 ? 'soon' : 'due';
};
/**
 * A card's dates on its front (#1378): its start and due date, or the one it has, coloured by its state: complete,
 * overdue, due within a day, or none of those. Read out with its state.
 */
export function datesBadge(card) {
  if (!card.start && !card.due) return null;
  const state = dueState(card);
  const text = card.start && card.due ? t('datesFromTo', short(card.start), short(card.due)) : card.due ? short(card.due) : t('startsOn', short(card.start));
  const said = { start: text, done: t('dueDone', text), overdue: t('dueOverdue', text), soon: t('dueSoon', text), due: t('dueOn', text) }[state];
  return el('span', { class: `badge dates-badge ${state}`, 'data-state': state, role: 'img', 'aria-label': said, title: said },
    el('span', { class: 'clock', 'aria-hidden': 'true' }), el('span', { 'aria-hidden': 'true', text }));
}
