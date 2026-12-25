// What a thing on a whiteboard may hold, cleaned the same way for every kind that holds it (#5050).

/** A person's words: no control characters, one line unless `lines`, at most `most` letters; null for none. @param {unknown} value @param {number} most */
export function wordsOf(value, most, lines = false) {
 if (typeof value !== 'string') return null;
 const kept = value.replace(/\r\n?/g, '\n').replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]+/g, ' ');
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
