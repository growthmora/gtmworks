import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { renderToString } from 'react-dom/server';
import { AgentLibrary } from '@/app/agent-library';
import { detailsTabs } from '@/app/agent-details-tabs';
import { i18n } from '@/lib/i18n.mjs';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/shell.css';

vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));

// #194, #353, design-reference: libraryHTML, libThumb, libDownload, fname, filesWord, the .lib-* rules. The Library reads
// the Agent's own Engine profile through GET /api/agent-files, after the panel is drawn: its work folder and the images
// and the videos it generated (#1141; each read by its own root), every row newest first (#1609) — a folder's row counts
// its files and the day of the newest, a folder opens in place and a file downloads with the reference's toast; the empty
// and unreadable states say so in both languages. Only the Owner and Managers are drawn one.
type Row = { name: string, isFolder: boolean, size: number | null, time: string | null, files: number | null, latest: string | null };
const at = '2026-11-18T09:37:00.000Z';
const work: Record<string, Row[]> = {
 '': [{ name: 'reports', isFolder: true, size: null, time: null, files: 2, latest: at }, { name: 'drafts', isFolder: true, size: null, time: null, files: 1, latest: at }, { name: 'empty', isFolder: true, size: null, time: null, files: 0, latest: null }, { name: 'brief.md', isFolder: false, size: 2048, time: at, files: null, latest: null }],
 reports: [{ name: '2026', isFolder: true, size: null, time: null, files: 1, latest: at }, { name: 'q3.csv', isFolder: false, size: 12, time: at, files: null, latest: null }],
 'reports/2026': [{ name: 'q3.csv', isFolder: false, size: 12, time: at, files: null, latest: null }],
 empty: [],
};
// The reader's folders, as the route answers them: a folder it does not have is not found; null is a Library it cannot
// read at all. The generated images and videos folders are roots of their own, read at the Library's root beside the work
// folder's listing.
const folders = (read: Record<string, Row[] | null>, images: Row[] | null = [], videos: Row[] | null = []) => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input), 'http://localhost');
  const root = url.searchParams.get('root') ?? 'work';
  const folder = url.searchParams.get('folder') ?? '';
  asked.push(`${root}:${folder}`);
  const entries = root === 'images' ? images : root === 'videos' ? videos : read[folder];
  return entries ? new Response(JSON.stringify({ folder, entries }), { status: 200, headers: { 'Content-Type': 'application/json' } })
   : new Response(JSON.stringify({ error: 'agentLibraryMissing' }), { status: 404 });
 }));
 return asked;
};
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); toast.mockClear(); });

const drawn = () => render(<>
 <div className="gw"><div className="details is-open">
  <AgentLibrary company="co-1" slug="pq-learning" agent="ag-1" name="Lead"/>
 </div></div>
</>);

test('the Library counts every file of the Agent, and each folder row says how many it holds and when the newest was saved, or Empty', async () => {
 const asked = folders(work);
 const screen = await drawn();
 const section = screen.getByRole('region', { name: 'Library of Lead 4' });
 await expect.element(section).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^reports/ })).toHaveAccessibleName(/^reports 2 files · /);
 await expect.element(screen.getByRole('button', { name: /^drafts/ })).toHaveAccessibleName(/^drafts One file · /);
 await expect.element(screen.getByRole('button', { name: /^empty/ })).toHaveAccessibleName(/^empty Empty$/);
 await expect.element(screen.getByText('brief.md')).toBeVisible();
 await expect.element(screen.getByText('2 KB')).toBeVisible();
 // The Agent's generated images and videos are rows of the same list, Empty until the Engine writes one (#353, #1141),
 // and the work folder's newest entries are first (#1609): the three written at `at` read A to Z between themselves.
 await expect.element(screen.getByRole('button', { name: /^Generated images/ })).toHaveAccessibleName(/^Generated images Empty$/);
 await expect.element(screen.getByRole('button', { name: /^Generated videos/ })).toHaveAccessibleName(/^Generated videos Empty$/);
 expect([...screen.container.querySelectorAll('li.lib-file .panel-row__t')].slice(0, 3).map(name => name.textContent)).toEqual(['brief.md', 'drafts', 'reports']);
 // The file's time is the Engine's, drawn as the log draws one, and its download is the route beside it.
 expect(section.element().querySelector('time')?.getAttribute('datetime')).toBe(at);
 await expect.element(screen.getByRole('link', { name: 'Download brief.md' })).toHaveAttribute('href', '/c/pq-learning/agent-files/ag-1?name=brief.md');
 // The work folder is the Company's (#395): a line in the hint's own style says every Agent of it can read and change it.
 const hints = [...section.element().querySelectorAll('.lib-hint')].map(hint => hint.textContent);
 expect(hints).toEqual(['Every agent can read and change these files.']);
 expect(screen.container.textContent).not.toContain('/opt/');
 expect(asked).toEqual(['work:', 'images:', 'videos:']);
});

test('the Library lists the Agent\'s generated images by the newest file it holds, counts their files, and opens them as a folder of the Library', async () => {
 const generated: Row[] = [
  { name: 'promo.png', isFolder: false, size: 4096, time: '2026-11-19T09:37:00.000Z', files: null, latest: null },
  { name: 'logo.jpg', isFolder: false, size: 2048, time: '2026-11-17T09:37:00.000Z', files: null, latest: null },
 ];
 const asked = folders(work, generated);
 const screen = await drawn();
 // The heading counts the work folder's files and the images the Agent generated.
 await expect.element(screen.getByRole('region', { name: 'Library of Lead 6' })).toBeVisible();
 const row = screen.getByRole('button', { name: /^Generated images/ });
 await expect.element(row).toHaveAccessibleName(/^Generated images 2 files · /);
 // Its newest image is newer than every work entry (#1609), so the generated folder is the first row.
 expect(screen.container.querySelector('li.lib-file .panel-row__t')?.textContent).toBe('Generated images');
 // Opening it reads the images root and lists its pictures as any folder's files, each with its own download and preview.
 await row.click();
 await expect.element(screen.getByRole('heading', { name: 'Generated images 2' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Library of Lead' })).toHaveFocus();
 await expect.element(screen.getByRole('link', { name: 'Download promo.png' })).toHaveAttribute('href', '/c/pq-learning/agent-files/ag-1?root=images&name=promo.png');
 const picture = screen.container.querySelector<HTMLImageElement>('li.lib-file .lib-thumb img');
 expect(picture?.getAttribute('src')).toBe('/c/pq-learning/agent-files/ag-1?root=images&name=promo.png');
 // The way back is the Library, and the images row has the keyboard again.
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Library of Lead 6' })).toBeVisible();
 await expect.element(row).toHaveFocus();
 expect(asked).toEqual(['work:', 'images:', 'videos:', 'images:', 'work:', 'images:', 'videos:']);
});

test('the Library\'s videos row counts the videos the Agent generated, opens them as a folder, and each downloads by its own root', async () => {
 const generated: Row[] = [{ name: 'teaser.mp4', isFolder: false, size: 8192, time: at, files: null, latest: null }];
 const asked = folders(work, [], generated);
 const screen = await drawn();
 // The heading counts the work folder's files and the video the Agent generated (#1141).
 await expect.element(screen.getByRole('region', { name: 'Library of Lead 5' })).toBeVisible();
 const row = screen.getByRole('button', { name: /^Generated videos/ });
 await expect.element(row).toHaveAccessibleName(/^Generated videos One file · /);
 await row.click();
 await expect.element(screen.getByRole('heading', { name: 'Generated videos 1' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Library of Lead' })).toHaveFocus();
 // A video is no raster picture: its row keeps the file icon, and its download and preview name the videos root.
 await expect.element(screen.getByRole('link', { name: 'Download teaser.mp4' })).toHaveAttribute('href', '/c/pq-learning/agent-files/ag-1?root=videos&name=teaser.mp4');
 expect(screen.container.querySelector('li.lib-file .lib-thumb img')).toBeNull();
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await expect.element(row).toHaveFocus();
 expect(asked).toEqual(['work:', 'images:', 'videos:', 'videos:', 'work:', 'images:', 'videos:']);
});

test('a folder opens in place with its own count of files, the focus on the Library crumb, and the way back puts the focus on that folder\'s row', async () => {
 const asked = folders(work);
 const screen = await drawn();
 await screen.getByRole('button', { name: /^reports/ }).click();
 // The heading inside a folder counts its files, not the folder inside it.
 const heading = screen.getByRole('heading', { name: 'reports 1' });
 await expect.element(heading).toBeVisible();
 // The reference puts the focus on the way back (lib-open focuses #lib-root), not on the folder's name.
 await expect.element(screen.getByRole('button', { name: 'Library of Lead' })).toHaveFocus();
 await expect.element(screen.getByRole('button', { name: /^2026/ })).toHaveAccessibleName(/^2026 One file · /);
 await expect.element(screen.getByText('q3.csv')).toBeVisible();
 expect(asked).toEqual(['work:', 'images:', 'videos:', 'work:reports']);
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Library of Lead 4' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^reports/ })).toHaveFocus();
 // A folder inside a folder opens the same way, and the way back returns to its row too.
 await screen.getByRole('button', { name: /^reports/ }).click();
 await screen.getByRole('button', { name: /^2026/ }).click();
 await expect.element(screen.getByRole('heading', { name: '2026 1' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Library of Lead' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await expect.element(screen.getByRole('button', { name: /^2026/ })).toHaveFocus();
});

test('a raster file\'s row is its own picture, drawn through its download route, and another file keeps the icon', async () => {
 folders({ '': [
  { name: 'shot.png', isFolder: false, size: 4096, time: at, files: null, latest: null },
  { name: 'brief.pdf', isFolder: false, size: 2048, time: at, files: null, latest: null },
 ] });
 const screen = await drawn();
 await expect.element(screen.getByText('shot.png')).toBeVisible();
 // Each file keeps its own row: the raster draws its picture and the other keeps the icon (the two share a time, so
 // their names order them, #1609).
 const row = (name: string) => [...screen.container.querySelectorAll('li.lib-file')].find(li => li.textContent?.includes(name))!;
 const picture = row('shot.png').querySelector<HTMLImageElement>('.lib-thumb img');
 expect(picture?.getAttribute('src')).toBe('/c/pq-learning/agent-files/ag-1?name=shot.png');
 expect(picture?.getAttribute('alt')).toBe('');
 expect(row('brief.pdf').querySelector('.lib-thumb img')).toBeNull();
 expect(row('brief.pdf').querySelector('.lib-thumb svg')).not.toBeNull();
});

test('a file name\'s base takes its direction from its first strong character, and its extension stays left to right', async () => {
 folders({ '': [{ name: '_draft.md', isFolder: false, size: 12, time: at, files: null, latest: null }] });
 const screen = await drawn();
 await expect.element(screen.getByRole('button', { name: /^_draft\.md/ })).toBeVisible();
 const name = [...screen.container.querySelectorAll('li.lib-file .panel-row__t')].find(node => node.textContent === '_draft.md');
 expect([...name!.querySelectorAll('bdi')].map(part => [part.textContent, part.getAttribute('dir')])).toEqual([['_draft', 'auto'], ['.md', 'ltr']]);
});

test('the Library lists 65 entries newest first, so the Arabic file made a minute ago is the first row, and an entry with no time comes last A to Z', async () => {
 const now = Date.parse('2026-12-08T11:00:00.000Z');
 const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
 const plans: Row[] = [
  { name: 'older.csv', isFolder: false, size: 12, time: ago(50), files: null, latest: null },
  { name: 'nested', isFolder: true, size: null, time: null, files: 1, latest: ago(20) },
  { name: 'newer.csv', isFolder: false, size: 12, time: ago(1), files: null, latest: null },
 ];
 const entries: Row[] = [
  ...Array.from({ length: 61 }, (_, n) => ({ name: `excel-${String(n).padStart(2, '0')}.csv`, isFolder: false, size: 10, time: ago(90 + n), files: null, latest: null })),
  { name: 'خطة_بوستات_كورس_Excel_أسبوعين.csv', isFolder: false, size: 10, time: ago(1), files: null, latest: null },
  { name: 'plans', isFolder: true, size: null, time: null, files: 2, latest: ago(30) },
  { name: 'no-date', isFolder: true, size: null, time: null, files: 0, latest: null },
  { name: 'undated.txt', isFolder: false, size: 10, time: null, files: null, latest: null },
 ];
 expect(entries.length).toBe(65);
 folders({ '': entries, plans });
 const screen = await drawn();
 const names = () => [...screen.container.querySelectorAll('li.lib-file .panel-row__t')].map(node => node.textContent);
 await expect.element(screen.getByRole('button', { name: /^خطة_بوستات_كورس_Excel_أسبوعين\.csv/ })).toBeVisible();
 // The file written a minute ago is the first row whatever its name; the folder takes its place by the newest file it
 // holds, above the older files; the entries with no time come last, A to Z.
 expect(names().slice(0, 2)).toEqual(['خطة_بوستات_كورس_Excel_أسبوعين.csv', 'plans']);
 expect(names().slice(-2)).toEqual(['no-date', 'undated.txt']);
 // Inside a folder the same order holds: its newest file first, then the folder whose own file is newer than the rest.
 await screen.getByRole('button', { name: /^plans/ }).click();
 await expect.element(screen.getByRole('heading', { name: 'plans 2' })).toBeVisible();
 expect(names()).toEqual(['newer.csv', 'nested', 'older.csv']);
});

test('a download is the reference\'s toast and its own file, and an empty folder says it is empty', async () => {
 folders(work);
 const screen = await drawn();
 await screen.getByRole('button', { name: /^empty/ }).click();
 await expect.element(screen.getByText('This folder is empty.')).toBeVisible();
 await screen.getByRole('button', { name: 'Library of Lead' }).click();
 await screen.getByRole('link', { name: 'Download brief.md' }).click();
 expect(toast).toHaveBeenCalledWith('Downloading “brief.md”', { icon: 'download' });
});

test('a file too large to download says so when Download is pressed, in its row and in its preview, and is not asked for', async () => {
 const size = 26 * 1024 * 1024;
 folders({ '': [{ name: 'launch.mp4', isFolder: false, size, time: at, files: null, latest: null }] });
 const listed = fetch;
 vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => String(input).startsWith('/api/agent-files/preview')
  ? Response.json({ name: 'launch.mp4', kind: 'none', type: 'video/mp4', byteSize: size, truncated: false, text: null }) : listed(input, init)));
 const screen = await drawn();
 // Whether the browser goes on to ask for the file, once the page's own handler has run; the test's page never does.
 const asked: boolean[] = [];
 const pressed = (event: Event) => { asked.push(!event.defaultPrevented); event.preventDefault(); };
 window.addEventListener('click', pressed);
 try {
  await screen.getByRole('link', { name: 'Download launch.mp4' }).click();
  await screen.getByRole('button', { name: /^launch\.mp4/ }).click();
  asked.length = 1;
  await expect.element(screen.getByRole('dialog').getByText('launch.mp4').first()).toBeVisible();
  await screen.getByRole('dialog').getByRole('link', { name: 'Download' }).click();
 } finally { window.removeEventListener('click', pressed); }
 expect(asked).toEqual([false, false]);
 expect(toast.mock.calls.map(call => call[0])).toEqual(Array(2).fill('“launch.mp4” is over 25 MB, too large to download here.'));
});

test('an empty Library and a Library that cannot be read each say so', async () => {
 folders({ '': [] });
 await expect.element((await drawn()).getByText('Nothing here yet. Files Lead makes will show here.')).toBeVisible();
 folders({ '': null });
 await expect.element((await drawn()).getByText(/The Library can’t be read right now/)).toBeVisible();
});

// #1639: in English a folder row's chevron and the breadcrumb's point right, the way on, as the reference's FLIP turns them.
test('in English the folder chevron and the breadcrumb point right', async () => {
 folders(work);
 const screen = await drawn();
 await expect.element(screen.getByRole('button', { name: /^reports/ })).toBeVisible();
 expect(getComputedStyle(screen.container.querySelector('.lib-chev')!).transform).toBe('matrix(-1, 0, 0, 1, 0, 0)');
 await screen.getByRole('button', { name: /^reports/ }).click();
 await expect.element(screen.getByRole('heading', { name: 'reports 1' })).toBeVisible();
 expect(getComputedStyle(screen.container.querySelector('.lib-crumbs .gw-icon')!).transform).toBe('matrix(-1, 0, 0, 1, 0, 0)');
});

// The server draws the Library above the Files list for the Owner and Managers, and draws none for anyone below them
// (GET /api/agent-files refuses a Contributor and a Viewer, #194).
test('the Library is above the Files list when the server draws it, and the files tab is the same without it', () => {
 const { t } = i18n();
 const html = renderToString(detailsTabs({ t, slug: 'pq-learning', agent: 'ag-1', library: <p className="dp-library">The Library</p>, agentName: 'SEO', logCount: 0 }).files);
 expect(html.indexOf('The Library')).toBeGreaterThan(-1);
 expect(html.indexOf('The Library')).toBeLessThan(html.indexOf('id="dp-files-h"'));
 expect(renderToString(detailsTabs({ t, slug: 'pq-learning', agent: 'ag-1', agentName: 'SEO', logCount: 0 }).files)).not.toContain('dp-library');
});

// #4222: a part that could not be read is read again by its button, and a failure is said wherever the reader has gone.
test('a Library that could not be read has Try again, which reads it', async () => {
 folders({});
 const screen = await drawn();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 folders(work);
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByRole('button', { name: /^reports/ })).toBeVisible();
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});

test('an upload that fails after the reader opened another folder, or another tab, is said there', async () => {
 for (const away of ['folder', 'tab'] as const) {
  folders(work); toast.mockClear();
  const listing = fetch; let refuse = () => {};
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => init?.method === 'PUT' ? new Promise<Response>(resolve => { refuse = () => resolve(Response.json({ error: 'agentLibraryExists' }, { status: 409 })); }) : listing(input, init)));
  const screen = await drawn();
  await expect.element(screen.getByRole('button', { name: /^reports/ })).toBeVisible();
  const input = screen.container.querySelector<HTMLInputElement>('input[type=file]')!; const picked = new DataTransfer(); picked.items.add(new File(['x'], 'dvořák.csv')); input.files = picked.files; input.dispatchEvent(new Event('change', { bubbles: true }));
  await expect.poll(() => toast.mock.calls.length).toBe(1);
  if (away === 'folder') { await screen.getByRole('button', { name: /^reports/ }).click(); await expect.element(screen.getByText('q3.csv')).toBeVisible(); } else await screen.unmount();
  refuse();
  await expect.poll(() => toast.mock.calls.length).toBe(2);
  expect(String(toast.mock.lastCall?.[0])).toContain('dvořák.csv');
  expect(toast.mock.lastCall?.[1]).toMatchObject({ icon: 'alert' });
  if (away === 'folder') await screen.unmount();
 }
});

// #5054: a list that is never answered (a phone changed network, a computer slept) held the Library with nothing drawn for good.
/** The Library's reads, each answered from `work` but those of `never`, which get no answer. */
const heldLists = (never: string) => {
 const reads: { list: string, signal?: AbortSignal | null }[] = [];
 vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
  const query = new URL(input, 'http://localhost').searchParams; const list = `${query.get('root')}:${query.get('folder') ?? ''}`;
  reads.push({ list, signal: init?.signal });
  return list === never ? new Promise<Response>(() => {}) : Promise.resolve(Response.json({ entries: query.get('root') === 'work' ? work[query.get('folder') ?? ''] : [] }));
 });
 return reads;
};
const says = (words: string) => document.body.textContent?.includes(words) ?? false;
test('a Library whose folder is never answered says it could not be read, and Try again reads it', async () => {
 heldLists('work:'); fakeClock();
 const screen = await drawn();
 await vi.advanceTimersByTimeAsync(59_000);
 expect(says('The Library can’t be read right now.'), 'a slow answer is still waited for').toBe(false);
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => says('The Library can’t be read right now.'), 'the Library that could not be read');
 heldLists('none');
 document.querySelector<HTMLButtonElement>('.lib-empty button')!.click();
 await untilDrawn(() => says('brief.md'), 'the Library');
 await screen.unmount();
});
test('generated images whose list is never answered do not hold the work folder\'s files, and a read of a Library that was left is cancelled', async () => {
 const reads = heldLists('images:'); fakeClock();
 const screen = await drawn();
 await vi.advanceTimersByTimeAsync(60_000);
 await untilDrawn(() => says('brief.md'), 'the work folder\'s files');
 expect(says('The Library can’t be read right now.')).toBe(false);
 await screen.unmount();
 const left = await drawn();
 await untilDrawn(() => reads.length === 6, 'the lists of a Library drawn again');
 const out = reads.slice(3).find(read => read.list === 'images:')!;
 expect(out.signal?.aborted).toBe(false);
 await left.unmount();
 expect(out.signal?.aborted).toBe(true);
});

// #5072: an act that is never answered held its button for good. Past the time the server gives it, it may have been done.
/** The Library's lists from `lists`, and each act, held until the test answers it. */
const heldActs = (lists: Record<string, Row[]>) => {
 const acts: { method: string, signal?: AbortSignal | null, answer: (response: Response) => void }[] = []; const reads: string[] = [];
 vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
  if (init?.method) return new Promise<Response>(answer => { acts.push({ method: init.method!, signal: init.signal, answer }); });
  const query = new URL(input, 'http://localhost').searchParams;
  if (query.get('root') === 'work') reads.push(query.get('folder') ?? '');
  return Promise.resolve(Response.json({ entries: query.get('root') === 'work' ? lists[query.get('folder') ?? ''] : [] }));
 });
 return { acts, reads };
};
const alertSays = (words: string) => [...document.querySelectorAll('[role="alert"]')].some(line => line.textContent?.includes(words));
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(one => one.textContent === name || one.getAttribute('aria-label') === name)!;
const file = (name: string): Row => ({ name, isFolder: false, size: 12, time: at, files: null, latest: null });
const pick = (screen: Awaited<ReturnType<typeof drawn>>, picked: File) => {
 const input = screen.container.querySelector<HTMLInputElement>('input[type=file]')!; const files = new DataTransfer(); files.items.add(picked);
 input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true }));
};
const stopped = () => new Response(new ReadableStream({ start: body => body.enqueue(new TextEncoder().encode('{"')) }), { status: 409 });

test('a delete that is never answered says the file may be deleted, reads the folder again and can be asked again', async () => {
 const lists = { '': [file('brief.md'), file('plan.md')] }; const { acts, reads } = heldActs(lists); fakeClock();
 const screen = await drawn();
 await untilDrawn(() => says('brief.md'), 'the Library');
 button('Delete brief.md').click(); await untilDrawn(() => !!button('Delete'), 'the question'); button('Delete').click();
 await untilDrawn(() => acts.length === 1, 'the delete');
 await vi.advanceTimersByTimeAsync(149_000);
 expect(alertSays('may be deleted'), 'a slow answer is still waited for').toBe(false);
 expect(acts[0].signal?.aborted).toBe(false);
 lists[''] = [file('plan.md')];
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => alertSays('“brief.md” may be deleted') && !button('Delete brief.md'), 'what became of the delete, over the folder read again');
 expect(acts[0].signal?.aborted).toBe(true); expect(reads).toHaveLength(2);
 button('Delete plan.md').click(); await untilDrawn(() => !!button('Delete'), 'the question asked again');
 expect(alertSays('may be deleted')).toBe(false);
 button('Delete').click(); await untilDrawn(() => acts.length === 2, 'the delete asked again');
 // A refusal whose words stop before their end is given up on too.
 acts[1].answer(stopped());
 await vi.advanceTimersByTimeAsync(150_000);
 await untilDrawn(() => alertSays('“plan.md” may be deleted'), 'what became of the second delete');
 await screen.unmount();
});

test('an upload that is never answered has the time its bytes take, says the file may be uploaded, reads the folder again and Add can be pressed again', async () => {
 const lists = { '': [file('brief.md')] }; const { acts, reads } = heldActs(lists); fakeClock();
 const screen = await drawn();
 await untilDrawn(() => says('brief.md'), 'the Library');
 // 3,200,000 bytes are 100 seconds of a weak phone line.
 pick(screen, new File([new Uint8Array(3_200_000)], 'film.mp4'));
 await untilDrawn(() => acts.length === 1 && button('Add').getAttribute('aria-disabled') === 'true', 'the upload');
 await vi.advanceTimersByTimeAsync(249_000);
 expect(acts[0].signal?.aborted, 'a slow line is still waited for').toBe(false);
 lists[''] = [file('brief.md'), file('film.mp4')];
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => alertSays('“film.mp4” may be uploaded') && !!button('Delete film.mp4'), 'what became of the upload, over the folder read again');
 expect(acts[0].signal?.aborted).toBe(true); expect(reads).toHaveLength(2);
 expect(button('Add').hasAttribute('aria-disabled')).toBe(false);
 pick(screen, new File(['x'], 'next.md'));
 await untilDrawn(() => acts.length === 2, 'the next upload');
 expect(alertSays('may be uploaded')).toBe(false);
 await screen.unmount();
});

test('a new folder that is never answered says it may be made, reads the folder again and can be asked again', async () => {
 const lists: Record<string, Row[]> = { '': [file('brief.md')] }; const { acts, reads } = heldActs(lists); fakeClock();
 const screen = await drawn();
 await untilDrawn(() => says('brief.md'), 'the Library');
 button('New folder').click(); await untilDrawn(() => !!button('Make folder'), 'the form');
 const name = document.querySelector<HTMLInputElement>('.lib-confirm input')!;
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'drafts'); name.dispatchEvent(new Event('input', { bubbles: true }));
 await untilDrawn(() => !button('Make folder').disabled, 'the name'); button('Make folder').click();
 await untilDrawn(() => acts.length === 1, 'the folder asked for');
 await vi.advanceTimersByTimeAsync(149_000);
 expect(acts[0].signal?.aborted, 'a slow answer is still waited for').toBe(false);
 lists[''] = [file('brief.md'), { name: 'drafts', isFolder: true, size: null, time: null, files: 0, latest: null }];
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => alertSays('the folder “drafts” may be made') && !!button('Delete drafts'), 'what became of the folder, over the list read again');
 expect(acts[0].signal?.aborted).toBe(true); expect(reads).toHaveLength(2);
 button('Make folder').click();
 await untilDrawn(() => acts.length === 2, 'the folder asked for again');
 await screen.unmount();
});

test('a new folder’s name keeps the keyboard while it is made, and once made the keyboard is on New folder', async () => {
 const lists: Record<string, Row[]> = { '': [file('brief.md')] }; const { acts } = heldActs(lists);
 const screen = await drawn();
 await expect.poll(() => says('brief.md')).toBe(true);
 button('New folder').click(); await expect.poll(() => !!document.querySelector('.lib-confirm input')).toBe(true);
 const name = document.querySelector<HTMLInputElement>('.lib-confirm input')!; await expect.poll(() => document.activeElement).toBe(name);
 await userEvent.keyboard('drafts{Enter}'); await expect.poll(() => acts.length).toBe(1);
 expect(document.activeElement).toBe(name); expect(name.readOnly).toBe(true);
 lists[''] = [file('brief.md'), { name: 'drafts', isFolder: true, size: null, time: null, files: 0, latest: null }];
 acts[0].answer(Response.json({}));
 await expect.poll(() => document.querySelector('.lib-confirm')).toBeNull();
 await expect.poll(() => document.activeElement?.textContent).toBe('New folder');
 await screen.unmount();
});

test('Add and the delete question keep the keyboard while their act is out, and a refused delete leaves it on its button', async () => {
 const lists: Record<string, Row[]> = { '': [file('brief.md')] }; const { acts } = heldActs(lists);
 const screen = await drawn();
 await expect.poll(() => says('brief.md')).toBe(true);
 button('Add').focus(); pick(screen, new File(['x'], 'next.md'));
 await expect.poll(() => acts.length).toBe(1);
 expect(document.activeElement).toBe(button('Add'));
 acts[0].answer(Response.json({}));
 await expect.poll(() => button('Add').hasAttribute('aria-disabled')).toBe(false);
 expect(document.activeElement).toBe(button('Add'));
 button('Delete brief.md').click(); await expect.poll(() => !!button('Delete')).toBe(true);
 button('Delete').focus(); await userEvent.keyboard('{Enter}'); await expect.poll(() => acts.length).toBe(2);
 expect(document.activeElement).toBe(button('Delete'));
 acts[1].answer(Response.json({ error: 'agentLibraryNotEmpty' }, { status: 409 }));
 await expect.poll(() => !!document.querySelector('.lib-confirm [role=alert]')).toBe(true);
 expect(document.activeElement).toBe(button('Delete'));
 await screen.unmount();
});

test('an act that is never answered is said where the reader is, once they have left the Library', async () => {
 const { acts } = heldActs({ '': [file('brief.md')] }); fakeClock();
 const screen = await drawn();
 await untilDrawn(() => says('brief.md'), 'the Library');
 button('Delete brief.md').click(); await untilDrawn(() => !!button('Delete'), 'the question'); button('Delete').click();
 await untilDrawn(() => acts.length === 1, 'the delete');
 await screen.unmount();
 expect(acts[0].signal?.aborted, 'leaving does not call the act back').toBe(false);
 await vi.advanceTimersByTimeAsync(150_000);
 await untilDrawn(() => toast.mock.calls.some(call => String(call[0]).includes('“brief.md” may be deleted')), 'the notice');
});
