import { boxOf, colorOf, wordsOf } from '../clean.mjs';

// A frame with a title (#5052): what lies in it goes with it (../loose.mjs `insideOf`). It keeps no list of its own.
/** @type {import('../kinds.mjs').Kind} */
export const frame = { kind: 'frame', tree: false, box: { w: 560, h: 360 }, clean: data => ({ title: wordsOf(data.title, 200), color: colorOf(data.color), ...boxOf(data) }) };
