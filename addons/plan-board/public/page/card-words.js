import { el, showOptions, t } from './shared.js';
import { held } from './state.js';
import { labelText } from './activity-words.js';
import { calledApart, initials } from './faces.js';
import { chip } from './front-parts.js';
import { cardWords } from '../card-words.mjs';
import { holds } from '../folded.mjs';
import { begunFirst, named } from '../meant.mjs';

// The people and labels a new card's title names (#5153): `@` offers the board's people and `#` its labels as they are
// typed in the composer, and the words that name them are taken out of the title as a card emailed into the board has
// them (../card-words.mjs), so the card is made with them on it.

/** The word each person or label picked from the list was written as: it names that one, whoever else has its name. */
const picked = new Map();
export const forgetPicked = () => picked.clear();

/** What a title names: the title without those words, and the people's and labels' ids. One that names none is as typed. */
export function namedIn(text) {
  const people = new Set(), labels = new Set();
  const rest = text.split(/\s+/).filter(word => {
    const one = picked.get(word);
    if (!one) return true;
    (word[0] === '@' ? people : labels).add(one);
    return false;
  }).join(' ');
  const said = cardWords(rest, held.board);
  for (const id of said.people) people.add(id);
  for (const id of said.labels) labels.add(id);
  return people.size || labels.size ? { name: said.name, people: [...people], labels: [...labels] } : { name: text, people: [], labels: [] };
}

/** Each title's box with its list: the one chosen in it while it is open, and how it opens again. */
const offers = new WeakMap();
/** What a title's box offers now, for the box drawn in its place as the board is drawn again (#5302); null while its list is closed. */
export const offeredIn = area => offers.get(area)?.now() ?? null;
/** The list open again under the box drawn in its place, on the one chosen in the last, or on none. */
export const offerAgain = (area, was) => offers.get(area)?.again(was);

/** The list a title's box offers under it, and the keys it takes while it is open (`key` answers whether it took one). */
export function offerNames(area) {
  const list = el('ul', { id: 'card-words', class: 'suggestions', role: 'listbox', hidden: true });
  area.setAttribute('aria-autocomplete', 'list');
  area.setAttribute('aria-controls', 'card-words');
  let offered = [], chosen = -1, from = 0, mark = '';
  const draw = () => {
    list.hidden = !offered.length;
    list.setAttribute('aria-label', t(mark === '@' ? 'boardMembers' : 'labels'));
    list.replaceChildren(...offered.map((one, at) => el('li', { id: `card-word-${at}`, role: 'option', 'aria-selected': String(at === chosen),
      onclick: () => pick(one) }, mark === '#' ? chip(one) : [el('span', { class: 'face', 'aria-hidden': 'true' }, initials(one.name)), el('bdi', { text: calledApart(one) })])));
    if (chosen < 0) area.removeAttribute('aria-activedescendant');
    else { area.setAttribute('aria-activedescendant', `card-word-${chosen}`); showOptions(list, chosen); }
  };
  const close = () => { offered = []; chosen = -1; draw(); };
  const offer = () => {
    // In the title only: the lines under it are the card's description (../titled.mjs).
    const word = /^.*?(?<!\S)([@#])(\S{0,40})$/.exec(area.value.slice(0, area.selectionStart).trimStart());
    if (!word) return close();
    const typed = word[2];
    mark = word[1];
    from = area.selectionStart - typed.length - 1;
    offered = (mark === '@' ? begunFirst(named(held.board.people, typed, (one, words) => holds(calledApart(one), words)), typed, one => one.name ?? '')
      : named(held.board.labels, typed.replace(/_/g, ' '), (one, words) => holds(labelText(one), words))).slice(0, 8);
    // Nothing is chosen for a mark alone, so Enter after "Fix #" adds the card as typed.
    chosen = typed && offered.length ? 0 : -1;
    draw();
  };
  const pick = one => {
    const word = mark === '@' ? `@${(one.username ?? one.name).replace(/\s+/g, '')}` : `#${labelText(one).replace(/\s+/g, '_')}`;
    picked.set(word, one.id);
    area.setRangeText(`${word} `, from, area.selectionStart, 'end');
    area.dispatchEvent(new Event('input'));
    area.focus();
  };
  offers.set(area, {
    now: () => offered.length ? { chosen: offered[chosen]?.id ?? null } : null,
    again: was => {
      offer();
      const at = offered.findIndex(one => one.id === was.chosen);
      if (at >= 0 || was.chosen === null) { chosen = at; draw(); }
    },
  });
  area.addEventListener('input', offer);
  area.addEventListener('blur', close);
  const key = event => {
    if (!offered.length || event.isComposing) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) chosen = (chosen + step + offered.length + (chosen < 0 && step < 0 ? 1 : 0)) % offered.length;
    else if (event.key === 'Escape') offered = [];
    else if ((event.key === 'Enter' || event.key === 'Tab') && chosen >= 0) {
      // A word typed whole names its person or label already: Enter adds the card, one press fewer. Not once the arrows
      // chose another: a first name (#5456) names one person while others are offered under it.
      const word = area.value.slice(from, area.selectionStart), said = namedIn(word);
      if (event.key === 'Enter' && !chosen && said.people.length + said.labels.length) return false;
      event.preventDefault();
      pick(offered[chosen]);
      return true;
    } else return false;
    event.preventDefault();
    draw();
    return true;
  };
  return { list, key };
}
