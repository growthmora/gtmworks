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
/**
 * A person's face with their photo (#3420), from gtmworks's photo route, which answers only to whoever may see them: laid
 * over the face it is given, whose initial stays beneath it, so a photo that does not load (gone, or a reader who may not
 * see it) leaves the initial. A person with no photo, an Agent, and a face of nobody's, are returned as they are.
 * @param {HTMLElement} face @param {{id?:string|null,photo?:boolean,agent?:boolean}|null|undefined} person
 */
export function withPhoto(face, person) {
  if (!person?.photo || person.agent || !person.id) return face;
  const photo = el('img', { class: 'face-photo', src: `/api/profile/photo/${encodeURIComponent(person.id)}`, alt: '', loading: 'lazy', decoding: 'async',
    onerror: () => { photo.remove(); face.classList.remove('has-photo'); } });
  face.classList.add('has-photo');
  face.append(photo);
  return face;
}
