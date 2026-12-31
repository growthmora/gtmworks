import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { MessageBox } from '@/app/conversation-composer';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #1494 (design-reference-conversation: 1-box-draft-attachments): a box whose Turns run on the Engine's socket takes any
// file, by the picker, by dropping and by pasting, and links; each is a tile whose preview opens over the box, read in
// this browser; files past the limits are named in one line and left out.
type Send = (text: string, sendKey: string, files: File[], after: string, links: string[]) => Promise<string | null>;
const drawn: { unmount: () => void }[] = [];
afterEach(() => { drawn.splice(0).forEach(screen => screen.unmount()); vi.restoreAllMocks(); });
const box = async ({ send = async () => null }: { send?: Send } = {}) => {
 const screen = await render(<div className="gw"><><div className="chat" style={{ paddingTop: 420 }}><div className="composer-area">
  <MessageBox placeholder="Write" anyFile agent="Mira" send={send}/>
 </div></div></></div>);
 drawn.push(screen);
 return screen;
};
const file = (name: string, body: string | Uint8Array<ArrayBuffer>, type = '') => new File([body], name, { type });
const carrying = (files: File[]) => { const carried = new DataTransfer(); files.forEach(each => carried.items.add(each)); return carried; };
const picked = async (files: File[]) => {
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 await act(async () => { input.files = carrying(files).files; input.dispatchEvent(new Event('change', { bubbles: true })); });
};
const tiles = () => [...document.querySelectorAll('.att')].map(tile => tile.textContent);
const csv = 'Shop,Cans\nHarbour Deli,41\nNorth Pier,12\nThe Galley,9\nSalt & Rye,30\nDock Five,7\nLast Stop,3\n';

test('the "+" menu says the limits under Attach a file, adds a link, and the picker takes any kind of file', async () => {
 const screen = await box();
 await screen.getByRole('button', { name: /^More:/ }).click();
 await expect.element(screen.getByRole('menuitem', { name: /Attach a file/ })).toHaveTextContent('Attach a fileUp to 5 files, 20 MB each');
 await expect.element(screen.getByRole('menuitem', { name: 'Add a link' })).toBeVisible();
 expect(document.querySelector<HTMLInputElement>('input[type=file]')!.accept).toBe('');
});

test('each file is one tile with its kind and size; one this cannot read says "No preview" from the start', async () => {
 const screen = await box();
 await picked([file('week1.csv', csv, 'text/csv'), file('brief.pdf', 'not really a pdf', 'application/pdf'), file('film.mov', 'x', 'video/quicktime')]);
 await expect.element(screen.getByRole('list', { name: 'Attached to your message' })).toBeVisible();
 await vi.waitFor(() => expect(tiles()).toEqual(['week1.csvSpreadsheet · 1 KB', 'brief.pdfNo preview', 'film.movNo preview']));
 await expect.element(screen.getByRole('button', { name: 'Preview brief.pdf (PDF · 1 KB, No preview)' })).toBeVisible();
});

test('a tile opens its preview over the box: a spreadsheet\'s first rows; Esc on the tile or × closes it and the focus goes back to the tile', async () => {
 const screen = await box();
 await picked([file('week1.csv', csv, 'text/csv')]);
 const tile = screen.getByRole('button', { name: /^Preview week1\.csv/ });
 await tile.click();
 const preview = screen.getByRole('region', { name: 'Preview of week1.csv' });
 await expect.element(preview).toBeVisible();
 await expect.element(tile).toHaveAttribute('aria-expanded', 'true');
 const rows = [...preview.element().querySelectorAll('tr')].map(row => [...row.children].map(cell => cell.textContent));
 expect(rows).toEqual([['Shop', 'Cans'], ['Harbour Deli', '41'], ['North Pier', '12'], ['The Galley', '9'], ['Salt & Rye', '30']]);
 expect(preview.element().querySelector('.apv__more')?.textContent).toBe('The first 4 of 6 rows.');
 // The focus is still on the tile it was opened from, and Esc there closes it.
 await userEvent.keyboard('{Escape}');
 await expect.element(preview).not.toBeInTheDocument();
 await tile.click();
 await userEvent.click(preview.getByRole('button', { name: 'Close the preview' }));
 await expect.element(preview).not.toBeInTheDocument();
 await vi.waitFor(() => expect(document.activeElement).toBe(tile.element()));
 // Remove from the message takes it out from its preview.
 await tile.click();
 await screen.getByRole('button', { name: 'Remove from the message' }).click();
 expect(tiles()).toEqual([]);
});

test('a spreadsheet whose data rows all fit in the preview says no line under it', async () => {
 const screen = await box();
 await picked([file('week1.csv', 'Shop,Cans\nHarbour Deli,41\nNorth Pier,12\nThe Galley,9\nSalt & Rye,30\n', 'text/csv')]);
 await screen.getByRole('button', { name: /^Preview week1\.csv/ }).click();
 const preview = screen.getByRole('region', { name: 'Preview of week1.csv' });
 await expect.element(preview).toBeVisible();
 await vi.waitFor(() => expect(preview.element().querySelectorAll('tbody tr')).toHaveLength(4));
 expect(preview.element().querySelector('.apv__more')).toBeNull();
});

test('a file past 20 MB is left out and named with the limit, and Add a link to it instead opens the link field', async () => {
 const screen = await box();
 await picked([file('notes.txt', 'Launch notes', 'text/plain'), file('brand-film.mov', new Uint8Array(21 * 1024 * 1024), 'video/quicktime')]);
 await vi.waitFor(() => expect(tiles()).toEqual(['notes.txtText file · 1 KB']));
 const line = screen.getByRole('alert');
 await expect.element(line).toHaveTextContent('brand-film.mov is 21 MB. Each file can be up to 20 MB. Add a link to it instead');
 await line.getByRole('button', { name: 'Add a link to it instead' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Add a link' })).toHaveFocus();
});

// #1586: an empty file is named as empty, whichever way it came in, and the typed words stay. Each way starts from a box
// of its own, so no line is left over from another.
const emptyLine = 'A file is empty. If it is still downloading, wait, then pick it again.';
const intoBox: Record<string, (files: File[], field: HTMLTextAreaElement) => Promise<void>> = {
 picked: async files => picked(files),
 dropped: async files => { await act(async () => { document.querySelector('.chat')!.dispatchEvent(new DragEvent('drop', { dataTransfer: carrying(files), bubbles: true, cancelable: true })); }); },
 pasted: async (files, field) => { await act(async () => { field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carrying(files), bubbles: true, cancelable: true })); }); },
};
for (const [way, bring] of Object.entries(intoBox)) test(`an empty image ${way} is left out with the empty-file line, not the size one, and the words stay`, async () => {
 const screen = await box();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'This is a photo of the bookings');
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
 await bring([file('empty.png', new Uint8Array(0), 'image/png')], field.element() as HTMLTextAreaElement);
 await expect.element(screen.getByRole('alert')).toHaveTextContent(emptyLine);
 expect(screen.getByRole('alert').element().textContent).not.toMatch(/too large|20 MB/);
 expect(tiles()).toEqual([]);
 await expect.element(field).toHaveValue('This is a photo of the bookings');
});

test('files past five are left out and named; the five are attached', async () => {
 const screen = await box();
 await picked(Array.from({ length: 7 }, (_, at) => file(`part-${at + 1}.txt`, `part ${at + 1}`, 'text/plain')));
 await vi.waitFor(() => expect(tiles()).toHaveLength(5));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('A message carries up to 5 files. Not added: part-6.txt and part-7.txt.');
});

test('a paste longer than 3,000 characters is one "Pasted content" tile, the box stays as it was; Put it back as text moves it into the words', async () => {
 const screen = await box();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'Turn this into posts:');
 const long = Array.from({ length: 90 }, (_, at) => `Line ${at + 1} of the launch plan, with enough words.`).join('\n');
 expect(long.length).toBeGreaterThan(4000);
 const words = new DataTransfer(); words.setData('text/plain', long);
 await act(async () => { field.element().dispatchEvent(new ClipboardEvent('paste', { clipboardData: words, bubbles: true, cancelable: true })); });
 await vi.waitFor(() => expect(tiles()).toEqual(['Line 1 of the launch plan, with enough words.Pasted content · 90 lines']));
 await expect.element(field).toHaveValue('Turn this into posts:');
 await screen.getByRole('button', { name: /^Preview Line 1/ }).click();
 await screen.getByRole('button', { name: 'Put it back as text' }).click();
 expect(tiles()).toEqual([]);
 await expect.element(field).toHaveValue(`Turn this into posts:\n${long}`);
});

test('an image pasted from the clipboard is a "Pasted image" tile with the time it was pasted', async () => {
 await box();
 const field = document.querySelector('textarea')!;
 const picture = new DataTransfer(); picture.items.add(file('image.png', new Uint8Array(2048), 'image/png'));
 await act(async () => { field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: picture, bubbles: true, cancelable: true })); });
 await vi.waitFor(() => expect(tiles()[0]).toMatch(/^Pasted imagePasted at \d{1,2}:\d{2}\s[AP]M · 2 KB$/));
});

test('words from a document keep their addresses and lists, cells that bring a picture of themselves are words, and Ctrl+Z takes the paste alone back (#5311)', async () => {
 const screen = await box(); const field = screen.getByRole('textbox', { name: 'Message' }); await userEvent.type(field, 'Read ');
 const paste = (html: string, text: string, files: File[] = []) => act(async () => { const data = carrying(files); data.setData('text/html', html); data.setData('text/plain', text); field.element().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
 await paste('<h2>The plan</h2><p><a href="https://example.com/brief">the <b>brief</b></a>:</p><ul><li>One</li></ul>', 'The plan\nthe brief:\nOne');
 const whole = 'Read The plan\n\nthe brief (https://example.com/brief):\n\n- One'; await expect.element(field).toHaveValue(whole);
 await userEvent.keyboard('{Control>}z{/Control}'); await expect.element(field).toHaveValue('Read ');
 await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}'); await expect.element(field).toHaveValue(whole);
 // With no address and no list to add it is the browser's own paste, here one a script made, which writes nothing.
 await paste('<table><tr><td>Post</td><td>Day</td></tr></table>', 'Post\tDay', [file('image.png', new Uint8Array(2048), 'image/png')]);
 await expect.element(field).toHaveValue(whole); expect(tiles()).toEqual([]);
 // Longer than the box takes, it is a file with its addresses.
 await paste(`<ul>${'<li><a href="https://example.com/post">A post</a></li>'.repeat(120)}</ul>`, 'A post\n'.repeat(120));
 await vi.waitFor(() => expect(tiles()).toEqual(['- A post (https://example.com/post)Pasted content · 120 lines']));
});

test('Add a link takes a link, says when something is not one, and the message goes with it', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 await screen.getByRole('button', { name: /^More:/ }).click();
 await screen.getByRole('menuitem', { name: 'Add a link' }).click();
 const field = screen.getByRole('textbox', { name: 'Add a link' });
 await expect.element(field).toHaveFocus();
 await expect.element(screen.getByText('Mira reads the page when you send.')).toBeVisible();
 // Enter adds, as Add does.
 await userEvent.type(field, 'not a link{Enter}');
 await expect.element(screen.getByRole('alert')).toHaveTextContent('That doesn’t look like a link.');
 await userEvent.clear(field);
 await userEvent.type(field, 'tidewater.example/launch{Enter}');
 await vi.waitFor(() => expect(tiles()).toEqual(['tidewater.example/launchLink · tidewater.example']));
 await screen.getByRole('button', { name: /^Preview tidewater/ }).click();
 const preview = screen.getByRole('region', { name: 'Preview of tidewater.example/launch' });
 await vi.waitFor(() => expect(preview.element().textContent).toContain('Mira reads tidewater.example when you send. Nothing loads here first.'));
 await expect.element(preview.getByRole('link', { name: 'Open link' })).toHaveAttribute('href', 'https://tidewater.example/launch');
 // Send is on with a link alone.
 await screen.getByRole('button', { name: 'Send' }).click();
 expect(send).toHaveBeenCalledTimes(1);
 expect(send.mock.calls[0][4]).toEqual(['https://tidewater.example/launch']);
});

test('while a message is on its way no link can be added, so none is lost when it lands', async () => {
 let land: (value: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(resolve => { land = resolve; }));
 const screen = await box({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Draft the post');
 await screen.getByRole('button', { name: 'Send' }).click();
 await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
 await screen.getByRole('button', { name: /^More:/ }).click();
 await expect.element(screen.getByRole('menuitem', { name: /Attach a file/ })).toBeVisible();
 await expect.element(screen.getByRole('menuitem', { name: 'Add a link' })).not.toBeInTheDocument();
 await act(async () => { land(null); });
});

test('files dragged over the Conversation draw "Drop files to attach" over the box, and dropped there they are attached', async () => {
 const screen = await box();
 const carried = carrying([file('week1.csv', csv, 'text/csv')]);
 const chat = document.querySelector('.chat')!;
 await act(async () => { chat.dispatchEvent(new DragEvent('dragenter', { dataTransfer: carried, bubbles: true })); });
 await expect.element(screen.getByText('Drop files to attach')).toBeVisible();
 await act(async () => { chat.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true })); });
 await expect.element(screen.getByText('Drop files to attach')).not.toBeInTheDocument();
 await vi.waitFor(() => expect(tiles()).toEqual(['week1.csvSpreadsheet · 1 KB']));
 // Let go outside the Conversation, nothing is attached and the window does not open them.
 const outside = new DragEvent('drop', { dataTransfer: carrying([file('elsewhere.txt', 'x', 'text/plain')]), bubbles: true, cancelable: true });
 await act(async () => { document.body.dispatchEvent(outside); });
 expect(outside.defaultPrevented).toBe(true);
 expect(tiles()).toHaveLength(1);
});

test('an image\'s preview draws the picture itself, though it appears only once the file is read', async () => {
 const screen = await box();
 await picked([file('shot.png', new Uint8Array(await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAG7buVgAAAABJRU5ErkJggg==')).arrayBuffer()), 'image/png')]);
 await screen.getByRole('button', { name: /^Preview shot\.png/ }).click();
 const preview = screen.getByRole('region', { name: 'Preview of shot.png' });
 await vi.waitFor(() => expect(preview.element().querySelector('img')?.getAttribute('src')).toMatch(/^blob:/));
});
