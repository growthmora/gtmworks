// `:shortcode:` in the box (#1468, A17; Hermes Desktop: composer/hooks/use-emoji-completions.ts). The shortcodes are
// emojibase's, the set Hermes Desktop ships (emojibase-data, pinned to Hermes's version), so a code that works there
// works here. The box turns one into its emoji the moment its closing colon is typed.

// A shortcode just completed before the caret: its opening colon starts the message or follows anything but a letter, a
// digit or a colon, so a time (10:30:45), a ratio (a:b:) or a link's scheme is left alone; it holds letters, digits,
// "_", "+" and "-" and nothing else. Its code folds only case, as emojibase's are lower case.
/** @param {string} value @param {number} caret @returns {{start:number,end:number,code:string}|null} */
export function completedShortcode(value, caret) {
 const before = String(value ?? '').slice(0, caret);
 const match = before.match(/(?:^|[^\p{L}\p{N}:])(:([a-z0-9_+-]+):)$/iu);
 return match ? { start: caret - match[1].length, end: caret, code: match[2].toLowerCase() } : null;
}

// emojibase's shortcodes file, by hexcode, read into each code's emoji. A lone code point below the pictographs (❤, ☺)
// draws as text unless the emoji form follows it, so it is added, as emojibase's own emoji field has it.
/** @param {Record<string,string|string[]>} shortcodes @returns {Map<string,string>} */
export function emojiTableOf(shortcodes) {
 const table = new Map();
 for (const [hexcode, codes] of Object.entries(shortcodes)) {
  const points = hexcode.split('-').map(hex => parseInt(hex, 16));
  const emoji = String.fromCodePoint(...points) + (points.length === 1 && points[0] < 0x1f000 ? '️' : '');
  for (const code of Array.isArray(codes) ? codes : [codes]) if (!table.has(code)) table.set(code, emoji);
 }
 return table;
}
