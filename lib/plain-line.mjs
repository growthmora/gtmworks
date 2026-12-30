// Words as one plain line, for a name, a row or a card: pure, so the browser and the server read them alike.
/** @param {unknown} text */
export const lineOf=text=>typeof text==='string'?text.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').replace(/\s+/g,' ').trim():'';
// A reply's own marks (a heading, a list, bold, a link, a code fence, a handed file's `MEDIA:` line, ADR 0028) are how it is
// drawn, not what it says.
/** @param {unknown} text */
export const plainLine=text=>typeof text!=='string'?'':lineOf(text.replace(/^\s*MEDIA:.*$/gm,' ').replace(/^\s*(?:```.*|#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+|[-*_]{3,}\s*$|\|?[\s:|-]+\|[\s:|-]*$)/gm,' ')
 .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g,'$1').replace(/\*\*|__|~~|`/g,'').replace(/(^|[\s(])[*_](?=\S)|(?<=\S)[*_](?=[\s).,:;!?؟]|$)/g,'$1').replace(/\s*\|\s*/g,' '));
