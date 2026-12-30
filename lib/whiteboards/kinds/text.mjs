import { boxOf, colorOf, wordsOf } from '../clean.mjs';

// Plain words on the board (#5052), as tall as they are.
/** @type {import('../kinds.mjs').Kind} */
export const text = { kind: 'text', tree: false, box: { w: 240, h: 32 }, clean: data => ({ title: wordsOf(data.title, 5000, true), color: colorOf(data.color), ...boxOf(data) }) };
