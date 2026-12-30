// The key a keyboard shortcut of the board's is read as (#1391, #1877). This file imports nothing: the page reads it
// (page/shortcuts.js), and tests/plan-board-key-of.test.mjs.

/** `<` and `>` are Shift with `,` and `.` on a Latin keyboard. */
const angles = { '<': ',', '>': '.' };
/** The marks read by their key's place on a Latin keyboard, for a keyboard that writes another script there (Arabic). */
const marks = { Comma: ',', Period: '.', Minus: '-', BracketRight: ']', Slash: '/' };

/**
 * The letter, digit or mark a key stands for: the Latin letter, digit or mark it writes (Z is Z and `,` is `,` on AZERTY
 * and QWERTZ too, and `/` is `/` where Shift writes it); a digit row that writes no digit unshifted (AZERTY) by its place;
 * and on a keyboard that writes another script (Arabic), the letter or mark in its place on a Latin keyboard.
 * @param {{key?: string, code?: string}} event
 */
export function keyOf(event) {
  const key = event.key?.length === 1 ? event.key.toLowerCase() : event.key;
  if (/^[a-z0-9]$/.test(key ?? '')) return key;
  // `?` is Shift with `/` on a Latin keyboard: it stays itself, the shortcuts list's key (app.js), not `/`.
  if ([',', '.', '-', ']', '/', '?'].includes(key ?? '')) return key;
  // The Arabic question mark is Shift with the `/` key on an Arabic keyboard: the shortcuts list's `?`, not the search's `/`.
  if (key === '؟') return '?';
  if (Object.hasOwn(angles, key ?? '')) return angles[/** @type {'<'|'>'} */ (key)];
  if (/^Digit[0-9]$/.test(event.code ?? '')) return event.code?.slice(5);
  // A Latin letter that is no shortcut (ö, é) stays itself: its place is another letter's on this keyboard.
  if (/^\p{Script=Latin}$/u.test(key ?? '')) return key;
  if (/^Key[A-Z]$/.test(event.code ?? '')) return event.code?.slice(3).toLowerCase();
  // `/` by its place only where the key writes none of the Latin keyboard's marks: AZERTY writes `!` there.
  if (event.code === 'Slash' && /^[\x20-\x7e]$/.test(key ?? '')) return key;
  return marks[/** @type {keyof typeof marks} */ (event.code)] ?? key;
}
