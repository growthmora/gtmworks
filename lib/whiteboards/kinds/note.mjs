import { boxOf, colorOf, wordsOf } from '../clean.mjs';

// A sticky note (#5052): words of several lines on a square of one of the board's colours.
/** @type {import('../kinds.mjs').Kind} */
export const note = { kind: 'note', tree: false, box: { w: 180, h: 180 }, first: { color: 'yellow' }, clean: data => ({ title: wordsOf(data.title, 5000, true), color: colorOf(data.color), ...boxOf(data) }) };
