import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ConversationTurns } from '@/app/conversation-thread';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { RunStep, RunSteps } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// design-reference: threads['th-meta'] m3, its four steps in 41 seconds, the third one skipped there; here each is a
// tool's name and the Engine's preview, and that one a call the Engine reported failed (#1640).
const four: RunStep[] = [
 { tool: 'meta_ads', preview: 'campaign results August to October', state: 'done' },
 { tool: 'meta_ads', preview: 'saved audiences', state: 'done' },
 { tool: 'ga4', preview: null, state: 'failed' },
 { tool: 'sheets', preview: 'budget split over 30 days', state: 'done' },
];
const at = '2026-06-10T10:14:00Z';
const record = (steps?: RunSteps): ConversationRecord => ({
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Ads', face: 'c-1' },
 messages: [
  { id: 1, author: 'person', author_name: 'Omar', body: 'Plan the December campaign', created_at: at },
  { id: 2, author: 'agent', author_name: 'Ads', body: 'I read the last three campaigns.', created_at: at, ...(steps ? { steps } : {}) },
 ],
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const drawn = (language: 'en' | 'ar', steps?: RunSteps) => render(<LanguageProvider language={language}><div dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="gw" style={{ background: 'var(--gw-bg-chrome)' }}><div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record(steps)} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></div></LanguageProvider>);
const listOf = (button: Element) => document.getElementById(button.getAttribute('aria-controls') ?? '')!;
const words = { en: { done: 'Done', failed: 'Failed' }, ar: { done: 'تم', failed: 'فشلت' } };
// WCAG's contrast from the colours the browser draws with: a failed Step's danger text must keep 4.5:1 in both themes.
const rgba = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
const luminance = (color: number[]) => { const [r, g, b] = color.slice(0, 3).map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (color: string, background: string) => { const [x, y] = [luminance(rgba(color)), luminance(rgba(background))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test.each([
 ['en', 1, 'Used 1 tool · 41 sec'], ['en', 2, 'Used 2 tools · 41 sec'], ['en', 4, 'Used 4 tools · 41 sec'],
 ['ar', 1, 'استخدم 1 أداة · 41 ثانية'], ['ar', 2, 'استخدم 2 أداة · 41 ثانية'], ['ar', 4, 'استخدم 4 أدوات · 41 ثانية'],
] as const)('in the %s interface, a reply with %i steps shows "%s" under the sender line, and pressing it opens and closes the list', async (language, count, line) => {
 const steps = four.slice(0, count);
 const screen = await drawn(language, { list: steps, seconds: 41 });
 const button = screen.getByRole('button', { name: line, exact: true });
 await expect.element(button).toBeVisible();
 const turn = button.element().closest('li')!;
 expect(button.element().closest('.steps')?.previousElementSibling?.className, 'right after the sender line').toBe('sender');
 expect(button.element().closest('.steps')?.nextElementSibling?.className, 'and before the bubble').toContain('bubble--agent');
 const list = listOf(button.element());
 expect(turn.contains(list)).toBe(true);
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 expect(list.hidden).toBe(true);

 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 expect(list.hidden).toBe(false);
 const lines = [...list.querySelectorAll('.step')];
 expect(lines.map(item => item.querySelector('.step__label')?.textContent)).toEqual(steps.map(step => step.preview ? `${step.tool} · ${step.preview}` : step.tool));
 expect(lines.map(item => item.querySelector('.step__state')?.textContent)).toEqual(steps.map(step => step.state === 'done' ? words[language].done : words[language].failed));
 expect(document.activeElement).toBe(button.element());

 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 expect(list.hidden).toBe(true);
});

test.each(['en', 'ar'] as const)('in the %s interface, a failed call reads Failed with its alert and danger colour, and no check', async language => {
 const screen = await drawn(language, { list: four, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const failed = screen.getByText(words[language].failed, { exact: true });
 await expect.element(failed).toBeVisible();
 const line = failed.element().closest('.step')!;
 expect(line.classList.contains('step--failed')).toBe(true);
 expect(line.querySelector('.step__state--fail .gw-icon'), 'the alert icon').not.toBeNull();
 expect(line.querySelector('.step__ck')).toBeNull();
 expect(getComputedStyle(line.querySelector('.step__dot')!).backgroundColor).not.toBe(getComputedStyle(document.querySelector('.step--done .step__dot')!).backgroundColor);
 expect([...document.querySelectorAll('.step--done')].every(done => done.querySelector('.step__ck'))).toBe(true);
});

// #1640: the first line of the Engine's error shows under a failed row without opening it; since #2742 it wraps inside the column, never cut;
// a failed call the Engine gave no error for shows Failed and no line, never an empty one.
test.each(['en', 'ar'] as const)('in the %s interface, the first line of a failed call\'s error shows under its row without opening it and wraps inside the column, a path breaking anywhere', async language => {
 const error = 'sandbox returned non-image data for \'/opt/data/work/course.png\'';
 const steps: RunStep[] = [
  { tool: 'meta_ads', preview: 'campaign results August to October', state: 'done' },
  { tool: 'vision_analyze', preview: null, state: 'failed', error },
  { tool: 'ga4', preview: null, state: 'failed' },
 ];
 const screen = await drawn(language, { list: steps, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const lines = [...document.querySelectorAll('.steps__list .step')];
 const shown = lines[1].querySelector<HTMLElement>('.step__error');
 expect(shown?.textContent).toBe(error);
 expect(shown?.getAttribute('dir')).toBe('auto');
 const style = getComputedStyle(shown!);
 expect([style.whiteSpace, style.textOverflow, style.overflowWrap]).toEqual(['normal', 'clip', 'anywhere']);
 expect(lines[1].querySelector('.sdet'), 'not opened').toBeNull();
 expect(lines[2].querySelector('.step__error'), 'a failed call with no error text shows no line').toBeNull();
 expect(lines[1].querySelector('.step__state')?.textContent).toBe(words[language].failed);
 expect(lines[2].querySelector('.step__state')?.textContent).toBe(words[language].failed);
});

test.each(['light', 'dark'] as const)('a failed Step\'s "Failed" and its error keep WCAG AA\'s 4.5:1 on the chat in the %s theme', async theme => {
 document.documentElement.dataset.theme = theme;
 try {
  const screen = await drawn('en', { list: [{ tool: 'vision_analyze', preview: null, state: 'failed', error: 'sandbox returned non-image data' }], seconds: 41 });
  await screen.getByRole('button', { expanded: false }).click();
  const background = getComputedStyle(document.querySelector('.gw')!).backgroundColor;
  for (const selector of ['.step__state--fail', '.step__error']) {
   const color = getComputedStyle(document.querySelector(selector)!).color;
   expect(contrast(color, background), `${selector} in ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
 } finally { delete document.documentElement.dataset.theme; }
});

test('the list opens and closes by keyboard, Enter and Space alike, and the focus stays on the button', async () => {
 const screen = await drawn('en', { list: four, seconds: 41 });
 const button = screen.getByRole('button', { name: 'Used 4 tools · 41 sec' });
 // From the person's message's Copy (#1477), the next stop is the reply's steps.
 (screen.getByRole('toolbar', { name: /your/ }).getByRole('button').element() as HTMLElement).focus();
 await userEvent.keyboard('{Tab}');
 expect(document.activeElement).toBe(button.element());
 await userEvent.keyboard('{Enter}');
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 expect(listOf(button.element()).hidden).toBe(false);
 await userEvent.keyboard(' ');
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 expect(listOf(button.element()).hidden).toBe(true);
 await userEvent.keyboard(' ');
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 expect(document.activeElement).toBe(button.element());
});

test.each<[string, RunSteps | undefined]>([['no steps', undefined], ['a Run that reported none', { list: [], seconds: 41 }]])('a reply with %s shows no button', async (_, steps) => {
 const screen = await drawn('en', steps);
 await expect.element(screen.getByText('I read the last three campaigns.')).toBeVisible();
 expect(screen.container.querySelector('.steps')).toBeNull();
 // Copy under each message is its own row (#1477): no other button.
 expect(screen.getByRole('button').elements().filter(button => !button.closest('[role=toolbar]'))).toEqual([]);
});

test.each([
 ['en', 59, 'Used 4 tools · 59 sec'], ['en', 60, 'Used 4 tools · 1 min'], ['en', 135, 'Used 4 tools · 2 min 15 sec'], ['en', null, 'Used 4 tools'],
 ['ar', 59, 'استخدم 4 أدوات · 59 ثانية'], ['ar', 120, 'استخدم 4 أدوات · 2 دقيقة'], ['ar', 135, 'استخدم 4 أدوات · 2 دقيقة و15 ثانية'], ['ar', null, 'استخدم 4 أدوات'],
 ['ar', 5, 'استخدم 4 أدوات · 5 ثواني'], ['ar', 240, 'استخدم 4 أدوات · 4 دقايق'], ['ar', 663, 'استخدم 4 أدوات · 11 دقيقة و3 ثواني'],
] as const)('in the %s interface, a Run of %s seconds reads "%s"', async (language, seconds, line) => {
 const screen = await drawn(language, { list: four, seconds });
 await expect.element(screen.getByRole('button', { name: line, exact: true })).toBeVisible();
});

// Egyptian Arabic: the plural for three to ten, the singular from eleven on, as for one and two.
test.each([
 [3, 'استخدم 3 أدوات'], [10, 'استخدم 10 أدوات'], [11, 'استخدم 11 أداة'], [25, 'استخدم 25 أداة'], [100, 'استخدم 100 أداة'],
] as const)('in Arabic, a reply with %i steps reads "%s"', async (count, line) => {
 const list = Array.from({ length: count }, (_, index) => ({ tool: `tool_${index}`, preview: null, state: 'done' as const }));
 const screen = await drawn('ar', { list, seconds: null });
 await expect.element(screen.getByRole('button', { name: line, exact: true })).toBeVisible();
});

test('a step whose end the Engine never reported shows its line with no state', async () => {
 const screen = await drawn('en', { list: [{ tool: 'terminal', preview: null, state: 'started' }, four[0]], seconds: 41 });
 await screen.getByRole('button', { name: 'Used 2 tools · 41 sec' }).click();
 const lines = [...document.querySelectorAll('.step')];
 expect(lines.map(line => [line.querySelector('.step__label')?.textContent, line.querySelector('.step__state')?.textContent ?? null])).toEqual([['terminal', null], ['meta_ads · campaign results August to October', 'Done']]);
});

test('the steps rise and their checks draw only for the moment after the list opens', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const screen = await drawn('en', { list: four, seconds: 41 });
 const button = screen.getByRole('button', { name: 'Used 4 tools · 41 sec' });
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 const list = listOf(button.element());
 expect(list.classList.contains('is-just')).toBe(true);
 expect([...list.querySelectorAll('.step')].map(line => (line as HTMLElement).style.getPropertyValue('--i'))).toEqual(['0', '1', '2', '3']);
 await vi.advanceTimersByTimeAsync(700);
 await expect.element(page.elementLocator(list)).not.toHaveClass('is-just');
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'false');
 await button.click();
 await expect.element(button).toHaveAttribute('aria-expanded', 'true');
 expect(list.classList.contains('is-just'), 'opened again').toBe(true);
});

// #1329: a call Hermes labelled reads as its label, in Hermes's own words in either interface; pressing it shows the raw
// detail beneath (the tool and the Engine's preview, the line a call with no label reads as), and pressing again folds
// it. Its state stays as it was. #1475: in a person's own Conversation every Step opens, to what the session holds of it;
// while that cannot be read it opens to its raw line alone, as #1329 drew it.
test.each(['en', 'ar'] as const)('in the %s interface, a labelled step reads Hermes\'s label and opens to its raw detail', async language => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{"state":"notNow"}', { status: 503 })));
 const labelled: RunStep[] = [
  { tool: 'connectors__gmail__send_email', preview: 'Hello Mona', state: 'done', label: 'Gmail · send email' },
  { tool: 'web_search', preview: 'Excel courses', state: 'failed', label: 'يدوّر في الويب' },
  { tool: 'terminal', preview: 'whoami + 2 commands', state: 'done' },
 ];
 const screen = await drawn(language, { list: labelled, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const lines = [...document.querySelectorAll('.steps__list .step')];
 const raw = (item: Element) => item.querySelector<HTMLElement>('.sdet');
 expect(lines.map(item => item.querySelector('.step__open')?.textContent ?? null)).toEqual(['Gmail · send email', 'يدوّر في الويب', 'terminal · whoami + 2 commands']);
 expect(lines.map(item => raw(item))).toEqual([null, null, null]);
 expect(lines.map(item => item.querySelector('.step__state')?.textContent)).toEqual([words[language].done, words[language].failed, words[language].done]);
 const open = screen.getByRole('button', { name: 'Gmail · send email', exact: true });
 await expect.element(open).toHaveAttribute('aria-expanded', 'false');
 await open.click();
 await expect.element(open).toHaveAttribute('aria-expanded', 'true');
 await expect.poll(() => raw(lines[0])?.textContent).toBe('connectors__gmail__send_email · Hello Mona');
 expect(document.getElementById(open.element().getAttribute('aria-controls') ?? '')).toBe(raw(lines[0]));
 expect(raw(lines[1]), 'the others stay folded').toBeNull();
 await userEvent.keyboard('{Enter}');
 await expect.element(open).toHaveAttribute('aria-expanded', 'false');
 expect(raw(lines[0])).toBeNull();
 // The label is the step's line, drawn as a name is: no button look of its own.
 const button = getComputedStyle(open.element());
 expect([button.borderTopWidth, button.paddingTop, button.backgroundColor]).toEqual(['0px', '0px', 'rgba(0, 0, 0, 0)']);
});

// #1475 (spec #1460 B6; design-reference-conversation 5-reading-a-reply.html "Steps"): a Step of a reply opens to what the
// Engine's session holds of it, read when it is pressed: the parts that matter for its kind, each with Copy that copies
// exactly that part, the links it found, and its arguments and raw answer one more press away.
const detail = (index: number) => ({
 0: { fields: [{ name: 'query', text: 'accounting courses Cairo' }], links: ['https://example.com/courses', 'https://example.org/prices'],
  args: '{\n  "query": "accounting courses Cairo"\n}', answer: '{\n  "data": "…"\n}', error: null, seconds: 2.4 },
 1: { fields: [{ name: 'command', text: 'ls -la /work' }, { name: 'output', text: 'total 8\nreport.md' }], links: [], args: '{\n  "command": "ls -la /work"\n}', answer: '{\n  "output": "total 8"\n}', error: null, seconds: null },
 2: { fields: [{ name: 'link', text: 'https://example.com/gone' }], links: [], args: '{}', answer: '{\n  "error": "404 Not Found"\n}', error: '404 Not Found', seconds: null },
 3: { fields: [], links: [], args: '{\n  "id": 7\n}', answer: '{\n  "ok": true\n}', error: null, seconds: null },
} as Record<number, object>)[index];
const opened: RunStep[] = [
 { tool: 'web_search', preview: 'accounting courses Cairo', state: 'done', label: 'Searched the web' },
 { tool: 'terminal', preview: 'ls -la /work', state: 'done' },
 { tool: 'web_extract', preview: null, state: 'failed' },
 { tool: 'clock', preview: null, state: 'done' },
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
 ['en', ['Query', 'Links'], 'Arguments and raw answer', ['Arguments', 'Raw answer'], 'Copy the query', 'Copied the query'],
 ['ar', ['البحث', 'اللينكات'], 'المدخلات والرد الخام', ['المدخلات', 'الرد الخام'], 'انسخ نص البحث', 'نص البحث اتنسخ'],
] as const)('in the %s interface, a search Step opens to its query and links, each copied exactly, its raw call one press away', async (language, fields, rawWords, rawFields, copy, copied) => {
 const asked = reading(); clipboard();
 const screen = await drawn(language, { list: opened, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const panel = await press(screen, 'Searched the web');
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
 expect(panel.querySelector('.sdet__meta')?.textContent).toBe(language === 'en' ? 'web_search · accounting courses Cairo · 2 sec' : 'web_search · accounting courses Cairo · 2 ثانية');
});

test('a command opens to its command and its output, each copied exactly; a call with nothing else to its arguments and raw answer at once', async () => {
 reading(); clipboard();
 const screen = await drawn('en', { list: opened, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const command = await press(screen, 'terminal · ls -la /work');
 expect(names(command)).toEqual(['Command', 'Output']);
 await screen.getByRole('button', { name: 'Copy the output', exact: true }).click();
 await screen.getByRole('button', { name: 'Copy the command', exact: true }).click();
 await expect.poll(() => copies).toEqual(['total 8\nreport.md', 'ls -la /work']);
 expect(command.querySelector('.code.term')?.textContent, 'a command\'s output is terminal text').toBe('total 8\nreport.md');
 const bare = await press(screen, 'clock');
 expect(names(bare)).toEqual(['Arguments', 'Raw answer']);
 expect(bare.querySelector('.sdet__raw')).toBeNull();
});

test.each(['en', 'ar'] as const)('in the %s interface, a failed Step shows the error it answered', async language => {
 reading();
 const screen = await drawn(language, { list: opened, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const panel = await press(screen, 'web_extract');
 expect(panel.querySelector('.sdet__sum--fail')?.textContent).toBe('404 Not Found');
 expect(panel.closest('.step')?.querySelector('.step__state')?.textContent).toBe(language === 'en' ? 'Failed' : 'فشلت');
});

test('the Team chat\'s Steps are not its reader\'s own Conversation: a Step with no label opens to nothing there', async () => {
 const fetched = vi.fn(async (url: string) => String(url).includes('/api/settings-parts') ? Response.json({ data: { state: 'none', pages: [] } }) : undefined);
 vi.stubGlobal('fetch', fetched);
 const screen = await render(<LanguageProvider language="en"><div className="gw"><div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={record({ list: opened, seconds: 41 })} writer asked={() => {}} live={{ view: null, reply: '', working: false }} names/></div></div></LanguageProvider>);
 await screen.getByRole('button', { expanded: false }).click();
 expect(document.querySelectorAll('.steps__list .step__open').length).toBe(1);
 expect(fetched.mock.calls.filter(([url]) => String(url).includes('/api/conversation-step'))).toEqual([]);
});

test('a Step whose read did not answer is read again when it is opened again', async () => {
 let tries = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/api/settings-parts') ? Response.json({ data: { state: 'none', pages: [] } })
  : ++tries === 1 ? new Response('{"state":"notNow"}', { status: 503 })
  : new Response(JSON.stringify({ state: 'found', detail: detail(1) }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 const screen = await drawn('en', { list: opened, seconds: 41 });
 await screen.getByRole('button', { expanded: false }).click();
 const button = screen.getByRole('button', { name: 'terminal · ls -la /work', exact: true });
 await button.click();
 const panel = () => document.getElementById(button.element().getAttribute('aria-controls') ?? '');
 await expect.poll(() => tries).toBe(1);
 await expect.poll(() => panel()?.textContent).toBe('terminal · ls -la /work');
 await button.click();
 await button.click();
 await expect.poll(() => panel() ? names(panel()!) : []).toEqual(['Command', 'Output']);
 expect(tries).toBe(2);
});
