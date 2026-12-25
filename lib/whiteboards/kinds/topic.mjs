import { colorOf, linkOf, wordsOf } from '../clean.mjs';
import { joinOf } from '../joins.mjs';

// A node of the mind map (#5050): its title, a longer note, a link and a colour. `hue` is the colour a main branch was
// given when it was made, `color` one a person chose, `side` the side of the central topic it grows on, `folded` whether
// its branch is hidden, `join` the Task or Plan card it became (#5053, ../joins.mjs),
// `past` the one it was last joined to before a person unjoined it, so a Task made of it again is a new one (#5149, ../tasks.mjs).
/** @type {import('../kinds.mjs').Kind} */
export const topic = {
 kind: 'topic',
 tree: true,
 clean: data => ({
  title: wordsOf(data.title, 500), note: wordsOf(data.note, 10000, true), link: linkOf(data.link),
  color: colorOf(data.color), hue: colorOf(data.hue),
  side: data.side === 'left' || data.side === 'right' ? data.side : null, folded: data.folded === true ? true : null, join: joinOf(data.join), past: joinOf(data.past),
 }),
};
