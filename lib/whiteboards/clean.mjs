import { isUuid } from '../uuid.mjs';
import { colors } from './colors.mjs';

// What a thing on a whiteboard may hold, cleaned the same way for every kind that holds it (#5050).

/** Words of more than one line with their line ends as one kind and no control characters. @param {string} value */
export const plainLines = value => value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');
/** A person's words: no control characters, one line unless `lines`, at most `most` letters; null for none. @param {unknown} value @param {number} most */
export function wordsOf(value, most, lines = false) {
 if (typeof value !== 'string') return null;
 const kept = lines ? plainLines(value) : value.replace(/[\u0000-\u001f\u007f]+/g, ' ');
 return [...(lines ? kept.replace(/^\n+|\s+$/g, '') : kept.replace(/ {2,}/g, ' ').trim())].slice(0, most).join('') || null;
}

/** A web address, http or https alone; `example.com/page` gets https. Null for anything else. @param {unknown} value */
export function linkOf(value) {
 if (typeof value !== 'string' || !value.trim()) return null;
 const written = value.trim();
 const whole = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(written) ? written : `https://${written}`;
 let url; try { url = new URL(whole); } catch { return null; }
 return /^https?:$/.test(url.protocol) && (url.hostname.includes('.') || url.hostname === 'localhost') && url.href.length <= 2048 ? url.href : null;
}

/** One of the board's colours. @param {unknown} value */
export const colorOf = value => typeof value === 'string' && colors.includes(value) ? value : null;
/** Another thing's id. @param {unknown} value */
export const idOf = value => typeof value === 'string' && isUuid(value) ? value.toLowerCase() : null;
/** How small and how large a thing placed anywhere may be. */
const span = { least: 24, most: 20000 };
const length = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(span.most, Math.max(span.least, value))) : null;
/** The size of a thing placed anywhere. @param {Record<string,any>} data @returns {{w:number|null,h:number|null}} */
export const boxOf = data => ({ w: length(data.w), h: length(data.h) });
