import { boxOf, idOf, wordsOf } from '../clean.mjs';

// An image (#5052): its id in the board's own folder of the install's storage (../images.mjs), and a name that says what it shows.
/** @type {import('../kinds.mjs').Kind} */
export const image = { kind: 'image', tree: false, box: { w: 320, h: 240 }, clean: data => ({ image: idOf(data.image), title: wordsOf(data.title, 300), ...boxOf(data) }) };
