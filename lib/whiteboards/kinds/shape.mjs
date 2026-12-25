import { boxOf, colorOf, wordsOf } from '../clean.mjs';

/** The shapes there are, in the order they are offered. */
export const shapes = /** @type {string[]} */ (['rectangle', 'rounded', 'circle', 'diamond']);
// A shape with words in it (#5052).
/** @type {import('../kinds.mjs').Kind} */
export const shape = { kind: 'shape', tree: false, box: { w: 180, h: 110 }, first: { color: 'blue', shape: 'rounded' }, clean: data => ({ title: wordsOf(data.title, 5000, true), color: colorOf(data.color), shape: shapes.includes(data.shape) ? data.shape : shapes[0], ...boxOf(data) }) };
