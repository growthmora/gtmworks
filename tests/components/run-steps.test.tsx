import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { RunStep, RunSteps } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// design-reference: threads['th-meta'] m3, its four steps in 41 seconds, the third one skipped there; here each is a
// tool's name and the Engine's preview, and that one a call the Engine reported failed (#1640).
const four: RunStep[] = [
 { tool: 'meta_ads', preview: 'campaign results August to October', state: 'done' },
 { tool: 'meta_ads', preview: 'saved audiences', state: 'done' },
 { tool: 'ga4', preview: null, state: 'failed' },
 { tool: 'sheets', preview: 'budget split over 30 days', state: 'done' }
];
const at = '2026-06-10T10:14:00Z';
const record = (steps?: RunSteps): ConversationRecord => ({
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Ads', face: 'c-1' },
 messages: [
  { id: 1, author: 'person', author_name: 'Omar', body: 'Plan the December campaign', created_at: at },
  { id: 2, author: 'agent', author_name: 'Ads', body: 'I read the last three campaigns.', created_at: at, ...(steps ? { steps } : {}) }
 ],
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false
});
const drawn = (steps?: RunSteps) => render(<><div><div className="gw" style={{ background: 'var(--gw-bg-chrome)' }}><div className="chat">
 <ConversationTurns slug="pq-learning" company="co-1" record={record(steps)} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></div></>);
const lineOf = () => document.querySelector<HTMLButtonElement>('.steps__toggle')!;
const card = () => document.getElementById(lineOf().getAttribute('aria-controls') ?? '')!;
const openCard = async () => { await expect.poll(lineOf).toBeTruthy(); lineOf().click(); await expect.poll(() => card().querySelector('li')).not.toBeNull(); };
const rows = () => [...card().querySelectorAll<HTMLElement>('.step')];
// WCAG's contrast from the colours the browser draws with: a failed Step's danger text must keep 4.5:1.
const rgba = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
const luminance = (color: number[]) => { const [r, g, b] = color.slice(0, 3).map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (color: string, background: string) => { const [x, y] = [luminance(rgba(color)), luminance(rgba(background))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('a reply\'s line stands under its sender line and over its words, and pressing it opens and closes its card, a row for each call', async () => {
 const screen = await drawn({ list: four, seconds: 41 });
 const button = screen.getByRole('button', { name: 'Used 4 tools, 1 failed', exact: true });
 await expect.element(button).toBeVisible();
 expect(button.element().closest('.steps')?.previousElementSibling?.className, 'right after the sender line').toBe('sender');
 expect(button.element().closest('.steps')?.nextElementSibling?.className, 'and before the bubble').toContain('bubble--agent');
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 expect(card().hidden).toBe(true);
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 expect(card().hidden).toBe(false);
 expect(rows().map(item => item.querySelector('.step__label')?.textContent)).toEqual(four.map(step => step.preview ? `${step.tool} ${step.preview}` : step.tool));
 expect(rows().map(item => item.querySelector('.step__state')?.textContent ?? null), 'a call that went well says no state').toEqual([null, null, 'Failed', null]);
 expect(document.activeElement).toBe(button.element());
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 expect(card().hidden).toBe(true);
});

// #1640, #5660: a failed call says so in its row, and its error once it is opened.
test('a failed Step\'s "Failed" and its error keep WCAG AA\'s 4.5:1 on the chat, and the error wraps inside the column', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{"state":"notNow"}', { status: 503 })));
 const error = 'sandbox returned non-image data for \'/opt/data/work/course.png\'';
 await drawn({ list: [{ tool: 'vision_analyze', preview: null, state: 'failed', error }], seconds: 41 });
 await openCard();
 expect(card().textContent, 'not said before it is opened').toBe('Looked at an image Failed');
 rows()[0].querySelector('button')!.click();
 await expect.poll(() => rows()[0].querySelector('.sdet__sum--fail')?.textContent).toBe(error);
 const background = getComputedStyle(document.querySelector('.gw')!).backgroundColor;
 for (const selector of ['.step__state--fail', '.sdet__sum--fail']) expect(contrast(getComputedStyle(document.querySelector(selector)!).color, background), selector).toBeGreaterThanOrEqual(4.5);
 const shown = rows()[0].querySelector<HTMLElement>('.sdet__sum--fail span')!;
 expect([shown.dir, getComputedStyle(shown).overflowWrap]).toEqual(['auto', 'anywhere']);
});

test('the card opens and closes by keyboard, Enter and Space alike, and the focus stays on the line', async () => {
 const screen = await drawn({ list: four, seconds: 41 });
 const button = screen.getByRole('button', { name: 'Used 4 tools, 1 failed' });
 // From the person's message's Copy (#1477), the next stop is the reply's line.
 (screen.getByRole('toolbar', { name: /your/ }).getByRole('button').element() as HTMLElement).focus();
 await userEvent.keyboard('{Tab}');
 expect(document.activeElement).toBe(button.element());
 for (const [key, open] of [['{Enter}', true], [' ', false], [' ', true]] as const) {
  await userEvent.keyboard(key);
  await expect.element(button).toHaveAttribute('aria-expanded', String(open));
  expect(card().hidden).toBe(!open);
 }
 expect(document.activeElement).toBe(button.element());
});

test.each<[string, RunSteps | undefined]>([['no steps', undefined], ['a Run that reported none', { list: [], seconds: 41 }]])('a reply with %s shows no button', async (_, steps) => {
 const screen = await drawn(steps);
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 expect(screen.container.querySelector('.steps')).toBeNull();
 // Copy under each message is its own row (#1477): no other button.
 expect(screen.getByRole('button').elements().filter(button => !button.closest('[role=toolbar]'))).toEqual([]);
});

test('a step whose end the Engine never reported shows its row with no state', async () => {
 await drawn({ list: [{ tool: 'terminal', preview: null, state: 'started' }, four[0]], seconds: 41 });
 await openCard();
 expect(rows().map(row => row.textContent)).toEqual(['Ran a command', 'meta_ads campaign results August to October']);
});

// #1329: a call Hermes labelled reads as its label, in Hermes's own words; pressing it shows the raw
// detail beneath (the tool and the Engine's preview), and pressing again folds
// it. #1475: in a person's own Conversation every Step opens, to what the session holds of it;
// while that cannot be read it opens to its raw line alone, as #1329 drew it.
test('a labelled step reads Hermes\'s label and opens to its raw detail', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{"state":"notNow"}', { status: 503 })));
 const labelled: RunStep[] = [
  { tool: 'connectors__gmail__send_email', preview: 'Hello Mona', state: 'done', label: 'Gmail · send email' },
  { tool: 'web_search', preview: 'Excel courses', state: 'failed', label: 'Searching the web' },
  { tool: 'tool_search', preview: 'schedule', state: 'done', label: 'Searching tools · schedule' },
  { tool: 'terminal', preview: 'whoami + 2 commands', state: 'done' }
 ];
 const screen = await drawn({ list: labelled, seconds: 41 });
 await openCard();
 const raw = (item: Element) => item.querySelector<HTMLElement>('.sdet');
 expect(rows().map(item => item.querySelector('.step__open')?.textContent), 'what a label says already is not said again').toEqual(['Gmail · send email Hello Mona', 'Searching the web Excel courses Failed', 'Searching tools · schedule', 'Ran a command whoami + 2 commands']);
 expect(rows().map(raw)).toEqual([null, null, null, null]);
 const open = screen.getByRole('button', { name: 'Gmail · send email Hello Mona', exact: true });
 await expect.element(open).toHaveAttribute('aria-expanded', 'false');
 await open.click();
 await expect.element(open).toHaveAttribute('aria-expanded', 'true');
 await expect.poll(() => raw(rows()[0])?.textContent).toBe('connectors__gmail__send_email · Hello Mona');
 expect(document.getElementById(open.element().getAttribute('aria-controls') ?? '')).toBe(raw(rows()[0]));
 expect(raw(rows()[1]), 'the others stay folded').toBeNull();
 await userEvent.keyboard('{Enter}');
 await expect.element(open).toHaveAttribute('aria-expanded', 'false');
 expect(raw(rows()[0])).toBeNull();
});

// #1475 (spec #1460 B6; design-reference-conversation 5-reading-a-reply.html "Steps"): a Step of a reply opens to what the
// Engine's session holds of it, read when it is pressed: the parts that matter for its kind, each with Copy that copies
// exactly that part, the links it found, and its arguments and raw answer one more press away.
const detail = (index: number) => ({
 0: { fields: [{ name: 'query', text: 'accounting courses Cairo' }], links: ['https://example.com/courses', 'https://example.org/prices'],
  args: '{\n  "query": "accounting courses Cairo"\n}', answer: '{\n  "data": "…"\n}', error: null, seconds: 2.4 },
 1: { fields: [{ name: 'command', text: 'ls -la /work' }, { name: 'output', text: 'total 8\nreport.md' }], links: [], args: '{\n  "command": "ls -la /work"\n}', answer: '{\n  "output": "total 8"\n}', error: null, seconds: null },
 2: { fields: [{ name: 'link', text: 'https://example.com/gone' }], links: [], args: '{}', answer: '{\n  "error": "404 Not Found"\n}', error: '404 Not Found', seconds: null },
 3: { fields: [], links: [], args: '{\n  "id": 7\n}', answer: '{\n  "ok": true\n}', error: null, seconds: null }
} as Record<number, object>)[index];
const opened: RunStep[] = [
 { tool: 'web_search', preview: 'accounting courses Cairo', state: 'done', label: 'Searched the web' },
 { tool: 'terminal', preview: 'ls -la /work', state: 'done' },
 { tool: 'web_extract', preview: null, state: 'failed' },
 { tool: 'clock', preview: null, state: 'done' }
];
// A Step's own read, and none other: the Conversation's knowledge-pages part (#2064) answers empty here, so it is never
// counted as an opened Step's read.
const reading = () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (!String(url).includes('/api/conversation-step')) return Response.json({ data: { state: 'none', pages: [] } });
  asked.push(url);
  const step = Number(new URL(url, 'http://x').searchParams.get('step'));
  return new Response(JSON.stringify({ state: 'found', detail: detail(step) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
 }));
 return asked;
};
const press = async (screen: Awaited<ReturnType<typeof drawn>>, name: string) => {
 const button = screen.getByRole('button', { name, exact: true });
 await button.click();
 const panel = document.getElementById(button.element().getAttribute('aria-controls') ?? '')!;
 await expect.poll(() => panel?.querySelector('.fld, .sdet__sum, .sdet__raw')).not.toBeNull();
 return panel;
};
const names = (panel: Element) => [...panel.querySelectorAll(':scope > .fld .fld__n')].map(name => name.textContent);
const copies: string[] = [];
const clipboard = () => { copies.length = 0; vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async text => { copies.push(text); }); };

test.each([
 ['en', ['Query', 'Links'], 'Arguments and raw answer', ['Arguments', 'Raw answer'], 'Copy the query', 'Copied the query']
] as const)('in the %s interface, a search Step opens to its query and links, each copied exactly, its raw call one press away', async (language, fields, rawWords, rawFields, copy, copied) => {
 const asked = reading(); clipboard();
 const screen = await drawn({ list: opened, seconds: 41 });
 await openCard();
 const panel = await press(screen, 'Searched the web accounting courses Cairo');
 expect(asked).toEqual(['/api/conversation-step?company=co-1&conversation=cv-1&reply=2&step=0']);
 expect(names(panel)).toEqual(fields);
 expect(panel.querySelector('.fld .code')?.textContent).toBe('accounting courses Cairo');
 expect([...panel.querySelectorAll('.links a')].map(link => [link.textContent, link.getAttribute('href')])).toEqual([
  ['example.com/courses', 'https://example.com/courses'], ['example.org/prices', 'https://example.org/prices']]);
 const copyQuery = screen.getByRole('button', { name: copy, exact: true });
 await copyQuery.click();
 await expect.element(screen.getByRole('button', { name: copied, exact: true })).toBeVisible();
 const links = panel.querySelectorAll<HTMLButtonElement>('.links .copy');
 links[1].click();
 await expect.poll(() => copies).toEqual(['accounting courses Cairo', 'https://example.org/prices']);
 const more = screen.getByRole('button', { name: rawWords, exact: true });
 const raw = document.getElementById(more.element().getAttribute('aria-controls') ?? '')!;
 expect(raw.hidden).toBe(true);
 await more.click();
 expect(raw.hidden).toBe(false);
 expect([...raw.querySelectorAll('.fld__n')].map(name => name.textContent)).toEqual(rawFields);
 (raw.querySelectorAll<HTMLButtonElement>('.copy')[0]).click();
 await expect.poll(() => copies.at(-1)).toBe('{\n  "query": "accounting courses Cairo"\n}');
 expect(panel.querySelector('.sdet__meta')?.textContent).toBe('Searched the web · accounting courses Cairo · 2 sec');
});

test('a command opens to its command and its output, each copied exactly; a call with nothing else to its arguments and raw answer at once', async () => {
 reading(); clipboard();
 const screen = await drawn({ list: opened, seconds: 41 });
 await openCard();
 const command = await press(screen, 'Ran a command ls -la /work');
 expect(names(command)).toEqual(['Command', 'Output']);
 await screen.getByRole('button', { name: 'Copy the output', exact: true }).click();
 await screen.getByRole('button', { name: 'Copy the command', exact: true }).click();
 await expect.poll(() => copies).toEqual(['total 8\nreport.md', 'ls -la /work']);
 expect(command.querySelector('.code.term')?.textContent, 'a command\'s output is terminal text').toBe('total 8\nreport.md');
 const bare = await press(screen, 'clock');
 expect(names(bare)).toEqual(['Arguments', 'Raw answer']);
 expect(bare.querySelector('.sdet__raw')).toBeNull();
});

test('a failed Step shows the error it answered', async () => {
 reading();
 const screen = await drawn({ list: opened, seconds: 41 });
 await openCard();
 const panel = await press(screen, 'Read a page Failed');
 expect(panel.querySelector('.sdet__sum--fail')?.textContent).toBe('404 Not Found');
 expect(panel.closest('.step')?.querySelector('.step__state')?.textContent).toBe('Failed');
});

test('a Step of a Team chat\'s reply opens from the Team chat\'s own read, never a private Conversation\'s, with no knowledge line', async () => {
 const fetched = vi.fn(async (url: string) => String(url).includes('/api/settings-parts') ? Response.json({ data: { state: 'found', pages: ['products'] } })
  : String(url).includes('/api/team-chat-step') ? Response.json({ state: 'found', detail: detail(1) }) : new Response('{}', { status: 404 }));
 vi.stubGlobal('fetch', fetched);
 const screen = await render(<><div className="gw"><div className="chat">
  <ConversationTurns slug="pq-learning" company="co-1" record={record({ list: opened, seconds: 41 })} writer asked={() => {}} live={{ view: null, reply: '', working: false }} names/></div></div></>);
 await openCard();
 expect(names(await press(screen, 'Ran a command ls -la /work'))).toEqual(['Command', 'Output']);
 expect(fetched.mock.calls.map(([url]) => String(url)).filter(url => url.includes('-step'))).toEqual([`/api/team-chat-step?company=co-1&agent=cv-1&reply=2&step=${opened.length - 2}`]);
 expect(document.querySelector('.steps__note')).toBeNull();
});

test('a Step whose read did not answer is read again when it is opened again', async () => {
 let tries = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/api/settings-parts') ? Response.json({ data: { state: 'none', pages: [] } })
  : ++tries === 1 ? new Response('{"state":"notNow"}', { status: 503 })
  : new Response(JSON.stringify({ state: 'found', detail: detail(1) }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 const screen = await drawn({ list: opened, seconds: 41 });
 await openCard();
 const button = screen.getByRole('button', { name: 'Ran a command ls -la /work', exact: true });
 await button.click();
 const panel = () => document.getElementById(button.element().getAttribute('aria-controls') ?? '');
 await expect.poll(() => tries).toBe(1);
 await expect.poll(() => panel()?.textContent).toBe('Ran a command · ls -la /work');
 await button.click();
 await button.click();
 await expect.poll(() => panel() ? names(panel()!) : []).toEqual(['Command', 'Output']);
 expect(tries).toBe(2);
});

// A file tool's subject is one path: the file name is read in its own direction, so its beginning shows and the cut comes
// at its end, an Arabic name as an English one. A command keeps its one left-to-right line.
test('a file Step\'s long name shows its beginning and is cut at its end, in Arabic as in English', async () => {
 const names = ['Marketing plan final version for January and the months after.md', '\u0627\u0644\u0642\u0627\u062f\u0645 \u0627\u0644\u0646\u0633\u062e\u0629 \u0627\u0644\u0646\u0647\u0627\u0626\u064a\u0629 \u0644\u0644\u062e\u0637\u0629 \u0627\u0644\u062a\u0633\u0648\u064a\u0642\u064a\u0629 \u0644\u0634\u0647\u0631 \u064a\u0646\u0627\u064a\u0631 \u0648\u0645\u0627 \u0628\u0639\u062f\u0647.md', 'Marketing plan final version for February and the months after.md'];
 const folders = ['drafts/', 'drafts/', '\u0645\u0633\u0648\u062f\u0627\u062a/'];
 await render(<><div className="gw" style={{ width: 360 }}><div className="chat">
  <ConversationTurns slug="pq-learning" company="co-1" record={record({ list: names.map((name, at) => ({ tool: 'read_file', preview: folders[at] + name, state: 'done' })), seconds: 4 })} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></>);
 await openCard();
 for (const [at, name] of names.entries()) {
  const subject = rows()[at].querySelector<HTMLElement>('.step__subject')!;
  expect(subject.textContent).toBe(folders[at] + name);
  const box = subject.getBoundingClientRect();
  const walker = document.createTreeWalker(subject, NodeFilter.SHOW_TEXT);
  let shown = ''; let node; let before = subject.textContent!.indexOf(name);
  while ((node = walker.nextNode())) for (let i = 0; i < node.textContent!.length; i++) {
   if (before > 0) { before--; continue; }
   const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
   const clip = node.parentElement!.closest<HTMLElement>('.step__name') ?? subject; const glyph = range.getBoundingClientRect(), room = clip.getBoundingClientRect();
   if (glyph.left >= Math.max(box.left, room.left) - 1 && glyph.right <= Math.min(box.right, room.right) + 1) shown += node.textContent![i];
  }
  expect(shown.startsWith(name.slice(0, 6)), `the beginning of ${name}: ${shown}`).toBe(true);
  expect(shown.endsWith('.md'), 'the cut is at its end').toBe(false);
  expect(rows()[at].scrollWidth).toBeLessThanOrEqual(rows()[at].clientWidth);
 }
});
