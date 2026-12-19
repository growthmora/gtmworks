import { api, el, t } from './shared.js';
import { boardId } from './board.js';
import { initials, personOf } from './card.js';
import { withPhoto } from './faces.js';
import { roleWord } from './activity-words.js';
import { isAdmin } from './who.js';
import { people, readPeople, refusal } from './sharing.js';
import { placePopover } from './popover-place.js';

// A face of the board's head opens its person's card (#3702, TRELLO-GAPS a/board, design-reference-layout's member card):
// their face and name, their role on this board, View profile (gtmworks's Settings › Members, where a Company's people
// are), and for a board Admin, or a Member the board lets add members, Remove from board. The store keeps its own rules
// (store/members.mjs): a refused removal is said in the card.
const card = el('div', { class: 'face-card', id: 'face-card', role: 'dialog', 'aria-labelledby': 'face-card-name', hidden: true });
let shownFor = null, opener = null, said = '';

function draw() {
  if (!shownFor) return;
  const person = personOf(shownFor);
  const member = people?.members.find(one => one.id === shownFor);
  const mine = people?.you.id === shownFor;
  const removes = !mine && member && (isAdmin || (people?.you.mayAdd && member.role !== 'admin'));
  card.replaceChildren(
    el('div', { class: 'face-card-head' }, withPhoto(el('span', { class: 'face large', 'aria-hidden': 'true', text: initials(person.name) }), person),
      el('div', { class: 'face-card-who' }, el('h2', { id: 'face-card-name' }, el('bdi', { text: person.name })),
        el('p', { class: 'note', text: member ? t('faceCardRole', roleWord(member.role)) : people ? '' : '…' }))),
    el('a', { class: 'face-card-action', href: new URL('../../settings?section=members', document.baseURI).href, target: '_top', text: t('viewProfile') }),
    removes ? el('button', { type: 'button', class: 'face-card-action danger', text: t('removeFromBoard'), 'aria-label': t('removeMember', person.name), onclick: () => remove(member) }) : '',
    said ? el('p', { class: 'note', role: 'status', text: said }) : '');
  if (opener) placePopover(card, opener);
}
async function remove(member) {
  said = '';
  try { await api('DELETE', `boards/${boardId}/members/${member.id}`); await readPeople(); closeFaceCard(true); }
  catch (error) { said = refusal(error); draw(); }
}
/** The card of `person`, under the face `from` that opened it; pressed again, it closes. */
export function openFaceCard(person, from) {
  if (shownFor === person && !card.hidden) { closeFaceCard(true); return; }
  shownFor = person; opener = from; said = '';
  if (!card.isConnected) document.body.append(card);
  card.hidden = false;
  from.setAttribute('aria-expanded', 'true');
  draw();
  card.querySelector('a, button')?.focus();
  if (!people) readPeople().then(draw);
}
export function closeFaceCard(focus = false) {
  if (card.hidden) return;
  card.hidden = true;
  opener?.setAttribute('aria-expanded', 'false');
  if (focus && opener?.isConnected) opener.focus();
  shownFor = null;
}
document.addEventListener('pointerdown', event => { if (!card.hidden && !event.target.closest('.face-card, #board-members')) closeFaceCard(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !card.hidden) { event.preventDefault(); closeFaceCard(true); } });
