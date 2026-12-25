import { colors } from '../colors.mjs';
import { linkOf, wordsOf } from '../clean.mjs';

// A node of the mind map (#5050): its title, a longer note, a link and a colour. `hue` is the colour a main branch was
// given when it was made, `color` one a person chose, `side` the side of the central topic it grows on, `folded` whether
// its branch is hidden.
/** @type {import('../kinds.mjs').Kind} */
export const topic = {
 kind: 'topic',
 tree: true,
 clean: data => ({
  title: wordsOf(data.title, 500), note: wordsOf(data.note, 10000, true), link: linkOf(data.link),
  color: colors.includes(data.color) ? data.color : null, hue: colors.includes(data.hue) ? data.hue : null,
  side: data.side === 'left' || data.side === 'right' ? data.side : null, folded: data.folded === true ? true : null,
 }),
};
