import { el, t } from './shared.js';

// The faces the board draws for the people and Agents on it: a person's initials, and an Agent's in its own colour, as
// gtmworks draws it (#1384, #3421).
export const initials = name => [...name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? '')].join('').toUpperCase() || '?';
/** The classes an Agent's face takes beside `face` (#3421): its own colour; none for a person. */
export const agentClass = person => person?.agent ? ` agent agent-${person.colour ?? 'slate'}` : '';
/** An Agent's face (#1384, #3421): its initials in its own colour, as gtmworks draws it. */
export function agentFace(agent) {
  return el('span', { class: `face agent agent-${agent?.colour ?? 'slate'}`, 'aria-hidden': 'true', title: agent?.name ?? t('anAgent') }, initials(agent?.name ?? t('anAgent')));
}
