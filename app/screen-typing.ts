// A phone opens its keyboard only for a text field, and that keyboard sends few usable key presses: it writes text into
// the field, often a whole word at a time that it is still composing. This turns what it does in `field` into key presses
// on an Agent's Screen (#4709, app/screen-live.ts), each named by its X11 keysym as the RFB stream takes it. Nothing typed
// is kept: the field is empty again after each press, or once the word being composed is done, since emptying it sooner
// would break the phone's own composing.
const named: Record<string, number> = { Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Delete: 0xffff };
// Latin-1 is its own keysym, and any other character is its code point marked as Unicode (X11's keysym encoding).
function keysym(letter: string) {
 if (letter === '\n') return named.Enter;
 if (letter === '\t') return named.Tab;
 const code = letter.codePointAt(0) ?? 0;
 if (code < 0x20 || (code > 0x7e && code < 0xa0)) return null;
 return code <= 0xff ? code : 0x01000000 | code;
}

/** Listens to the field until the returned function is called. */
export function typeInto(field: HTMLTextAreaElement, press: (keysym: number) => void) {
 // The word being composed, as far as the Screen has it.
 let composed = '';
 const type = (text: string) => { for (const letter of text.replace(/\r\n?/g, '\n')) { const key = keysym(letter); if (key !== null) press(key); } };
 // Only what changed goes: Backspaces for the letters taken back, then the new ones. A tap on the Screen in the middle of a
 // word then finds the word already there.
 const compose = (text: string) => {
  const was = [...composed], now = [...text];
  let same = 0; while (same < was.length && was[same] === now[same]) same++;
  for (let at = same; at < was.length; at++) press(named.Backspace);
  type(now.slice(same).join('')); composed = text;
 };
 const keydown = (event: KeyboardEvent) => {
  // 229 is the phone's own: Safari sends it for the Enter that ends a composed word, which is no Enter for the Screen.
  if (event.isComposing || event.keyCode === 229 || !Object.hasOwn(named, event.key)) return;
  event.preventDefault(); press(named[event.key]);
 };
 const beforeinput = (event: InputEvent) => {
  // Safari ends a word by deleting it and writing it again; both are the word's own, compared with what was sent.
  if (event.inputType === 'insertCompositionText' || event.inputType === 'insertFromComposition') { compose(event.data ?? ''); return; }
  if (event.inputType === 'deleteCompositionText') return;
  event.preventDefault();
  if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') press(named.Enter);
  else if (event.inputType.startsWith('delete')) press(event.inputType.endsWith('Forward') ? named.Delete : named.Backspace);
  else type(event.data ?? event.dataTransfer?.getData('text/plain') ?? '');
 };
 const compositionend = (event: CompositionEvent) => { compose(event.data); composed = ''; field.value = ''; };
 // What the browser wrote although it was told not to.
 const input = (event: Event) => { if (!(event as InputEvent).isComposing) field.value = ''; };
 field.addEventListener('keydown', keydown); field.addEventListener('beforeinput', beforeinput);
 field.addEventListener('compositionend', compositionend); field.addEventListener('input', input);
 return () => {
  field.removeEventListener('keydown', keydown); field.removeEventListener('beforeinput', beforeinput);
  field.removeEventListener('compositionend', compositionend); field.removeEventListener('input', input);
 };
}
