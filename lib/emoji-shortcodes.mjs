// `:shortcode:` in the box (#1468, A17; Hermes Desktop: composer/hooks/use-emoji-completions.ts). The shortcodes are
// emojibase's, the set Hermes Desktop ships (emojibase-data, pinned to Hermes's version), so a code that works there
// works here. The box turns one into its emoji the moment its closing colon is typed.

// A shortcode just completed before the caret: its opening colon starts the message or follows anything but a letter, a
// mark (an Arabic vowel sign is part of its word), a digit or a colon, so a time (10:30:45), a ratio (a:b:) or a link's
// scheme is left alone; it holds letters, digits, "_", "+" and "-" and nothing else. Its code folds only case, as
// emojibase's are lower case.
/** @param {string} value @param {number} caret @returns {{start:number,end:number,code:string}|null} */
export function completedShortcode(value, caret) {
 const before = String(value ?? '').slice(0, caret);
 const match = before.match(/(?:^|[^\p{L}\p{M}\p{N}:])(:([a-z0-9_+-]+):)$/iu);
 return match ? { start: caret - match[1].length, end: caret, code: match[2].toLowerCase() } : null;
}

// emojibase's shortcodes file, by hexcode, read into each code's emoji. A lone code point that Unicode draws as text by
// default (❤, 🕳, ©: no Emoji_Presentation) is given its emoji form (U+FE0F) after it, so it draws as an emoji, as it
// does in Hermes Desktop's list (emojibase's own `emoji` field, a 540 KB file this box does not load for it).
/** @param {Record<string,string|string[]>} shortcodes @returns {Map<string,string>} */
export function emojiTableOf(shortcodes) {
 const table = new Map();
 for (const [hexcode, codes] of Object.entries(shortcodes)) {
  const drawn = String.fromCodePoint(...hexcode.split('-').map(hex => parseInt(hex, 16)));
  const emoji = !hexcode.includes('-') && !/^\p{Emoji_Presentation}$/u.test(drawn) ? `${drawn}\ufe0f` : drawn;
  for (const code of Array.isArray(codes) ? codes : [codes]) if (!table.has(code)) table.set(code, emoji);
 }
 return table;
}
