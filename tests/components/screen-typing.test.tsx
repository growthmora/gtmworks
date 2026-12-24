import { afterEach, beforeEach, expect, test } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { typeInto } from '@/app/screen-typing';

// #4709: what a phone's keyboard does in the field kept out of sight becomes key presses on the Agent's Screen. The keys
// expected are X11's own keysyms, written out: BackSpace ff08, Tab ff09, Return ff0d, Latin-1 as it is, any other
// character 0x01000000 with its code point.
const BackSpace = 0xff08, Tab = 0xff09, Return = 0xff0d;
const latin = (text: string) => [...text].map(letter => letter.charCodeAt(0));
let field: HTMLTextAreaElement, keys: number[], stop: () => void;
// The browser's own input method calls: one that composes a word, and one that commits text with no key.
const input = cdp() as unknown as { send: (method: string, params: object) => Promise<unknown> };
const compose = (text: string) => input.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
const commit = (text: string) => input.send('Input.insertText', { text });

beforeEach(() => {
 field = document.createElement('textarea'); document.body.replaceChildren(field);
 keys = []; stop = typeInto(field, key => keys.push(key)); field.focus();
});
afterEach(() => stop());

test('a keyboard that sends its keys: letters, Backspace in an empty field, Tab and Enter, in the order pressed', async () => {
 await userEvent.keyboard('aB{Backspace}é{Tab}{Enter}');
 expect(keys).toEqual([...latin('aB'), BackSpace, 0xe9, Tab, Return]);
 expect(field.value).toBe('');
 expect(document.activeElement).toBe(field);
});

test('a phone that composes a word as it is typed: each change goes at once, and a word taken back goes as Backspaces', async () => {
 await compose('p'); await compose('pa'); await compose('pas');
 expect(keys).toEqual(latin('pas'));
 await compose('pa'); await compose('pin');
 expect(keys).toEqual([...latin('pas'), BackSpace, BackSpace, ...latin('in')]);
 keys.length = 0;
 // The word is committed with the space after it; the next one starts from an empty field.
 await commit('pin'); await commit(' ');
 expect(keys).toEqual(latin(' '));
 expect(field.value).toBe('');
 await compose('o'); await commit('ok');
 expect(keys).toEqual(latin(' ok'));
 expect(field.value).toBe('');
});

test('text that comes whole, as a code the phone offers or a paste, is typed out, any script included', async () => {
 await commit('12\n34\tم€😀');
 expect(keys).toEqual([...latin('12'), Return, ...latin('34'), Tab, 0x01000645, 0x010020ac, 0x0101f600]);
 expect(field.value).toBe('');
});

test('the Enter that ends a composed word on an iPhone is the phone\'s own, not a press on the Screen', () => {
 field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }));
 expect(keys).toEqual([]);
});

test('a phone that names a deletion and a new line with no key press sends Backspace and Enter', () => {
 for (const inputType of ['deleteContentBackward', 'insertLineBreak', 'insertParagraph']) field.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
 expect(keys).toEqual([BackSpace, Return, Return]);
});
