import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { MessageBox } from '@/app/conversation-composer';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1468 (A17): shortcodes typed while the emoji table is still on its way. The table is held until the test lets it go,
// and every test starts with it not loaded.
const held = vi.hoisted(() => ({ release: () => {}, table: null as Map<string, string> | null, loading: null as Promise<Map<string, string>> | null }));
vi.mock('@/lib/emoji-table', async () => {
 const { emojiTableOf } = await import('@/lib/emoji-shortcodes.mjs');
 return {
  loadedEmojiTable: () => held.table,
  loadEmojiTable: () => held.loading ??= new Promise<void>(resolve => { held.release = resolve; })
   .then(() => held.table = emojiTableOf({ '1F604': ['grinning_face_with_closed_eyes', 'smile'], '2764': ['heart', 'red_heart'] })),
 };
});
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
beforeEach(() => { held.table = null; held.loading = null; });
afterEach(() => { held.release(); });
type Send = (text: string, sendKey: string, files: File[]) => Promise<string | null>;
async function box(send: Send = async () => null) {
 const screen = await render(<LanguageProvider language="en"><MessageBox placeholder="Write" send={send}/></LanguageProvider>);
 return { screen, field: screen.getByRole('textbox', { name: 'Message' }) };
}

test('two shortcodes typed before the table arrives both turn, and what was typed after them stays', async () => {
 const { field } = await box();
 await userEvent.type(field, 'hi :smile: and :heart: ok');
 await expect.element(field).toHaveValue('hi :smile: and :heart: ok');
 held.release();
 await expect.element(field).toHaveValue('hi 😄 and ❤️ ok');
 const area = field.element() as HTMLTextAreaElement;
 expect(area.selectionStart).toBe('hi 😄 and ❤️ ok'.length);
 // One undo gives both shortcodes back.
 await userEvent.keyboard('{Control>}z{/Control}');
 await expect.element(field).toHaveValue('hi :smile: and :heart: ok');
});

test('a shortcode completed twice before the table arrives turns once, and the text after it stays whole', async () => {
 const { field } = await box();
 await userEvent.type(field, ':smile:{Backspace}: hello');
 await expect.element(field).toHaveValue(':smile: hello');
 held.release();
 await expect.element(field).toHaveValue('😄 hello');
});

test('a shortcode still waiting when its message is sent is left as typed, and Try again sends the same text with the same key', async () => {
 let refuse = true;
 const send = vi.fn<Send>(async () => refuse ? 'conversationHermesFailed' : null);
 const { screen, field } = await box(send);
 await userEvent.type(field, 'thanks :smile:');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await expect.element(screen.getByRole('alert')).toBeVisible();
 held.release();
 // The table has arrived: a later shortcode turns, so the one sent before it had its chance and stayed.
 const other = await render(<LanguageProvider language="en"><MessageBox placeholder="Other" label="Other" send={async () => null}/></LanguageProvider>);
 const second = other.getByRole('textbox', { name: 'Other' });
 await userEvent.type(second, ':heart:');
 await expect.element(second).toHaveValue('❤️');
 await expect.element(field).toHaveValue('thanks :smile:');
 refuse = false;
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1].slice(0, 2)).toEqual(send.mock.calls[0].slice(0, 2));
 expect(send.mock.calls[1][0]).toBe('thanks :smile:');
});

test('a shortcode that turns after the person has moved to another field leaves the focus in that field', async () => {
 const { field } = await box();
 await userEvent.type(field, 'hi :smile:');
 const other = await render(<label>Elsewhere<input/></label>);
 const elsewhere = other.getByRole('textbox', { name: 'Elsewhere' });
 await elsewhere.click();
 held.release();
 await expect.element(field).toHaveValue('hi 😄');
 await expect.element(elsewhere).toHaveFocus();
 await userEvent.keyboard('ok');
 await expect.element(elsewhere).toHaveValue('ok');
 await expect.element(field).toHaveValue('hi 😄');
});

test('a shortcode that turns while the caret is before it leaves the caret where it is', async () => {
 const { field } = await box();
 await userEvent.type(field, 'hi :smile:');
 const area = field.element() as HTMLTextAreaElement;
 area.setSelectionRange(2, 2);
 held.release();
 await expect.element(field).toHaveValue('hi 😄');
 expect(area.selectionStart).toBe(2);
 await userEvent.keyboard('!');
 await expect.element(field).toHaveValue('hi! 😄');
});

test('a refused message brought back by a shortcode that turns after a file was added goes with a key of its own', async () => {
 const send = vi.fn<Send>(async () => 'conversationHermesFailed');
 const { field } = await box(send);
 await userEvent.fill(field, 'hi 😄');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await userEvent.fill(field, 'hi ');
 await userEvent.type(field, ':smile:');
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 const carried = new DataTransfer();
 carried.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'shot.png', { type: 'image/png' }));
 await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
 held.release();
 await expect.element(field).toHaveValue('hi 😄');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][2]).toHaveLength(1);
 expect(send.mock.calls[1][1]).not.toBe(send.mock.calls[0][1]);
});

test('a shortcode that turns while a word before it is selected keeps that word selected, so the next key replaces it', async () => {
 const { field } = await box();
 await userEvent.type(field, 'hello :smile:');
 const area = field.element() as HTMLTextAreaElement;
 area.setSelectionRange(0, 5);
 held.release();
 await expect.element(field).toHaveValue('hello 😄');
 expect([area.selectionStart, area.selectionEnd]).toEqual([0, 5]);
 await userEvent.keyboard('hi');
 await expect.element(field).toHaveValue('hi 😄');
});
