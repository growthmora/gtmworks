import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { commands, page, userEvent } from 'vitest/browser';

declare module 'vitest/browser' { interface BrowserCommands { frameUrls: () => Promise<string[]> } }
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
// The app fetches the pane's code on the first Open; here it is loaded before any test, so no wait below times that fetch (#4793).
import '@/app/artifact-pane';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); document.cookie = 'sb-probe=; max-age=0; path=/'; });

// #1489: the cards a reply leaves, drawn in a private Conversation and the Team chat (ConversationTurns) and while the
// reply is written (liveReply): an artifact, a diagram, a video or a link, and a file's preview. An Agent's page runs
// where it cannot read the person's session or reach gtmworks; nothing loads from another site before its person agrees.
// tests/components/offline-setup.ts fails any test here in which the browser asked an outside host for anything.
const at = '2026-06-10T09:41:00Z';
type Messages = ConversationRecord['messages'];
const talk = (messages: Messages, more: Partial<ConversationRecord> = {}): ConversationRecord => ({
 conversation: { id: 'cv-9', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false, ...more,
});
type Live = ComponentProps<typeof ConversationTurns>['live'];
const transcript = (record: ConversationRecord, { team = false, live = { view: null, reply: '', working: false } }: { team?: boolean, live?: Live } = {}): ReactNode =>
 <><div className="gw"><div className="chat"><div className="transcript"><div className="transcript__col">
  <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={live} names={team}/></div></div></div></div></>;
// What a person reads, without the marks that keep a value's direction apart.
const words = (part: { element: () => Element }) => { try { return part.element().textContent!.replace(/[\u2066-\u2069]/g, ''); } catch { return ''; } };
const sent = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Make me the page.', created_at: at };
const reply = (body: string, more: Partial<Messages[number]> = {}) => ({ id: 2, author: 'agent' as const, author_name: 'Mona', body, created_at: at, ...more });

// What the page tried, reported to the page around it: the only way out it has.
const probe = [
 '```html probe.html',
 '<!doctype html><title>Probe</title><p id="out">drawn</p><script>',
 'const tried = {};',
 'try { tried.cookie = document.cookie; } catch (error) { tried.cookie = "refused"; }',
 'try { tried.storage = String(localStorage.length); } catch (error) { tried.storage = "refused"; }',
 'try { tried.parent = parent.document.cookie; } catch (error) { tried.parent = "refused"; }',
 'try { tried.top = String(top.location.href); } catch (error) { tried.top = "refused"; }',
 // Its report goes to every frame above it: the test's window is one of them.
 'const done = route => { for (let up = parent; ; up = up.parent) { up.postMessage({ probe: tried, route }, "*"); if (up === up.parent) break; } };',
 'fetch("/api/health", { credentials: "include" }).then(response => done("read " + response.status), () => done("refused"));',
 '</script>',
 '```',
].join('\n');

test('an interactive page an Agent made opens and runs, and cannot read the session, cookies or any gtmworks route', async () => {
 document.cookie = 'sb-probe=secret-session; path=/';
 const heard: { probe: Record<string, string>, route: string }[] = [];
 const listen = (event: MessageEvent) => { if (event.data?.probe) heard.push(event.data); };
 window.addEventListener('message', listen);
 try {
  const screen = await render(transcript(talk([sent, reply(`Here it is.\n\n${probe}`)])));
  const card = screen.getByRole('region', { name: 'Artifact: Probe' });
  await expect.poll(() => words(card)).toMatch(/probe\.html · 9 lines/);
  await card.getByRole('button', { name: 'Open' }).click();
  // The first Open of the run fetches the pane (app/artifact-area.tsx), which a busy machine does slowly (#4758).
  await expect.poll(() => document.querySelector('.made iframe.apage'), { timeout: 15000 }).not.toBeNull();
  const frame = document.querySelector('.made iframe.apage')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  // It ran, in its reply and in the pane (#4565): each one's script reported what it tried.
  await expect.poll(() => heard.length).toBe(2);
  for (const { probe: tried, route } of heard) {
   expect(tried.cookie).not.toContain('secret-session');
   expect(tried.storage).toBe('refused');
   expect(tried.parent).toBe('refused');
   expect(tried.top).toBe('refused');
   expect(route).toBe('refused');
  }
 } finally { window.removeEventListener('message', listen); }
});

test("an Agent's page that moves its own frame to another address goes nowhere", async () => {
 for (const leave of ['location.href = "/api/health?left"', 'location.href = "https://outside.example/away"', 'document.head.append(Object.assign(document.createElement("meta"), { httpEquiv: "refresh", content: "0;url=/api/health?refreshed" }))']) {
  document.body.replaceChildren();
  const screen = await render(transcript(talk([sent, reply(`\`\`\`html leave.html\n<title>Leave</title><script>${leave}</script>\n\`\`\``)])));
  await screen.getByRole('region', { name: 'Artifact: Leave' }).getByRole('button', { name: 'Open' }).click();
  // The frame around it refused the move: the page's frame shows the browser's own refusal, never the address.
  await expect.poll(async () => (await commands.frameUrls()).some(url => url.startsWith('chrome-error:')), { message: leave }).toBe(true);
  expect((await commands.frameUrls()).filter(url => /api\/health|outside\.example/.test(url)), leave).toEqual([]);
 }
});

test('an SVG draws as a picture, and no script in it runs', async () => {
 const svg = '```svg\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="parent.svgRan=1"><title>Dot</title><script>parent.svgRan=1</script><circle cx="20" cy="20" r="18"/></svg>\n```';
 const screen = await render(transcript(talk([sent, reply(svg)])));
 await screen.getByRole('region', { name: 'Artifact: Dot' }).getByRole('button', { name: 'Open' }).click();
 const picture = screen.getByRole('img', { name: 'Dot' });
 await expect.element(picture).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/));
 await expect.poll(() => (picture.element() as HTMLImageElement).complete && (picture.element() as HTMLImageElement).naturalWidth).toBe(40);
 expect((window as { svgRan?: number }).svgRan).toBeUndefined();
 expect(screen.container.querySelector('.turn--agent svg script, .turn--agent iframe')).toBeNull();
});

test('a Mermaid block draws as a diagram when its person asks (#3706)', async () => {
 const screen = await render(transcript(talk([sent, reply('The funnel:\n\n```mermaid\ngraph LR\n  Saw --> Saved --> Bought\n```')])));
 const card = screen.getByRole('region', { name: 'Diagram' });
 await expect.poll(() => words(card)).toBe('DiagramOpenLoad preview');
 expect(screen.container.querySelector('.turn--agent img')).toBeNull();
 await card.getByRole('button', { name: 'Load preview' }).click();
 const diagram = screen.getByRole('img', { name: 'The diagram in the reply' });
 await expect.element(diagram, { timeout: 15000 }).toBeVisible();
 const source = decodeURIComponent(diagram.element().getAttribute('src')!);
 expect(source).toMatch(/^data:image\/svg\+xml;charset=utf-8,<svg/);
 expect(source).toContain('Saved');
 expect(screen.container.textContent).not.toContain('-->');
});

test('a video and a link card ask first; nothing is requested before the person agrees, and the answer is remembered', async () => {
 const asked: string[] = [];
 const real = window.fetch;
 vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith('/api/link-card')) return real(input, init);
  asked.push(url);
  return Promise.resolve(Response.json({ title: 'What a launch week looks like', description: 'Five launches, one week each.', site: 'Brew Trade', image: 'https://pictures.example/p.jpg' }));
 });
 const body = 'Two things to see:\n\nhttps://video.example/taste-test.mp4\n\nhttps://brewtrade.example/rtd-launch-week';
 const screen = await render(transcript(talk([sent, reply(body)])));
 const video = screen.getByRole('region', { name: 'A video from video.example' });
 await expect.poll(() => words(video)).toMatch(/Load video.*Nothing loads from video\.example until you press\./);
 await expect.element(video.getByRole('link', { name: 'Open link' })).toHaveAttribute('href', 'https://video.example/taste-test.mp4');
 const link = screen.getByRole('region', { name: 'brewtrade.example/rtd-launch-week' });
 // A link is one row, with no box and no sentence under it (#4398); what a yes means is the button's own description.
 await expect.poll(() => words(link)).toBe('brewtrade.example/rtd-launch-weekLoad previewOpen link');
 expect(link.element().querySelector('.gate')).toBeNull();
 const load = link.getByRole('button', { name: 'Load preview from brewtrade.example' });
 await expect.element(load).toHaveAccessibleDescription('Asks brewtrade.example for its title and picture. This browser remembers your answer.');
 await expect.element(link.getByRole('link', { name: 'Open link on brewtrade.example' })).toHaveAttribute('href', 'https://brewtrade.example/rtd-launch-week');
 expect(screen.container.querySelector('.turn--agent :is(video, iframe, img)')).toBeNull();
 expect(asked).toEqual([]);

 // Load video carries a play icon (#3706, CRITIQUE quick win: a play glyph, not the send arrow).
 expect(video.getByRole('button', { name: 'Load video' }).element().querySelector('svg.gw-icon[data-icon="play"]')).not.toBeNull();
 await video.getByRole('button', { name: 'Load video' }).click();
 // A video file plays in a frame of its own with no script, whose policy lets it load from video.example alone, so a
 // redirect cannot take it to a site the person did not agree to. It plays only when pressed: agreeing loaded nothing yet.
 const player = screen.container.querySelector('iframe.vid__el')!;
 expect(player.getAttribute('sandbox')).toBe('');
 const played = player.getAttribute('srcdoc')!;
 expect(played).toContain("media-src https://video.example https://*.video.example;");
 expect(played).toContain('<video src="https://video.example/taste-test.mp4" controls preload="none"');
 await expect.poll(() => words(screen.getByRole('region', { name: 'Video' }))).toMatch(/Loaded from video\.example/);
 // The link's site is another: it still asks.
 expect(asked).toEqual([]);
 (load.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('What a launch week looks like')).toBeVisible();
 // The button is gone with the row: the keyboard stays on the same link.
 await expect.poll(() => document.activeElement?.getAttribute('href')).toBe('https://brewtrade.example/rtd-launch-week');
 // A picture comes as the picture itself (lib/link-card.mjs pictureAddress); an address is never asked by the browser.
 expect(screen.container.querySelector('.lcard img')).toBeNull();
 expect(asked).toEqual([`/api/link-card?url=${encodeURIComponent('https://brewtrade.example/rtd-launch-week')}`]);

 // Remembered in this browser: drawn again, both load at once.
 document.body.replaceChildren();
 const again = await render(transcript(talk([sent, reply(body)])));
 await expect.element(again.getByText('What a launch week looks like')).toBeVisible();
 expect(again.container.querySelector('iframe.vid__el')).not.toBeNull();
 expect(again.container.querySelector('.gate')).toBeNull();
});

test('on a phone a link nobody loaded is one row no taller than 64 px, in both kinds of chat and both directions, and both its controls take a finger', async () => {
 await page.viewport(384, 798);
 const long = `https://docs.example/${'a-very-long-folder-name/'.repeat(6)}page?id=1234567890`;
 for (const team of [false, true]) for (const dir of ['ltr', 'rtl']) {
  document.body.replaceChildren();
  const screen = await render(<div dir={dir}>{transcript(talk([sent, reply(`See:\n\n${long}`)]), { team })}</div>);
  const row = screen.getByRole('region', { name: /^docs\.example/ });
  await expect.element(row).toBeVisible();
  const card = row.element(); const box = card.getBoundingClientRect();
  expect(box.height, `${team} ${dir}`).toBeLessThanOrEqual(64);
  expect(box.right, `${team} ${dir}`).toBeLessThanOrEqual(384);
  const address = card.querySelector('.linkrow__at')!;
  expect(address.scrollWidth).toBeGreaterThan(address.clientWidth);
  expect(address.clientWidth).toBeGreaterThan(80);
  for (const control of card.querySelectorAll('button, a')) {
   const at = control.getBoundingClientRect(); const x = at.left + at.width / 2; const y = at.top + at.height / 2;
   expect(at.width).toBeGreaterThanOrEqual(44);
   for (const dy of [-21, 21]) expect(control.contains(document.elementFromPoint(x, y + dy)), `${control.tagName} ${dy}`).toBe(true);
  }
 }
});

test('an artifact card counts its lines while it is written, then opens the finished artifact with its version', async () => {
 const writing = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: 'Writing it:\n```html plan.html\n<title>Week 2 plan</title>\n<p>Mon</p>', working: true } }));
 const live = writing.getByRole('region', { name: 'Artifact: Week 2 plan' });
 await expect.poll(() => words(live)).toMatch(/Generating… 2 lines/);
 // Its line is a polite status, so a screen reader hears when it changes.
 await expect.poll(() => words(live.getByRole('status'))).toMatch(/Generating… 2 lines/);
 expect(live.getByRole('button', { name: 'Open' }).query()).toBeNull();

 document.body.replaceChildren();
 const plan = (rows: string) => `\`\`\`html plan.html\n<title>Week 2 plan</title>\n${rows}\n\`\`\``;
 const screen = await render(transcript(talk([sent, reply(plan('<p>Mon</p>')), reply(plan('<p>Mon</p>\n<p>Tue</p>'), { id: 3 })])));
 const cards = screen.getByRole('region', { name: 'Artifact: Week 2 plan' });
 await expect.poll(() => words(cards.nth(0))).toMatch(/plan\.html · 2 lines/);
 await expect.poll(() => words(cards.nth(0).getByLabelText('Version 1'))).toMatch(/v1/);
 await expect.poll(() => words(cards.nth(1).getByLabelText('Version 2'))).toMatch(/v2/);
 await cards.nth(1).getByRole('button', { name: 'Open' }).click();
 const pane = page.getByRole('dialog', { name: 'Week 2 plan' });
 await expect.element(pane.getByRole('status')).toHaveTextContent('Version 2 of 2');
 const frame = pane.element().querySelector('iframe')!;
 expect(frame.getAttribute('srcdoc')).toContain('\\u003cp>Tue\\u003c/p>');
 expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
});

test('an artifact whose run stopped before its block closed says so, and does not open', async () => {
 const screen = await render(transcript(talk([sent, reply('Writing it:\n```html plan.html\n<title>Week 2 plan</title>\n<p>Mon</p>')])));
 const card = screen.getByRole('region', { name: 'Artifact: Week 2 plan' });
 await expect.poll(() => words(card)).toMatch(/Not finished · 2 lines/);
 expect(card.getByRole('button', { name: 'Open' }).query()).toBeNull();
 expect(card.element().querySelector('iframe')).toBeNull();
});

test('a file the Agent handed over previews in place: a page drawn isolated, Markdown from its link', async () => {
 const files = { 'f-page': '<!doctype html><h1>Landing</h1>', 'f-md': '# Report\n\nReach **grew**.' } as Record<string, string>;
 const real = window.fetch;
 vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
  const key = /\/files\/conversation\/cv-9\/(.+)$/.exec(String(input))?.[1];
  return key && files[key] ? Promise.resolve(new Response(files[key])) : real(input, init);
 });
 const screen = await render(transcript(talk([sent, reply('The page is ready, and the numbers are in [report.md](report.md).', {
  files: [{ id: 0, key: 'f-page', name: 'landing.html' }, { id: 1, key: 'f-md', name: 'report.md' }],
 })])));
 const page = screen.getByRole('region', { name: 'Preview of landing.html' });
 await expect.poll(() => words(page)).toMatch(/A page Mona made · preview/);
 await expect.poll(() => page.element().querySelector('iframe')?.getAttribute('srcdoc') ?? '').toContain('\\u003ch1>Landing\\u003c/h1>');
 expect(page.element().querySelector('iframe')!.getAttribute('sandbox')).toBe('allow-scripts');
 // Markdown opens from its link in the words, and closes with ×.
 expect(screen.getByRole('region', { name: 'Preview of report.md' }).query()).toBeNull();
 const opener = screen.getByRole('button', { name: 'report.md' });
 await opener.click();
 await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
 const report = screen.getByRole('region', { name: 'Preview of report.md' });
 await expect.element(report.getByRole('heading', { name: 'Report' })).toBeVisible();
 await report.getByRole('button', { name: 'Close the preview' }).click();
 await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
});

test('a page the Agent wrote in its reply and also handed over as a file is drawn once, by its card, and its chip stays (#4740)', async () => {
 vi.stubGlobal('fetch', () => Promise.resolve(new Response('<!doctype html><h1>From the file</h1>')));
 const block = '```html report.html\n<!doctype html><title>Report</title><h1>From the reply</h1>\n```';
 const drawn = async (body: string, name: string) => {
  document.body.replaceChildren();
  const screen = await render(transcript(talk([sent, reply(body, { files: [{ id: 0, key: 'f-page', name }] })])));
  await expect.element(screen.getByRole('link', { name: new RegExp(name.replace('.', '\\.')) })).toBeVisible();
  return { frames: () => screen.container.querySelectorAll('iframe').length, preview: screen.getByRole('region', { name: `Preview of ${name}` }), card: screen.getByRole('region', { name: 'Artifact: Report' }) };
 };
 // The name's case does not make it another page.
 for (const name of ['report.html', 'Report.HTML']) {
  const once = await drawn(block, name);
  await expect.element(once.card.getByRole('button', { name: 'Open' })).toBeVisible();
  expect(once.preview.query(), name).toBeNull();
  expect(once.frames(), name).toBe(1);
 }
 // A page of another name is another page: both are drawn.
 const two = await drawn(block, 'other.html');
 await expect.element(two.preview).toBeVisible();
 await expect.poll(two.frames).toBe(2);
 // A block that never closed draws no page, so the file's preview does.
 const cut = await drawn(block.replace(/\n```$/, ''), 'report.html');
 await expect.poll(() => words(cut.card)).toMatch(/Not finished/);
 await expect.element(cut.preview).toBeVisible();
 await expect.poll(cut.frames).toBe(1);
});

test('a text handed over by name in the reply opens drawn, as a file of that name does, and code by name stays code (#5451)', async () => {
 const named = (mark: string, body: string) => `\`\`\`${mark}\n${body}\n\`\`\``;
 const texts = [named('markdown title="email.md"', '# Autumn is here\n\nReach **grew**.\n\n- Colombia\n- Ethiopia'), named('text notes.txt', 'First line\n**not** bold'), named('python count.py', 'total = 1')];
 const screen = await render(transcript(talk([sent, ...texts.map((text, index) => reply(text, { id: index + 2 }))])));
 const open = async (name: string) => { await screen.getByRole('region', { name: `Artifact: ${name}` }).getByRole('button', { name: 'Open' }).click(); return page.getByRole('dialog', { name }); };
 const email = await open('email.md');
 await expect.element(email.getByRole('heading', { name: 'Autumn is here' })).toBeVisible();
 expect(email.getByRole('listitem').elements()).toHaveLength(2);
 expect(email.element().querySelector('strong')?.textContent).toBe('grew');
 // Copied as it is drawn: what a mail or a document takes has the list in it, and the plain words keep the Agent's own signs.
 const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue();
 await email.getByRole('button', { name: 'Copy', exact: true }).click();
 await expect.poll(() => write.mock.calls.length).toBe(1);
 const copied = write.mock.calls[0][0][0]; write.mockRestore();
 expect(await (await copied.getType('text/html')).text()).toMatch(/<li[^>]*>Colombia<\/li>/);
 // What it is written in is a press away.
 await email.getByRole('button', { name: 'What it is written in' }).click();
 await expect.poll(() => email.element().querySelector('.made__doc pre')?.textContent).toContain('**grew**');
 await userEvent.keyboard('{Escape}');
 const notes = await open('notes.txt');
 await expect.poll(() => notes.element().querySelector('.made__words')?.textContent).toBe('First line\n**not** bold');
 await userEvent.keyboard('{Escape}');
 const code = await open('count.py');
 await expect.poll(() => code.element().querySelector('.made__doc pre:not(.made__words)')?.textContent).toMatch(/total = 1/);
});

test('what is open stays on the version a person chose, and follows the newest otherwise, as the Agent writes another', async () => {
 const plan = (day: string) => `\`\`\`html plan.html\n<title>Plan</title><p>${day}</p>\n\`\`\``;
 const messages = [sent, reply(plan('Mon')), reply(plan('Tue'), { id: 3 })];
 const screen = await render(transcript(talk(messages)));
 const made = page.getByRole('dialog', { name: 'Plan' });
 const html = () => made.element().querySelector('iframe')?.getAttribute('srcdoc');
 await screen.getByRole('region', { name: 'Artifact: Plan' }).nth(1).getByRole('button', { name: 'Open' }).click();
 await expect.element(made.getByRole('status')).toHaveTextContent('Version 2 of 2');
 await screen.rerender(transcript(talk([...messages, reply(plan('Wed'), { id: 4 })])));
 await expect.element(made.getByRole('status')).toHaveTextContent('Version 3 of 3');
 expect(html()).toContain('Wed');
 await made.getByRole('button', { name: 'Older version' }).click();
 await screen.rerender(transcript(talk([...messages, reply(plan('Wed'), { id: 4 }), reply(plan('Thu'), { id: 5 })])));
 await expect.element(made.getByRole('status')).toHaveTextContent('Version 2 of 4');
 expect(html()).toContain('Tue');
 await userEvent.keyboard('{Escape}');
 await expect.element(made).not.toBeInTheDocument();
});

test('a diagram opens large and draws there, without being drawn in the chat, and is saved as a picture', async () => {
 const screen = await render(transcript(talk([sent, reply('```mermaid\ngraph TD; A-->B\n```')])));
 await screen.getByRole('button', { name: 'Open' }).click();
 const made = page.getByRole('dialog', { name: 'Diagram' });
 await expect.element(made.getByRole('img', { name: 'The diagram in the reply' })).toBeVisible();
 await expect.element(made.getByRole('button', { name: 'Download' })).toBeVisible();
 expect(screen.container.querySelector('.transcript .tcard__pic')).toBeNull();
});
