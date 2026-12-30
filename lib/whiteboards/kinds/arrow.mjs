import { colorOf, idOf, wordsOf } from '../clean.mjs';

// An arrow from one thing to another (#5052), a node of the mind map or a thing placed anywhere, with a label if it has one. It
// has no place of its own, and goes when either end does (public.whiteboard_apply, ../doc.mjs `play`).
/** @type {import('../kinds.mjs').Kind} */
export const arrow = { kind: 'arrow', tree: false, clean: data => ({ from: idOf(data.from), to: idOf(data.to), title: wordsOf(data.title, 200), color: colorOf(data.color) }) };
