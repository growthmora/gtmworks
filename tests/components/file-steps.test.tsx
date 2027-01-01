import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent, type Locator } from 'vitest/browser';
import { ReplyFiles } from '@/app/reply-files';
import { SentFiles } from '@/app/conversation/sent-files';
import { CardFilesRow } from '@/app/card-files';
import { AgentLibrary } from '@/app/agent-library';
import Library from '@/app/c/[slug]/[[...section]]/library';
import type { CardFile } from '@/lib/company-card.mjs';
import type { ConversationMessage, MessageFile } from '@/lib/conversations';
import cardWords from '@/lib/messages/card-window.en.json';
import '@/app/tokens.css';
import '@/app/shell.css';

// #5393: one viewer for a file wherever it stands, with its Download, and the files that stand with it a press or an arrow key
// away. The pictures are drawn here and the addresses answered by a script.
vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/library', useSearchParams: () => new URLSearchParams() }));
const picture = (width: number) => { const canvas = Object.assign(document.createElement('canvas'), { width, height: 40 }); canvas.getContext('2d')!.fillRect(0, 0, width, 40); return canvas.toDataURL(); };
const pictures = [picture(60), picture(70), picture(80)];
const before = location.href;
beforeEach(() => page.viewport(1280, 900));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, '', before); });

const dialog = () => document.querySelector<HTMLDialogElement>('dialog.pv[open]');
const shows = async (name: string, at?: string) => {
 await expect.poll(() => dialog()?.querySelector('.pv-title')?.textContent).toBe(name);
 expect(dialog()!.querySelector('.pv-steps')?.textContent).toBe(at);
};
const next = () => page.getByRole('button', { name: 'Next file' });
const download = () => dialog()!.querySelector<HTMLAnchorElement>('a[download]')!;
// The browser's own way of opening a link is left to it: the press is not taken, and here it is stopped by hand.
const withCtrl = async (link: Locator) => {
 const left: boolean[] = []; const watch = (event: MouseEvent) => { left.push(!event.defaultPrevented); event.preventDefault(); };
 window.addEventListener('click', watch);
 try { await link.click({ modifiers: ['Control'] }); } finally { window.removeEventListener('click', watch); }
 expect([left, dialog()]).toEqual([[true], null]);
};
const closed = async () => { await userEvent.keyboard('{Escape}'); await expect.poll(dialog).toBeNull(); };

test('a reply\'s pictures are looked through in one dialog, by its buttons and the arrow keys, each with its Download, and closing goes back to the one last shown', async () => {
 const files = [...pictures.map((_, n) => ({ id: n, name: `post-${n + 1}.png`, image: true as const, key: `f9-${n}` })), { id: 3, name: 'promo.mp4', media: 'video' as const, key: 'f9-3' }];
 const screen = await render(<div className="gw"><div className="turn turn--agent"><ReplyFiles files={files} href={file => pictures[file.id] ?? '/none.mp4'}/></div></div>);
 await screen.getByRole('button', { name: 'Preview post-1.png' }).click();
 await shows('post-1.png', '1 / 3');
 const one = dialog();
 expect([download().getAttribute('href'), download().download]).toEqual([pictures[0], 'post-1.png']);
 // At the first there is none before it, and the button stays where the keyboard may be on it.
 await expect.element(page.getByRole('button', { name: 'Previous file' })).toHaveAttribute('aria-disabled', 'true');
 await userEvent.keyboard('{ArrowLeft}');
 await shows('post-1.png', '1 / 3');
 await next().click();
 await shows('post-2.png', '2 / 3');
 expect(dialog()!.querySelector('img.pv-img')?.getAttribute('src')).toBe(pictures[1]);
 await userEvent.keyboard('{ArrowRight}');
 await shows('post-3.png', '3 / 3');
 await userEvent.keyboard('{ArrowRight}');
 await shows('post-3.png', '3 / 3');
 await userEvent.keyboard('{ArrowLeft}');
 await shows('post-2.png', '2 / 3');
 expect(download().getAttribute('href')).toBe(pictures[1]);
 expect(dialog(), 'the same dialog from first to last').toBe(one);
 await closed();
 await expect.element(screen.getByRole('button', { name: 'Preview post-2.png' })).toHaveFocus();
});

test('a picture that stands alone has no steps, and one that cannot be read says so and leaves the next a press away', async () => {
 const files = (count: number) => Array.from({ length: count }, (_, n) => ({ id: n, name: `post-${n + 1}.png`, image: true as const, key: `f9-${n}` }));
 const alone = await render(<div className="gw"><ReplyFiles files={files(1)} href={() => pictures[0]}/></div>);
 await alone.getByRole('button', { name: 'Preview post-1.png' }).click();
 await shows('post-1.png', undefined);
 await closed(); await alone.unmount();
 const some = await render(<div className="gw"><ReplyFiles files={files(3)} href={file => file.id === 1 ? 'data:image/png;base64,AAAA' : pictures[file.id]}/></div>);
 await some.getByRole('button', { name: 'Preview post-1.png' }).click();
 await userEvent.keyboard('{ArrowRight}');
 await shows('post-2.png', '2 / 3');
 await expect.element(page.getByRole('alert')).toHaveTextContent('This picture can’t be read right now. Try again');
 await userEvent.keyboard('{ArrowRight}');
 await shows('post-3.png', '3 / 3');
 expect(dialog()!.querySelector('img.pv-img')?.getAttribute('src')).toBe(pictures[2]);
});

test('the images of a message a person sent open in the dialog, and with Ctrl held where the browser opens a link', async () => {
 const files: MessageFile[] = [{ id: 0, name: 'front.png', image: true, key: 's1' }, { id: 1, name: 'brief.pdf', key: 's2' }, { id: 2, name: '', image: true, key: 's3' }];
 const message = { id: 1, author: 'person', author_name: 'Laila', body: 'Which one?', created_at: new Date().toISOString(), files } as ConversationMessage;
 const screen = await render(<div className="gw"><SentFiles message={message} slug="pq-learning" href={file => file.image ? pictures[file.id] : '/brief.pdf'}/></div>);
 const link = screen.getByRole('link', { name: 'Open front.png' });
 await withCtrl(link);
 await link.click();
 await shows('front.png', '1 / 2');
 await userEvent.keyboard('{ArrowRight}');
 await shows('Image 3', '2 / 2');
 expect(dialog()!.querySelector('img.pv-img')?.getAttribute('src')).toBe(pictures[2]);
 await closed();
 await expect.element(screen.getByRole('link', { name: 'Open Image 3' })).toHaveFocus();
});

const words = (key: string, ...values: unknown[]) => values.reduce<string>((text, value, n) => text.replaceAll(`{${n}}`, String(value)), (cardWords as Record<string, string>)[key]);

test('a Task\'s pictures and texts open in one dialog, past the file that only downloads, and what is read for one is never drawn under another', async () => {
 const file = (key: string, name: string, over: Partial<CardFile> = {}): CardFile => ({ key, name, image: name.endsWith('png'), size: 1, by: null, at: null, from: 'person', state: 'ready', ...over });
 const files = [file('a1', 'one.png'), file('a2', 'brief.pdf'), file('a3', 'long.txt'), file('a4', 'short.txt'), file('a5', 'gone.png', { state: 'notNow' })];
 const answers = new Map<string, (text: string) => void>();
 vi.stubGlobal('fetch', (address: string) => new Promise<Response>(resolve => { answers.set(address, text => resolve(Response.json({ kind: 'text', type: 'text/plain', byteSize: text.length, truncated: false, text }))); }));
 const screen = await render(<div className="gw"><div className="cw"><CardFilesRow company="co-1" card="t_1" files={files} href={one => one.image ? pictures[0] : `/files/${one.key}?board=default`} writer={false} c={words} whoOf={() => 'Laila'} onAdded={() => {}} board="default"/></div></div>);
 // A file that opens nowhere here downloads from its chip.
 await expect.element(screen.getByRole('link', { name: 'Download brief.pdf' })).toBeVisible();
 await withCtrl(screen.getByRole('link', { name: 'Open one.png' }));
 await screen.getByRole('link', { name: 'Open one.png' }).click();
 await shows('one.png', '1 / 3');
 expect([download().getAttribute('href'), download().download]).toEqual([pictures[0], 'one.png']);
 await userEvent.keyboard('{ArrowRight}');
 await shows('long.txt', '2 / 3');
 const answered = async (key: string, text: string) => { await expect.poll(() => answers.has(`/files/${key}/preview?board=default`)).toBe(true); answers.get(`/files/${key}/preview?board=default`)!(text); };
 await answered('a3', 'The long one.');
 await expect.element(page.getByText('The long one.')).toBeVisible();
 await userEvent.keyboard('{ArrowRight}');
 await shows('short.txt', '3 / 3');
 expect(dialog()!.textContent, 'still being read').not.toContain('The long one.');
 await answered('a4', 'The short one.');
 await expect.element(page.getByText('The short one.')).toBeVisible();
 expect(download().getAttribute('href')).toBe('/files/a4?board=default');
 await closed();
 await expect.element(screen.getByRole('button', { name: 'Open short.txt' })).toHaveFocus();
});

test('the Library goes from file to file of the list as it is filtered, a table has Download beside Copy, and Back closes the dialog', async () => {
 const at = new Date().toISOString(); const texts: Record<string, string> = { 'f1-0': 'Day,Post\nMon,One\n', 'f1-1': '# The plan', 't0': 'Another Agent’s' };
 const file = (key: string, name: string, agent: string) => ({ key, name, kind: name.endsWith('csv') ? 'table' : 'document', image: false, at, agent: { id: agent, name: agent }, origin: { type: 'conversation', id: 'cv-1', name: 'Autumn' }, waiting: false, archived: false });
 const files = [file('f1-0', 'schedule.csv', 'Mona'), file('t0', 'notes.md', 'Adam'), file('f1-1', 'plan.md', 'Mona')];
 let letGo = () => {}; const held = new Promise<void>(resolve => { letGo = resolve; });
 vi.stubGlobal('fetch', async (address: string) => { if (address.endsWith('f1-1')) await held; return address.endsWith('/files/library') ? Response.json({ files, agents: [{ id: 'Mona', name: 'Mona' }, { id: 'Adam', name: 'Adam' }], partial: false }) : new Response(texts[address.split('/').at(-1)!]); });
 const screen = await render(<div className="gw"><Library slug="pq-learning"/></div>);
 await screen.getByRole('button', { name: 'Mona', exact: true }).click();
 const list = location.href;
 await screen.getByRole('button', { name: /schedule\.csv/ }).click();
 await shows('schedule.csv', '1 / 2');
 await expect.element(page.getByRole('button', { name: 'Copy' })).toBeVisible();
 expect([download().getAttribute('href'), download().download]).toEqual(['/c/pq-learning/files/conversation/cv-1/f1-0', 'schedule.csv']);
 // The next file has no Copy yet as it is read: the keyboard that was on it stays in the dialog, so its keys go on.
 page.getByRole('button', { name: 'Copy' }).element().focus();
 await userEvent.keyboard('{ArrowRight}');
 await shows('plan.md', '2 / 2');
 expect([dialog()!.querySelector('table'), dialog()!.contains(document.activeElement)]).toEqual([null, true]);
 letGo();
 await expect.element(page.getByText('# The plan')).toBeVisible();
 expect(new URL(location.href).searchParams.get('file')).toBe('c.cv-1.f1-1');
 await userEvent.keyboard('{ArrowLeft}');
 await shows('schedule.csv', '1 / 2');
 history.back();
 await expect.poll(dialog).toBeNull();
 expect(location.href).toBe(list);
});

test('on a phone nothing of the dialog runs off its edge or over its name, in the Library and over a chat', async () => {
 await page.viewport(390, 844);
 const file = (key: string) => ({ key, name: `${key}-schedule-of-the-autumn-posts.csv`, kind: 'table', image: false, at: new Date().toISOString(), agent: { id: 'a1', name: 'Mona' }, origin: { type: 'conversation', id: 'cv-1', name: 'The posts for the autumn launch and the tasting that follows it' }, waiting: true, archived: false });
 vi.stubGlobal('fetch', async (address: string) => address.endsWith('/files/library') ? Response.json({ files: Array.from({ length: 12 }, (_, n) => file(`f${n}`)), agents: [], partial: false }) : new Response('Day,Post,Where,Who\nMonday the fifth,The first one,In the feed,Everybody\n'));
 const inside = () => {
  const { left, right } = dialog()!.getBoundingClientRect(); const parts = [...dialog()!.querySelectorAll('.pv-title, .pv-steps, .circle-btn, .modal__foot .btn, .pv__body, .pv-img')].map(part => part.getBoundingClientRect());
  const over = (one: DOMRect, other: DOMRect) => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
  const name = dialog()!.querySelector('.pv-title')!.getBoundingClientRect();
  expect(name.width, 'room for the name').toBeGreaterThan(200);
  return [parts.length > 5, parts.every(part => part.left >= left && part.right <= right), [...dialog()!.querySelectorAll('.circle-btn')].some(button => over(button.getBoundingClientRect(), name))];
 };
 const library = await render(<div className="gw"><Library slug="pq-learning"/></div>);
 await library.getByRole('button', { name: /^Table\s*f3/ }).click();
 await shows('f3-schedule-of-the-autumn-posts.csv', '4 / 12');
 await expect.element(page.getByRole('button', { name: 'Copy' })).toBeVisible();
 expect(inside()).toEqual([true, true, false]);
 await closed(); await library.unmount();
 const wide = picture(900);
 const chat = await render(<div className="gw"><ReplyFiles files={[0, 1].map(n => ({ id: n, name: `a-post-with-quite-a-long-name-${n}.png`, image: true as const, key: `f9-${n}` }))} href={() => wide}/></div>);
 await chat.getByRole('button', { name: 'Preview a-post-with-quite-a-long-name-0.png' }).click();
 await shows('a-post-with-quite-a-long-name-0.png', '1 / 2');
 await expect.poll(inside).toEqual([true, true, false]);
 // A chat gives the dialog no spacing of its own: its button had none, and its words ran past it.
 const button = download(); expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth); expect(getComputedStyle(button).paddingLeft).toBe('16px');
});

test('an Agent\'s files are looked through in the folder that is open, and folders are passed', async () => {
 const row = (name: string, isFolder = false) => ({ name, isFolder, size: isFolder ? null : 5, time: '2026-11-18T09:37:00.000Z', files: isFolder ? 1 : null, latest: null });
 vi.stubGlobal('fetch', async (input: string) => {
  const url = new URL(input, location.origin);
  if (url.pathname === '/api/agent-files/preview') return Response.json({ name: url.searchParams.get('name'), kind: 'text', type: 'text/plain', byteSize: 5, truncated: false, text: `Words of ${url.searchParams.get('name')}` });
  return Response.json({ folder: '', entries: ['images', 'videos'].includes(url.searchParams.get('root') ?? '') ? [] : [row('drafts', true), row('a.txt'), row('b.txt')] });
 });
 const screen = await render(<div className="gw"><div className="details is-open"><AgentLibrary company="co-1" slug="pq-learning" agent="ag-1" name="Lead"/></div></div>);
 await screen.getByRole('button', { name: /^a\.txt/ }).click();
 await shows('a.txt', '1 / 2');
 await expect.element(page.getByText('Words of a.txt')).toBeVisible();
 await userEvent.keyboard('{ArrowRight}');
 await shows('b.txt', '2 / 2');
 await expect.element(page.getByText('Words of b.txt')).toBeVisible();
 await closed();
 await expect.element(screen.getByRole('button', { name: /^b\.txt/ })).toHaveFocus();
});
