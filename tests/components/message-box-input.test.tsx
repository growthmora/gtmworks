import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { cdp, userEvent } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { CallableAgentsProvider, MessageBox } from '@/app/conversation-composer';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #1468: the box's own input history (A10), its undo and redo (A11) and `:shortcode:` emoji (A17), as Hermes Desktop's
// composer has them (composer-input-history.ts, undo-history.ts, use-emoji-completions.ts).
afterEach(() => { vi.useRealTimers(); document.querySelectorAll('[data-copy-source]').forEach(node => node.remove()); });
type Send = (text: string, sendKey: string, files: File[]) => Promise<string | null>;
const drawn = (history: string[], language: Language, send: Send) =>
 <LanguageProvider language={language}><CallableAgentsProvider agents={[{ id: 'a1', connection_id: 'c1', name: 'Lead' }]}><MessageBox placeholder="Write" history={history} send={send}/></CallableAgentsProvider></LanguageProvider>;
const box = ({ history = [], language = 'en', send = async () => null }: { history?: string[], language?: Language, send?: Send } = {}) =>
 render(drawn(history, language, send));
const fieldOf = (screen: Awaited<ReturnType<typeof box>>, name = 'Message') => screen.getByRole('textbox', { name });
// The clipboard holds `words` once copied from a field of the page, as a person's copy elsewhere would leave it.
async function copied(words: string) {
 const source = document.createElement('input'); source.value = words; source.dataset.copySource = ''; document.body.append(source);
 source.select(); await userEvent.copy();
}
const undo = () => userEvent.keyboard('{Control>}z{/Control}');
const redo = () => userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');

test('Up in an empty box brings the last sent message, Up again the one before, and Down walks back to the empty box', async () => {
 const screen = await box({ history: ['the newest', 'the one before'] });
 const field = fieldOf(screen);
 await field.click();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('the newest');
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('the one before');
 // The oldest stays put.
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('the one before');
 await userEvent.keyboard('{ArrowDown}'); await expect.element(field).toHaveValue('the newest');
 await userEvent.keyboard('{ArrowDown}'); await expect.element(field).toHaveValue('');
 const area = field.element() as HTMLTextAreaElement;
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('the newest');
 expect(area.selectionStart).toBe('the newest'.length);
});

test('a box with text keeps Up and Down for the caret, and a recalled message once changed does too', async () => {
 const screen = await box({ history: ['sent before'] });
 const field = fieldOf(screen); const area = field.element() as HTMLTextAreaElement;
 await userEvent.type(field, 'my draft');
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(field).toHaveValue('my draft');
 await expect.poll(() => area.selectionStart).toBe(0);
 await userEvent.clear(field);
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('sent before');
 await userEvent.keyboard('!');
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(field).toHaveValue('sent before!');
 await expect.poll(() => area.selectionStart).toBe(0);
});

test('a message sent while walking does not move the walk, and a refused send ends it', async () => {
 const screen = await box({ history: ['B', 'A'] });
 const field = fieldOf(screen);
 await field.click();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('B');
 // A message of the person's arrives in the Conversation (from another tab): the walk goes on through what it started with.
 await screen.rerender(drawn(['C', 'B', 'A'], 'en', async () => null));
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('A');
 const refused = vi.fn<Send>(async () => 'conversationFailed');
 await screen.rerender(drawn(['C', 'B', 'A'], 'en', refused));
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => refused.mock.calls.length).toBe(1);
 await expect.element(field).toHaveValue('A');
 // The refused message is the box's own text now, so Up moves the caret rather than walking on.
 const area = field.element() as HTMLTextAreaElement;
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(field).toHaveValue('A');
 await expect.poll(() => area.selectionStart).toBe(0);
});

test('Up brings back an Arabic message in an Arabic box, its text keeping its own direction', async () => {
 const screen = await box({ history: ['مرحبا يا فريق'], language: 'ar' });
 const field = fieldOf(screen, 'الرسالة');
 await field.click();
 await userEvent.keyboard('{ArrowUp}');
 await expect.element(field).toHaveValue('مرحبا يا فريق');
 await expect.element(field).toHaveAttribute('dir', 'auto');
});

test('Ctrl+Z steps back through typing, a paste and a picked chip, and its redo steps forward again', async () => {
 // The clock stands still, so every keystroke falls in one typing burst however busy the browser is.
 vi.useFakeTimers({ toFake: ['Date'] });
 const screen = await box();
 const field = fieldOf(screen);
 await copied('there');
 await userEvent.type(field, 'hi ');
 await userEvent.paste();
 await expect.element(field).toHaveValue('hi there');
 await userEvent.type(field, ' @Le');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('hi there @Lead ');
 await undo(); await expect.element(field).toHaveValue('hi there @Le');
 await undo(); await expect.element(field).toHaveValue('hi there');
 await undo(); await expect.element(field).toHaveValue('hi ');
 await undo(); await expect.element(field).toHaveValue('');
 await undo(); await expect.element(field).toHaveValue('');
 await redo(); await expect.element(field).toHaveValue('hi ');
 await redo(); await expect.element(field).toHaveValue('hi there');
 await userEvent.keyboard('{Control>}y{/Control}'); await expect.element(field).toHaveValue('hi there @Le');
 await redo(); await expect.element(field).toHaveValue('hi there @Lead ');
 // A new edit after an undo drops what could be redone.
 await undo(); await userEvent.keyboard('!');
 await expect.element(field).toHaveValue('hi there @Le!');
 await redo(); await expect.element(field).toHaveValue('hi there @Le!');
});

test('with an Arabic keyboard Ctrl and the Z key undo Arabic typing, and Ctrl+Shift and it redo', async () => {
 const screen = await box({ language: 'ar' });
 const field = fieldOf(screen, 'الرسالة');
 await userEvent.type(field, 'مرحبا');
 const press = async (modifiers: number) => {
  await cdp().send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers, key: 'ئ', code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await cdp().send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, key: 'ئ', code: 'KeyZ', windowsVirtualKeyCode: 90 });
 };
 await press(2); await expect.element(field).toHaveValue('');
 await press(2 | 8); await expect.element(field).toHaveValue('مرحبا');
});

test(':smile: becomes its emoji as its closing colon is typed, in English or Arabic text, and Ctrl+Z gives the shortcode back', async () => {
 const screen = await box();
 const field = fieldOf(screen);
 await userEvent.type(field, 'great :smile:');
 await expect.element(field).toHaveValue('great 😄');
 await undo(); await expect.element(field).toHaveValue('great :smile:');
 await userEvent.clear(field);
 await userEvent.type(field, 'مرحبا :+1: ');
 await expect.element(field).toHaveValue('مرحبا 👍 ');
});

test('a time such as 10:30:45, an unknown code and a pasted shortcode are left alone', async () => {
 const screen = await box();
 const field = fieldOf(screen);
 await userEvent.type(field, 'at 10:30:45 :not_an_emoji: ');
 await copied(':smile:');
 (field.element() as HTMLTextAreaElement).focus();
 await userEvent.paste();
 await userEvent.type(field, ' :heart:');
 // The heart is the last thing typed: once it has turned, everything before it has been looked at.
 await expect.element(field).toHaveValue('at 10:30:45 :not_an_emoji: :smile: ❤️');
});

test('after a refused send, the same text brought back by an undo and a redo is sent again with the same key', async () => {
 const send = vi.fn<Send>().mockResolvedValueOnce('conversationHermesFailed').mockResolvedValue(null);
 const screen = await box({ send });
 const field = fieldOf(screen);
 await userEvent.type(field, 'great :smile:');
 await expect.element(field).toHaveValue('great 😄');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await expect.element(field).toHaveValue('great 😄');
 await undo(); await expect.element(field).toHaveValue('great :smile:');
 await redo(); await expect.element(field).toHaveValue('great 😄');
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1].slice(0, 2)).toEqual(send.mock.calls[0].slice(0, 2));
});

test('after a refused send, the same text with a file added is a new message, sent with a key of its own', async () => {
 const send = vi.fn<Send>(async () => 'conversationHermesFailed');
 const screen = await box({ send });
 const field = fieldOf(screen);
 await userEvent.type(field, 'hello');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 const carried = new DataTransfer();
 carried.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'shot.png', { type: 'image/png' }));
 await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
 // A word typed and taken back brings the refused text again, but not the refused message: it has a file now.
 await userEvent.type(field, '!{Backspace}');
 await expect.element(field).toHaveValue('hello');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][0]).toBe('hello');
 expect(send.mock.calls[1][2]).toHaveLength(1);
 expect(send.mock.calls[1][1]).not.toBe(send.mock.calls[0][1]);
});
