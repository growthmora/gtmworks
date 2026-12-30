import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { CardDescription } from '@/app/card-description';
import { CopiedLook } from '@/app/copied-look';
import { MarkdownBlocks } from '@/app/reply-markdown';
import { writeClipboard } from '@/lib/clipboard';
import { parseReply } from '@/lib/reply-markdown.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import '@/app/card-description.css';

// #5307: words selected on a page and copied go out as what they are, headings, lists, tables, links and bold, with nothing
// of the dark page's look, which made them near white on an email's white.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
beforeEach(() => getSelection()?.removeAllRanges());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const c = (key: string) => key;
const lines = ' border="1" cellpadding="6" style="border-collapse:collapse"';
const written = '## Three lines\n\nHere are **three** ones, see [the brief](https://example.com/brief):\n\n1. First\n2. Second\n   - calm\n\n| Line | Rate |\n|---|---|\n| Autumn | 31% |\n\nUse the first.';
const drawn = () => render(<><CopiedLook/><div className="gw"><div className="bubble bubble--agent md"><MarkdownBlocks blocks={parseReply(written)} c={c}/></div></div></>);
/** What Ctrl+C puts on the clipboard, from the first element's start to the last's end, or from `skip` letters into the first. */
const copied = (from: Node, to: Node, skip = 0) => {
 const range = document.createRange(); if (skip) range.setStart(from, skip); else range.setStartBefore(from); range.setEndAfter(to);
 getSelection()!.removeAllRanges(); getSelection()!.addRange(range);
 const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
 const at = from instanceof Element ? from : from.parentElement!; at.dispatchEvent(event);
 return { answered: event.defaultPrevented, html: event.clipboardData!.getData('text/html'), text: event.clipboardData!.getData('text/plain') };
};

test('a reply selected whole is its headings, lists and table, without a colour, an icon or the table\'s own Copy', async () => {
 const { container } = await drawn(); const reply = container.querySelector('.md')!;
 const { html, text } = copied(reply.firstElementChild!, reply.lastElementChild!);
 expect(html).toBe('<h2 dir="ltr">Three lines</h2><p dir="ltr">Here are <strong>three</strong> ones, see <a href="https://example.com/brief">the brief</a>:</p>'
  + '<ol dir="ltr"><li dir="ltr">First</li><li dir="ltr">Second<ul dir="ltr"><li dir="ltr">calm</li></ul></li></ol>'
  + `<div><div><table dir="ltr"${lines}><thead><tr><th dir="ltr">Line</th><th dir="ltr">Rate</th></tr></thead><tbody><tr><td dir="ltr">Autumn</td><td dir="ltr">31%</td></tr></tbody></table></div></div><p dir="ltr">Use the first.</p>`);
 expect(text).toContain('Autumn\t31%'); expect(text).not.toContain('replyCopy');
});

test('a part of a list, a row and a word go out with what they stand in, and a word of a plain line is the word', async () => {
 const { container } = await drawn(); const reply = container.querySelector('.md')!;
 const [first, second] = reply.querySelectorAll('ol > li');
 expect(copied(first.firstChild!, second, 2).html).toBe('<ol dir="ltr"><li dir="ltr">rst</li><li dir="ltr">Second<ul dir="ltr"><li dir="ltr">calm</li></ul></li></ol>');
 const row = reply.querySelector('tbody tr')!;
 expect(copied(row.firstElementChild!, row.lastElementChild!).html).toBe(`<table dir="ltr"${lines}><tbody><tr><td dir="ltr">Autumn</td><td dir="ltr">31%</td></tr></tbody></table>`);
 const bold = reply.querySelector('strong')!.firstChild!;
 expect(copied(bold, bold, 2).html).toBe('<strong>ree</strong>');
 const plain = reply.querySelector('p')!.firstChild!;
 expect(copied(plain, plain, 5)).toMatchObject({ html: 'are ', text: 'are ' });
});

test('a Task\'s description, drawn a row for each item, goes out with its heading, one list in another and what is done', async () => {
 const { container } = await render(<><CopiedLook/><div className="gw"><CardDescription c={c} body={'## Launch\n\nHere is **what**:\n\n- One email\n- Three posts\n  - one for the shop\n\n1. Draft\n2. Review\n\n- [x] Brief\n- [ ] Send'}/></div></>);
 const rows = container.querySelectorAll('.de-b');
 const { html } = copied(rows[0], rows[rows.length - 1]);
 expect(html).toMatch(/^<div dir="ltr"><h3>Launch<\/h3><\/div><p dir="ltr">/);
 expect(html.replace(/ dir="ltr"/g, '')).toBe('<div><h3>Launch</h3></div><p>Here is <strong>what</strong>:</p><ul><li>One email</li><li>Three posts<ul><li>one for the shop</li></ul></li></ul><ol><li>Draft</li><li>Review</li></ol><ul><li>☑ Brief</li><li>☐ Send</li></ul>');
});

test('lines the page draws by their own breaks stay lines, and what is out of sight or for a screen reader alone stays home', async () => {
 const { container } = await render(<><CopiedLook/><div className="gw"><p style={{ whiteSpace: 'pre-wrap' }}>{'One <b>\nTwo'}</p><span className="sr-only">Hidden</span><span style={{ display: 'none' }}>Gone</span><svg><text>icon</text></svg></div></>);
 const all = container.querySelector('.gw')!;
 expect(copied(all.firstElementChild!, all.lastElementChild!).html).toBe('<p>One &lt;b&gt;<br>Two</p>');
});

test('a copy a field or a part of the page answers is left to it, and one with nothing selected is the browser\'s', async () => {
 const { container } = await render(<><CopiedLook/><p>Words</p><textarea defaultValue="mine"/><p onCopy={event => { event.clipboardData.setData('text/plain', 'its own'); event.preventDefault(); }}>Map</p></>);
 const [words, map] = container.querySelectorAll('p');
 expect(copied(map, map)).toEqual({ answered: true, html: '', text: 'its own' });
 const inField = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); container.querySelector('textarea')!.dispatchEvent(inField);
 expect(inField.defaultPrevented).toBe(false);
 getSelection()!.removeAllRanges();
 const none = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); words.dispatchEvent(none);
 expect(none.defaultPrevented).toBe(false);
 expect(copied(words, words).html).toBe('<p>Words</p>');
});

test('Copy puts the HTML beside the text, and an install over plain HTTP, with no clipboard of its own, does too', async () => {
 const kept: ClipboardItem[] = [];
 vi.stubGlobal('navigator', { clipboard: { write: async (items: ClipboardItem[]) => { kept.push(...items); } } });
 expect(await writeClipboard('**a**', '<strong>a</strong>')).toBe(true);
 expect(await Promise.all(['text/plain', 'text/html'].map(async type => (await kept[0].getType(type)).text()))).toEqual(['**a**', '<strong>a</strong>']);
 // Over plain HTTP the text is copied from a field, whose copy carries both.
 vi.stubGlobal('navigator', {}); let taken: string[] = [];
 vi.spyOn(document, 'execCommand').mockImplementation(() => { const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); document.activeElement!.dispatchEvent(event); taken = ['text/plain', 'text/html'].map(type => event.clipboardData!.getData(type)); return true; });
 expect(await writeClipboard('**a**', '<strong>a</strong>')).toBe(true);
 expect(taken).toEqual(['**a**', '<strong>a</strong>']);
 // A browser that keeps no HTML beside the text keeps the text.
 const text: string[] = []; vi.stubGlobal('navigator', { clipboard: { write: async () => { throw new Error('no HTML'); }, writeText: async (words: string) => { text.push(words); } } });
 expect(await writeClipboard('**a**', '<strong>a</strong>')).toBe(true); expect(text).toEqual(['**a**']);
});
