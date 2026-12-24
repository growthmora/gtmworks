import { el, t } from './shared.js';

// The faces the board draws for the people and Agents on it: a person's initials, and an Agent's in its own colour, as
// gtmworks draws it (#1384, #3421).
// Two Arabic initials are kept from joining (U+200C, which shows as nothing): joined, they read as a word («لح»).
export const initials = name => { const letters = name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? ''); return letters.join(letters.every(letter => /[\u0621-\u064a]/.test(letter)) ? '\u200c' : '').toUpperCase() || '?'; };
/** A person as a list to choose from calls them: two of one name each with their username, which the store gives those alone (sharedUsername). */
export const calledApart = person => person.username ? `${person.name} \u2066@${person.username}\u2069` : person.name;
/** The classes an Agent's face takes beside `face` (#3421): its own colour; none for a person. */
export const agentClass = person => person?.agent ? ` agent agent-${person.colour ?? 'slate'}` : '';
/** An Agent's face (#1384, #3421): its initials in its own colour, as gtmworks draws it. */
export function agentFace(agent) {
  return el('span', { class: `face agent agent-${agent?.colour ?? 'slate'}`, 'aria-hidden': 'true', title: agent?.name ?? t('anAgent') }, initials(agent?.name ?? t('anAgent')));
}
/**
 * A person's face with their photo (#3420), from the Add-on's own photo route (#3514), which answers only to whoever may
 * see them on the boards: a Guest's to the people of a board they are on, a Member's to a Guest of such a board, as
 * gtmworks's Company-scoped photo route cannot. Laid over the face it is given, whose initial stays beneath it, so a photo
 * that does not load (gone, or a reader who may not see it) leaves the initial. A person with no photo, an Agent, and a
 * face of nobody's, are returned as they are.
 * @param {HTMLElement} face @param {{id?:string|null,photo?:boolean,agent?:boolean}|null|undefined} person
 */
export function withPhoto(face, person) {
  if (!person?.photo || person.agent || !person.id) return face;
  const photo = el('img', { class: 'face-photo', src: `api/people/${encodeURIComponent(person.id)}/photo`, alt: '', loading: 'lazy', decoding: 'async',
    onerror: () => { photo.remove(); face.classList.remove('has-photo'); } });
  face.classList.add('has-photo');
  face.append(photo);
  return face;
}
