// @ts-check
import { fill } from './frame/fill.js';
import words from './words.en.json' with { type: 'json' };

export { words };
/** The program's words, with what they name put in. @param {keyof typeof words} key @param {...string} named */
export const say = (key, ...named) => fill(words[key], named);
