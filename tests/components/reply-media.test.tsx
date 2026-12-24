import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ReplyFiles } from '@/app/reply-files';
import type { MessageFile } from '@/lib/conversations';
import '@/app/shell.css';

// #2481: an image, a video or a sound an Agent made is drawn in its reply itself, from the Conversation's own file route.
// An image whole with its name under it, opened large by a press; a video and a sound as players; any other file a chip.
vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
const href = (file: MessageFile) => `/c/rs-learning/files/conversation/30000000-0000-0000-0000-000000000001/${file.key}`;
afterEach(() => { vi.unstubAllGlobals(); });
const drawn = (files: MessageFile[], missed: string[] = [], link = href) => render(<>
 <div className="gw" style={{ width: 640 }}><div className="turn turn--agent"><ReplyFiles files={files} missed={missed} href={link}/></div></div>
</>);
// An image the route would serve, for a test that presses it: a one-pixel picture where the file route is not running.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// A picture of a real size, drawn in the browser: an image never takes more room than it has (#4665).
const picture = (width: number, height: number) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; canvas.getContext('2d')!.fillRect(0, 0, width, height); return canvas.toDataURL(); };
const sized = (root: Element) => expect.poll(() => [...root.querySelectorAll<HTMLImageElement>('img.reply-media__image')].every(one => one.complete && one.naturalWidth > 0)).toBe(true);

test('an image an Agent made is drawn inline, whole, with its name under it, and is not the small thumbnail', async () => {
 const screen = await drawn([{ id: 0, name: 'ai-standards-1.png', image: true, key: 'f9-0' }]);
 const image = screen.container.querySelector('img.reply-media__image') as HTMLImageElement;
 expect(image.getAttribute('src')).toBe('/c/rs-learning/files/conversation/30000000-0000-0000-0000-000000000001/f9-0');
 expect(screen.container.querySelector('.file-thumb')).toBeNull();
 expect(getComputedStyle(image).objectFit).not.toBe('cover');
 expect(getComputedStyle(image).maxHeight).toBe('none');
 await expect.element(screen.getByText('ai-standards-1.png')).toBeVisible();
 expect(screen.container.querySelector('.file-chip')).toBeNull();
});

test('an image is at most 480 px wide, at the reply\'s width where that is narrower, with its own aspect ratio', async () => {
 const big = picture(1200, 600);
 const wide = await drawn([{ id: 0, name: 'wide.png', image: true, key: 'f9-0' }], [], () => big); await sized(wide.container);
 const item = wide.container.querySelector('.reply-media__item') as HTMLElement;
 expect(item.getBoundingClientRect().width).toBeLessThanOrEqual(480);
 expect(item.getBoundingClientRect().width).toBe(480);
 const drawnAt = wide.container.querySelector('img.reply-media__image')!.getBoundingClientRect();
 expect(drawnAt.width / drawnAt.height).toBeCloseTo(2, 1);
 await wide.unmount();
 const narrow = await render(<><div className="gw" style={{ width: 300 }}><div className="turn turn--agent">
  <ReplyFiles files={[{ id: 0, name: 'n.png', image: true, key: 'f9-0' }]} href={() => big}/></div></div></>); await sized(narrow.container);
 expect((narrow.container.querySelector('.reply-media__item') as HTMLElement).getBoundingClientRect().width).toBeLessThanOrEqual(300);
});

test('an image smaller than that keeps its own size', async () => {
 const small = picture(64, 32);
 const screen = await drawn([{ id: 0, name: 's.png', image: true, key: 'f9-0' }], [], () => small); await sized(screen.container);
 const { width, height } = screen.container.querySelector('img.reply-media__image')!.getBoundingClientRect();
 expect([width, height]).toEqual([64, 32]);
});

test('several images sit in a row that wraps', async () => {
 const big = picture(1200, 600);
 const screen = await drawn([0, 1, 2].map(n => ({ id: n, name: `s${n}.png`, image: true as const, key: `f9-${n}` })), [], () => big); await sized(screen.container);
 const tops = [...screen.container.querySelectorAll('.reply-media__item')].map(item => Math.round(item.getBoundingClientRect().top));
 expect(tops).toHaveLength(3);
 // 640 px holds one 480 px image: they wrap, one under the other.
 expect(new Set(tops).size).toBe(3);
 const wide = await render(<><div className="gw" style={{ width: 1100 }}><div className="turn turn--agent">
  <ReplyFiles files={[0, 1].map(n => ({ id: n, name: `w${n}.png`, image: true as const, key: `f8-${n}` }))} href={() => big}/></div></div></>); await sized(wide.container);
 const row = [...wide.container.querySelectorAll('.reply-media__item')].map(item => Math.round(item.getBoundingClientRect().top));
 expect(new Set(row).size).toBe(1);
});

test('pressing an image opens it large in the preview dialog, and closing it gives the press back', async () => {
 const screen = await drawn([{ id: 0, name: 'ai-standards-1.png', image: true, key: 'f9-0' }], [], () => png);
 await screen.getByRole('button', { name: 'Preview ai-standards-1.png' }).click();
 const dialog = document.querySelector('dialog[open]') as HTMLDialogElement;
 expect(dialog).not.toBeNull();
 expect(dialog.querySelector('img.pv-img')?.getAttribute('src')).toBe(png);
 await screen.getByRole('button', { name: /close/i }).click();
 await expect.poll(() => document.querySelector('dialog[open]')).toBeNull();
});

test('a video is a player that loads only its first part, with its name; a sound is a player too', async () => {
 const screen = await drawn([
  { id: 0, name: 'promo.mp4', media: 'video', key: 'f9-0' },
  { id: 1, name: 'jingle.mp3', media: 'audio', key: 'f9-1' },
 ]);
 const video = screen.container.querySelector('video') as HTMLVideoElement;
 expect([video.controls, video.getAttribute('preload'), video.getAttribute('src')]).toEqual([true, 'metadata', href({ id: 0, name: '', key: 'f9-0' })]);
 const audio = screen.container.querySelector('audio') as HTMLAudioElement;
 expect([audio.controls, audio.getAttribute('preload'), audio.getAttribute('src')]).toEqual([true, 'metadata', href({ id: 1, name: '', key: 'f9-1' })]);
 await expect.element(screen.getByText('promo.mp4')).toBeVisible();
 await expect.element(screen.getByText('jingle.mp3')).toBeVisible();
 expect(video.getBoundingClientRect().width).toBe(480);
});

test('any other file stays a chip, a file that cannot be read now stays the quiet line, a file not attached is named, in Arabic as in English', async () => {
 {
  const screen = await drawn([
   { id: 0, name: 'brief.pdf', key: 'f9-0' },
   { id: 1, name: 'promo.mp4', media: 'video', key: 'f9-1', state: 'notNow' },
  ], ['gone.png']);
  expect(screen.container.querySelectorAll('video, audio, .reply-media')).toHaveLength(0);
  const chip = screen.container.querySelector('a.file-chip') as HTMLAnchorElement;
  expect(chip.getAttribute('href')).toBe(href({ id: 0, name: '', key: 'f9-0' }));
  expect(screen.container.querySelector('.file-chip.is-off')?.textContent).toBe('promo.mp4');
  expect(screen.container.querySelector('[data-outcome=file-not-now]')?.textContent).toContain('promo.mp4');
  expect(screen.container.querySelector('[data-outcome=file-missed]')?.textContent).toContain('gone.png');
  await screen.unmount();
 }
});

// The route's HEAD answers as `answers` says, by the file's key; every other request is the browser's own.
const answering = (answers: Record<string, () => Response>) => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const key = String(url).split('/').at(-1) ?? '';
  asked.push(`${init?.method} ${key}`);
  return answers[key]?.() ?? new Response(null, { status: 503 });
 });
 return asked;
};

test('a file shows its size beside its name, asked for only once its chip is on the screen', async () => {
 const asked = answering({ 'f9-0': () => new Response(null, { headers: { 'X-File-Size': '250000' } }), 'f8-0': () => new Response(null, { headers: { 'X-File-Size': '9' } }) });
 const screen = await render(<div className="gw" style={{ height: 200, overflow: 'auto' }}>
  <ReplyFiles files={[{ id: 0, name: 'تقرير المبيعات.pdf', key: 'f9-0' }]} href={href}/><div style={{ height: 3000 }}/>
  <ReplyFiles files={[{ id: 0, name: 'far.pdf', key: 'f8-0' }]} href={href}/></div>);
 await expect.element(screen.getByText('244 KB')).toBeVisible();
 expect(screen.container.querySelector('a.file-chip')?.getAttribute('download')).toBe('تقرير المبيعات.pdf');
 expect(asked).toEqual(['HEAD f9-0']);
});

test('a file that is gone, too large or outside the Agent\'s folders says which and why, and leaves no dead link', async () => {
 answering({ 'f9-0': () => new Response(null, { status: 404 }), 'f9-1': () => new Response(null, { status: 413 }) });
 const screen = await drawn([{ id: 0, name: 'gone.pdf', key: 'f9-0' }, { id: 1, name: 'big.zip', key: 'f9-1' }, { id: 2, name: 'wait.pdf', key: 'f9-2' }], ['secret.txt']);
 await expect.poll(() => screen.container.querySelector('[data-outcome=file-gone]')?.textContent).toMatch(/gone\.pdf.* was moved, or never saved/);
 await expect.poll(() => screen.container.querySelector('[data-outcome=file-too-large]')?.textContent).toMatch(/big\.zip.* is over 25 MB/);
 expect(screen.container.querySelector('[data-outcome=file-missed]')?.textContent).toMatch(/secret\.txt.* outside the folders/);
 // An answer that says nothing of the file leaves its chip a link: pressing it asks again.
 expect([...screen.container.querySelectorAll('a.file-chip')].map(chip => chip.textContent)).toEqual(['wait.pdf']);
});

test('an image, a video or a sound the route will not give (too large, gone) is the chip with its name and why, not a dead player', async () => {
 // As wide as the reply is drawn: a chip asks for its file only once it is on the screen.
 await page.viewport(800, 800);
 answering({ 'nothing-serves-this': () => new Response(null, { status: 413 }) });
 const screen = await drawn([
  { id: 0, name: 'big.mp4', media: 'video', key: 'f9-0' },
  { id: 1, name: 'gone.png', image: true, key: 'f9-1' },
  { id: 2, name: 'long.mp3', media: 'audio', key: 'f9-2' },
 ], [], () => '/nothing-serves-this');
 await expect.poll(() => screen.container.querySelectorAll('[data-outcome=file-too-large]').length).toBe(3);
 expect([...screen.container.querySelectorAll('.file-chip.is-off')].map(chip => chip.textContent)).toEqual(['big.mp4', 'gone.png', 'long.mp3']);
 expect(screen.container.querySelectorAll('video, audio, img')).toHaveLength(0);
});

// #4567: a voice note is a player with its words folded under it, and never Hermes's own name for its file.
test('a voice note plays, its words open under it in their own direction, and stay to be read when its sound cannot be played', async () => {
 const words = 'صباح الخير، عندنا تلات حاجات النهارده';
 const screen = await drawn([{ id: 0, name: 'tts_20261224_1.mp3', media: 'audio', said: words, key: 'v9-0' }], [], () => 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=');
 const player = screen.container.querySelector('audio') as HTMLAudioElement;
 expect([player.controls, player.getAttribute('aria-label')]).toEqual([true, 'Voice note']);
 const said = screen.container.querySelector('.reply-media__said p') as HTMLElement;
 expect([said.textContent, said.getAttribute('dir'), said.checkVisibility()]).toEqual([words, 'rtl', false]);
 await screen.getByText('Read the words').click();
 expect(said.checkVisibility()).toBe(true);
 expect(screen.container.textContent).not.toContain('tts_');
 player.dispatchEvent(new Event('error'));
 await expect.poll(() => screen.container.querySelector('audio')).toBeNull();
 await expect.element(screen.getByText('Voice note.mp3')).toBeVisible();
 expect((screen.container.querySelector('.reply-media__said p') as HTMLElement).checkVisibility()).toBe(true);
});
