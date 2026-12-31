import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AgentLibrary } from '@/app/agent-library';
import { FilePreview } from '@/app/file-preview';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/shell.css';

vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));

// #195, design-reference: openPreview, previewBodyHTML, the #preview close handler, closeDlg, toast. A file's row opens a
// read-only dialog with the keyboard on Download; a raster is a picture, text and Markdown are plain text, a CSV is a
// table, an Excel workbook's first sheet is the same table (#1641), and a vector image or a page is never drawn. The
// close button, Escape and a press on the backdrop each close it and give the row its keyboard back, and the download is
// the row's own file with the reference's toast.
type Row = { name: string, isFolder: boolean, size: number | null, time: string | null, files: number | null, latest: string | null };
type Body = { name: string, kind: 'image' | 'text' | 'table' | 'sheet' | 'none', type: string, byteSize: number, truncated: boolean, text: string | null,
 sheet?: { head: string[] | null, rows: string[][], total: number, sheets: number } };
const at = '2026-11-18T09:37:00.000Z';
const script = '# Notes\n\n<script>alert("x")</script>\n';
const rows: Row[] = [
 { name: 'brief.md', isFolder: false, size: 19, time: at, files: null, latest: null },
 { name: 'notes.md', isFolder: false, size: script.length, time: at, files: null, latest: null },
 { name: 'long.txt', isFolder: false, size: 614400, time: at, files: null, latest: null },
 { name: 'q3.csv', isFolder: false, size: 26, time: at, files: null, latest: null },
 { name: 'posts.csv', isFolder: false, size: 208, time: at, files: null, latest: null },
 { name: 'course-plan.xlsx', isFolder: false, size: 5662, time: at, files: null, latest: null },
 { name: 'shot.png', isFolder: false, size: 4096, time: at, files: null, latest: null },
 { name: 'logo.svg', isFolder: false, size: 29, time: at, files: null, latest: null },
 { name: 'kept.md', isFolder: false, size: 12, time: at, files: null, latest: null },
 { name: 'plan.csv', isFolder: false, size: 300, time: at, files: null, latest: null },
 { name: 'week.csv', isFolder: false, size: 120, time: at, files: null, latest: null },
 { name: 'big.csv', isFolder: false, size: 614400, time: at, files: null, latest: null },
];
// #1604: Lead's 14-day plan, a week of it, and a CSV the Engine cut by size, whose whole row count is not known.
const days = (count: number) => `day,post\n${Array.from({ length: count }, (_, at) => `2026-12-${String(at + 5).padStart(2, '0')},Post ${at + 1}\n`).join('')}`;
const bodies: Record<string, Body> = {
 'brief.md': { name: 'brief.md', kind: 'text', type: 'text/markdown', byteSize: 19, truncated: false, text: '# Brief\n\nSell more.\n' },
 'notes.md': { name: 'notes.md', kind: 'text', type: 'text/markdown', byteSize: script.length, truncated: false, text: script },
 'long.txt': { name: 'long.txt', kind: 'text', type: 'text/plain', byteSize: 614400, truncated: true, text: 'a'.repeat(512 * 1024) },
 'q3.csv': { name: 'q3.csv', kind: 'table', type: 'text/csv', byteSize: 26, truncated: false, text: 'name,spend\nA,10\nB,20\n' },
 'posts.csv': { name: 'posts.csv', kind: 'table', type: 'text/csv', byteSize: 208, truncated: false, text: '\uFEFFالتاريخ,اليوم,المنصة,الفكرة,الكابشن\n2026-12-05,السبت,LinkedIn,Excel في أسبوعين,"أول درس: الجداول، من غير ما تحفظ ولا معادلة."\n' },
 'course-plan.xlsx': { name: 'course-plan.xlsx', kind: 'sheet', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', byteSize: 5662, truncated: false, text: null,
  sheet: { head: ['Lecture', 'Date', 'Price'], rows: [['1', '2027-01-04', '299'], ['2', '2027-01-11', '299'], ['3', '2027-01-18', '299'], ['4', '2027-01-25', '299']], total: 9, sheets: 4 } },
 'shot.png': { name: 'shot.png', kind: 'image', type: 'image/png', byteSize: 4096, truncated: false, text: null },
 'plan.csv': { name: 'plan.csv', kind: 'table', type: 'text/csv', byteSize: 300, truncated: false, text: days(14) },
 'week.csv': { name: 'week.csv', kind: 'table', type: 'text/csv', byteSize: 120, truncated: false, text: days(7) },
 'big.csv': { name: 'big.csv', kind: 'table', type: 'text/csv', byteSize: 614400, truncated: true, text: days(20) },
 'logo.svg': { name: 'logo.svg', kind: 'none', type: 'image/svg+xml', byteSize: 29, truncated: false, text: null },
};
const engine = () => vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
 const url = new URL(String(input), 'http://localhost');
 if (url.pathname === '/api/agent-files/preview') {
  // The work sandbox that holds kept.md's bytes is stopped (#395): the Engine listed it, but cannot read it.
  if (url.searchParams.get('name') === 'kept.md') return new Response(JSON.stringify({ error: 'workSandboxNotRunning' }), { status: 503 });
  const body = bodies[url.searchParams.get('name') ?? ''];
  return body ? new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
   : new Response(JSON.stringify({ error: 'agentLibraryMissing' }), { status: 404 });
 }
 return new Response(JSON.stringify({ folder: '', entries: url.searchParams.get('root') === 'images' ? [] : rows }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); toast.mockClear(); });

const drawn = () => render(<>
 <div className="gw"><div className="details is-open">
  <AgentLibrary company="co-1" slug="pq-learning" agent="ag-1" name="Lead"/>
 </div></div>
</>);
const dialog = () => document.querySelector<HTMLDialogElement>('dialog.pv');
const fileRow = (screen: Awaited<ReturnType<typeof drawn>>, name: string) => screen.getByRole('button', { name: new RegExp(`^${name.replaceAll('.', '\\.')}`) });
const open = async (screen: Awaited<ReturnType<typeof drawn>>, name: string) => {
 const row = fileRow(screen, name);
 await expect.element(row).toBeVisible();
 await row.click();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 return row;
};
// The reference's leave is drawn first, then the dialog is gone and the row has the keyboard.
const closedBack = async (screen: Awaited<ReturnType<typeof drawn>>, name: string) => {
 const row = fileRow(screen, name);
 await expect.poll(() => dialog()).toBeNull();
 await expect.element(row).toHaveFocus();
};

test('a file\'s row opens the preview with the keyboard on Download, and the close button, Escape and a press on the backdrop each give it back to the row', async () => {
 await page.viewport(1280, 900);
 engine();
 const screen = await drawn();
 const row = await open(screen, 'brief.md');
 // Its head is the file over the Agent, its time and its size; its foot says it is read-only, beside Download.
 await expect.element(screen.getByRole('heading', { name: 'brief.md' })).toBeVisible();
 expect(dialog()!.textContent).toContain('Lead');
 expect(dialog()!.textContent).toContain('19 B');
 await expect.element(screen.getByText('Read only. For edits, ask Lead in the chat.')).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Download' })).toHaveFocus();
 // The leave on a fake clock (#579), pressed in the page itself, since a driver click's round trip can outlast the 190 ms.
 fakeClock();
 (screen.getByRole('button', { name: 'Close' }).element() as HTMLButtonElement).click();
 await vi.advanceTimersByTimeAsync(0);
 expect(dialog()!.classList.contains('is-closing'), 'the leave is drawn first').toBe(true);
 await vi.advanceTimersByTimeAsync(189);
 expect(dialog()!.open, 'the dialog stays for the whole leave').toBe(true);
 await vi.advanceTimersByTimeAsync(1);
 expect(dialog()?.open ?? false, 'it is gone once the leave has run').toBe(false);
 vi.useRealTimers();
 await closedBack(screen, 'brief.md');
 // The same row opens it again, and Escape closes it.
 await row.click();
 await expect.element(screen.getByRole('link', { name: 'Download' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await closedBack(screen, 'brief.md');
 // And a press on the backdrop, which is the part of the window the dialog does not cover.
 await fileRow(screen, 'brief.md').click();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await page.elementLocator(dialog()!).click({ position: { x: -20, y: 20 } });
 await closedBack(screen, 'brief.md');
});

test('Escape in the preview closes it without reaching the details panel behind it', async () => {
 await page.viewport(1280, 900);
 engine();
 const screen = await drawn();
 // A listener where the details panel keeps its own Escape (DetailsShell).
 const seen: string[] = [];
 const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') seen.push(event.key); };
 document.addEventListener('keydown', listener);
 try {
  await open(screen, 'brief.md');
  await userEvent.keyboard('{Escape}');
  await closedBack(screen, 'brief.md');
  expect(seen, 'the dialog kept its Escape').toHaveLength(0);
 } finally { document.removeEventListener('keydown', listener); }
});

test('a PNG is drawn as a picture from its download route, in the dialog and in its head, while a vector image is never drawn: its icon and Download only', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'shot.png');
 const image = screen.getByRole('img', { name: 'shot.png' });
 await expect.element(image).toBeVisible();
 expect(image.element().getAttribute('src')).toBe('/c/pq-learning/agent-files/ag-1?name=shot.png');
 expect(dialog()!.querySelector('pre, table')).toBeNull();
 // The head draws the same picture, as the reference's libThumb does for a raster.
 const head = dialog()!.querySelector<HTMLImageElement>('.modal__head .lib-thumb img');
 expect(head?.getAttribute('src')).toBe('/c/pq-learning/agent-files/ag-1?name=shot.png');
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => dialog()).toBeNull();
 // An SVG carries no content at all: no image, no text, just the icon and Download.
 await open(screen, 'logo.svg');
 await expect.poll(() => dialog()!.querySelector('.pv-none')?.textContent).toBe('logo.svg');
 expect(dialog()!.querySelector('img, pre, table, svg.pv-img')).toBeNull();
 expect(dialog()!.querySelector('.modal__head .lib-thumb svg')).not.toBeNull();
 await expect.element(screen.getByRole('link', { name: 'Download' })).toBeVisible();
});

test('text and Markdown are plain text in their own direction, a script tag stays text, and a file over the limit says how big it is', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'brief.md');
 await expect.poll(() => dialog()!.querySelector('pre.pv-text')?.textContent).toBe('# Brief\n\nSell more.\n');
 const brief = dialog()!.querySelector('pre.pv-text');
 expect(brief?.getAttribute('dir')).toBe('auto');
 expect(dialog()!.querySelector('.pv-more')).toBeNull();
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => dialog()).toBeNull();
 // Markdown holding a script tag is never drawn as HTML.
 await open(screen, 'notes.md');
 await expect.poll(() => dialog()!.querySelector('pre.pv-text')?.textContent).toBe(script);
 expect(dialog()!.querySelector('script')).toBeNull();
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => dialog()).toBeNull();
 // Over the Engine's limit, the body ends by saying this is the first part and how big the whole file is.
 await open(screen, 'long.txt');
 await expect.element(screen.getByText('This is the first part. The whole file is 600 KB.')).toBeVisible();
 expect(dialog()!.querySelector('pre.pv-text')?.textContent).toHaveLength(512 * 1024);
});

test('a CSV is drawn as a table of its first rows', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'q3.csv');
 await expect.poll(() => dialog()!.querySelectorAll('table th').length).toBe(2);
 const table = dialog()!.querySelector('table');
 expect([...table!.querySelectorAll('th')].map(cell => cell.textContent)).toEqual(['name', 'spend']);
 expect([...table!.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent))).toEqual([['A', '10'], ['B', '20']]);
 await expect.element(screen.getByRole('link', { name: 'Download' })).toBeVisible();
 expect(dialog()!.querySelector('.pv-more'), 'two rows are the whole file').toBeNull();
});

test('a CSV longer than its first rows says how many of how many it shows (#1604)', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'plan.csv');
 await expect.element(screen.getByText('The first 7 of 14 rows.')).toBeVisible();
 expect([...dialog()!.querySelectorAll('table th')].map(cell => cell.textContent)).toEqual(['day', 'post']);
 expect([...dialog()!.querySelectorAll('table tbody tr')].map(row => row.querySelector('td')?.textContent))
  .toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
 expect(dialog()!.textContent).not.toContain('This is the first part');
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => dialog()).toBeNull();
 // A week is drawn whole, and nothing says there is more.
 await open(screen, 'week.csv');
 await expect.poll(() => dialog()!.querySelectorAll('table tbody tr').length).toBe(7);
 expect(dialog()!.querySelector('.pv-more')).toBeNull();
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => dialog()).toBeNull();
 // Cut by size, the whole count is unknown: the body says it is the first part and how big the file is, and counts no rows.
 await open(screen, 'big.csv');
 await expect.element(screen.getByText('This is the first part. The whole file is 600 KB.')).toBeVisible();
 expect(dialog()!.querySelectorAll('table tbody tr')).toHaveLength(7);
 expect(dialog()!.textContent).not.toMatch(/The first \d+ of/);
});

test('an Excel workbook is drawn as its first sheet\'s table, counted, and says when more sheets follow (#1641)', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'course-plan.xlsx');
 await expect.poll(() => dialog()!.querySelectorAll('table th').length).toBe(3);
 const table = dialog()!.querySelector('table')!;
 expect([...table.querySelectorAll('th')].map(cell => cell.textContent)).toEqual(['Lecture', 'Date', 'Price']);
 expect([...table.querySelectorAll('tbody tr')].map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent)))
  .toEqual([['1', '2027-01-04', '299'], ['2', '2027-01-11', '299'], ['3', '2027-01-18', '299'], ['4', '2027-01-25', '299']]);
 // Read whole, the sheet counts its rows and the workbook its sheets, as the box's own sheet preview says.
 await expect.element(screen.getByText('The first 4 of 9 rows. From the first of 4 sheets.')).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Download' })).toBeVisible();
 expect(dialog()!.querySelector('.pv-none')).toBeNull();
});

// Direction follows the chosen language; content keeps its own (#1605): the table runs in the direction of its header's
// first letter, whatever the interface, so its first column is at the start side and the sideways scroll starts there.
const headerRunsRightToLeft = () => {
 const cells = [...dialog()!.querySelectorAll('table th')].map(cell => cell.getBoundingClientRect());
 return cells.every((cell, at) => at === 0 || cell.right <= cells[at - 1].left + 1);
};
test('an Arabic CSV is a right-to-left table in the English interface, its first column at the right', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'posts.csv');
 await expect.poll(() => dialog()!.querySelectorAll('table th').length).toBe(5);
 const table = dialog()!.querySelector('table')!;
 expect(getComputedStyle(table).direction).toBe('rtl');
 expect([...table.querySelectorAll('th')].map(cell => cell.textContent)).toEqual(['التاريخ', 'اليوم', 'المنصة', 'الفكرة', 'الكابشن']);
 expect(headerRunsRightToLeft()).toBe(true);
 const wrap = table.closest('.table-wrap')!.getBoundingClientRect(), first = table.querySelector('th')!.getBoundingClientRect();
 expect(Math.abs(first.right - wrap.right)).toBeLessThanOrEqual(1);
});

test('an English CSV is a left-to-right table in the Arabic interface', async () => {
 engine();
 const screen = await drawn();
 await open(screen, 'q3.csv');
 await expect.poll(() => dialog()!.querySelectorAll('table th').length).toBe(2);
 const table = dialog()!.querySelector('table')!;
 expect(getComputedStyle(table).direction).toBe('ltr');
 const [name, spend] = [...table.querySelectorAll('th')].map(cell => cell.getBoundingClientRect());
 expect(name.right).toBeLessThanOrEqual(spend.left + 1);
});

test('Download in the dialog saves the same file as the row\'s button, with the reference\'s toast', async () => {
 engine();
 const screen = await drawn();
 const rowLink = screen.getByRole('link', { name: 'Download brief.md' });
 await expect.element(rowLink).toBeVisible();
 const rowHref = rowLink.element().getAttribute('href');
 await open(screen, 'brief.md');
 const download = screen.getByRole('link', { name: 'Download' });
 expect(download.element().getAttribute('href')).toBe(rowHref);
 expect(download.element().getAttribute('href')).toBe('/c/pq-learning/agent-files/ag-1?name=brief.md');
 await download.click();
 expect(toast).toHaveBeenCalledWith('Downloading “brief.md”', { icon: 'download' });
});

test('a file whose work sandbox is stopped says so in the preview, and still offers Download', async () => {
 await page.viewport(1280, 900);
 engine();
 const screen = await drawn();
 await open(screen, 'kept.md');
 await expect.element(screen.getByText('This Company’s work sandbox is not running. The install owner can start it from the server.')).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Download' })).toBeVisible();
});

// #5054: a read that is never answered (a phone changed network, a computer slept) held the dialog empty for good. The
// server may take over a minute for a workbook (its folder listed, then a minute for its bytes), so it is waited for longer.
test('a file whose read is never answered says it can’t be read and still offers Download, and one closed first is cancelled', async () => {
 const signals: (AbortSignal | null | undefined)[] = [];
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => { signals.push(init?.signal); return new Promise<Response>(() => {}); });
 fakeClock();
 const file = <FilePreview name="brief.md" read="/api/agent-files/preview?name=brief.md" download="/brief.md" sub={null} readOnly="Read only" onClosed={() => {}}/>;
 const unread = () => document.querySelector('.pv-note')?.textContent === 'This file can’t be read right now, but you can download it. Try again';
 const screen = await render(file);
 await untilDrawn(() => signals.length === 1, 'the read');
 await vi.advanceTimersByTimeAsync(89_000);
 expect(unread(), 'a slow answer is still waited for').toBe(false);
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(unread, 'the file that could not be read');
 expect(signals[0]?.aborted).toBe(true);
 expect(document.querySelector('.modal__foot a')?.getAttribute('href')).toBe('/brief.md');
 await screen.unmount();
 const left = await render(file);
 await untilDrawn(() => signals.length === 2, 'the read of a file opened again');
 expect(signals[1]?.aborted).toBe(false);
 await left.unmount();
 expect(signals[1]?.aborted).toBe(true);
});
