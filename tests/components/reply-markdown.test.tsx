import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/artifact-pane';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1440, 900); document.documentElement.dir = 'ltr'; document.documentElement.lang = 'en'; });

// #4169: a reply is drawn as Markdown, whole whatever its length, in a private Conversation and in the Team chat: both
// draw their messages with ConversationTurns, the Team chat naming each sender (`names`).
const at = '2026-06-10T09:41:00Z';
type Messages = ConversationRecord['messages'];
const talk = (messages: Messages, more: Partial<ConversationRecord> = {}): ConversationRecord => ({
 conversation: { id: 'cv-2', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false, ...more,
});
type Live = ComponentProps<typeof ConversationTurns>['live'];
const transcript = (record: ConversationRecord, { team = false, live = { view: null, reply: '', working: false } }: { team?: boolean, live?: Live } = {}): ReactNode =>
 <><div className="gw"><div className="chat"><div className="transcript__col">
  <ConversationTurns slug="pq-learning" company="co-1" record={record} writer asked={() => {}} live={live} names={team}/></div></div></div></>;
const sent = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'How did launch week go?', created_at: at };
const reply = (body: string, more: Partial<Messages[number]> = {}) => ({ id: 2, author: 'agent' as const, author_name: 'Mona', body, created_at: at, ...more });

const report = [
 '# Launch week at a glance',
 'Instagram and email **beat** the plan.',
 '## What went out',
 '- 5 Instagram posts',
 '- 4 LinkedIn posts',
 '',
 '| Channel | Reach |',
 '|---|---:|',
 '| Instagram | 52,300 |',
 '| LinkedIn | 14,900 |',
 '',
 '```',
 'utm_source=instagram',
 '```',
].join('\n');

const drawsTheReport = async (screen: Awaited<ReturnType<typeof render>>) => {
 await expect.element(screen.getByRole('heading', { name: 'Launch week at a glance' })).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'What went out' })).toBeVisible();
 await expect.element(screen.getByText('5 Instagram posts', { exact: true })).toBeVisible();
 const list = screen.getByText('5 Instagram posts', { exact: true }).element().closest('ul')!;
 // Each item keeps its bullet, past the page's reset of lists.
 expect(getComputedStyle(list).listStyleType).toBe('disc');
 await expect.element(screen.getByRole('table')).toBeVisible();
 await expect.element(screen.getByRole('cell', { name: '52,300' })).toBeVisible();
 await expect.element(screen.getByText('utm_source=instagram')).toBeVisible();
 expect(screen.container.querySelector('strong')?.textContent).toBe('beat');
 // The Markdown is drawn, never shown as its marks.
 expect(screen.container.textContent).not.toMatch(/#|\*\*|\|---|```/);
};

// #4158: a reply's table wraps long cells, keeps each column wide enough to read and numbers on one line; at a computer's
// width a five-column table is read whole with no sideways scroll in either direction, and on a phone a table too wide
// even when wrapped scrolls inside its own box, never the page.
const tableReply = (intro: string, rows: string[][]) => {
 const [head, ...body] = rows;
 const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
 const align = head.map((_, at) => at === head.length - 1 ? '---:' : '---');
 return [intro, '', line(head), `| ${align.join(' | ')} |`, ...body.map(line)].join('\n');
};
const fiveColumns = [
 ['Channel', 'Owner', 'What went out', 'Status', 'Posts'],
 ['Instagram', 'Mona', 'We published a carousel with the launch story and answered every question in the comments the same day.', 'Done', '5'],
 ['LinkedIn', 'Mona', 'We shared a shorter version of the same launch story with the link to the workshop page for everyone who missed it.', 'Done', '4'],
];
const fiveColumnsAr = [
 ['القناة', 'المسؤول', 'المنشور', 'الحالة', 'العدد'],
 ['إنستجرام', 'منى', 'نشرنا قصة الإطلاق ورددنا على كل سؤال في التعليقات في اليوم نفسه.', 'تم', '5'],
 ['لينكدإن', 'منى', 'شاركنا نسخة أقصر من قصة الإطلاق مع رابط صفحة الورشة لكل من فاته المنشور.', 'تم', '4'],
];
const checkReplyTable = async (screen: Awaited<ReturnType<typeof render>>, direction: 'ltr' | 'rtl') => {
 const wrap = screen.container.querySelector<HTMLElement>('.table-wrap')!;
 const table = wrap.querySelector<HTMLElement>('table')!;
 expect(getComputedStyle(table).direction).toBe(direction);
 const box = wrap.getBoundingClientRect();
 const cells = [...table.querySelectorAll<HTMLElement>('th, td')];
 const clipped = cells.filter(cell => {
  const cellBox = cell.getBoundingClientRect();
  return cell.scrollWidth > cell.clientWidth + 1 || cell.scrollHeight > cell.clientHeight + 1
   || cellBox.left < box.left - 0.5 || cellBox.right > box.right + 0.5;
 });
 expect(clipped.map(cell => cell.textContent), 'a cell clipped').toEqual([]);
 expect(wrap.scrollWidth, 'sideways overflow').toBeLessThanOrEqual(wrap.clientWidth + 1);
 expect(wrap.scrollHeight, 'vertical overflow').toBeLessThanOrEqual(wrap.clientHeight + 1);
 const long = cells.find(cell => cell.tagName === 'TD' && (cell.textContent?.length ?? 0) > 50)!;
 expect(getComputedStyle(long).whiteSpace).toBe('normal');
 expect(long.getBoundingClientRect().height, 'a long body cell wraps onto more than one line').toBeGreaterThan(parseFloat(getComputedStyle(long).lineHeight) + 16 + 1);
 const number = table.querySelector<HTMLElement>('td.n')!;
 expect(getComputedStyle(number).whiteSpace).toBe('nowrap');
 const numberText = document.createRange();
 numberText.selectNodeContents(number);
 expect(numberText.getBoundingClientRect().height, 'a number stays on one line').toBeLessThanOrEqual(parseFloat(getComputedStyle(number).lineHeight) + 1);
 const widths = [...table.querySelectorAll<HTMLElement>('th')].map(cell => cell.getBoundingClientRect().width);
 expect(Math.min(...widths), 'a short column stays readable').toBeGreaterThanOrEqual(70);
};
test('a reply table wraps long cells at a computer\'s width in both directions, with short columns readable and numbers on one line', async () => {
 await page.viewport(1440, 900);
 for (const [direction, intro, rows] of [
  ['ltr', 'Launch week at a glance.', fiveColumns],
  ['rtl', 'نظرة على أسبوع الإطلاق.', fiveColumnsAr],
 ] as const) {
  const screen = await render(transcript(talk([sent, reply(tableReply(intro, rows))])));
  await expect.element(screen.getByRole('table')).toBeVisible();
  await checkReplyTable(screen, direction);
  document.body.replaceChildren();
 }
});
test('on a phone a table too wide even when wrapped scrolls inside its own box, never the page', async () => {
 await page.viewport(390, 844);
 const screen = await render(<><div className="gw"><div className="chat"><div className="transcript"><div className="transcript__col">
  <ConversationTurns slug="pq-learning" company="co-1" record={talk([sent, reply(tableReply('Launch week at a glance.', fiveColumns))])} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></div></div></>);
 await expect.element(screen.getByRole('table')).toBeVisible();
 const wrap = screen.container.querySelector<HTMLElement>('.table-wrap')!;
 expect(wrap.scrollWidth, 'the table scrolls inside its frame').toBeGreaterThan(wrap.clientWidth);
 expect(wrap.scrollHeight, 'no vertical scroll').toBeLessThanOrEqual(wrap.clientHeight + 1);
 const box = wrap.getBoundingClientRect();
 expect(box.left).toBeGreaterThanOrEqual(-0.5);
 expect(box.right).toBeLessThanOrEqual(390.5);
 expect(document.documentElement.scrollWidth, 'the page never scrolls sideways').toBeLessThanOrEqual(390);
});

test('a reply with a heading, a list, a table and a code block is drawn as each, in a Conversation and in the Team chat', async () => {
 await drawsTheReport(await render(transcript(talk([sent, reply(report)]))));
 document.body.replaceChildren();
 await drawsTheReport(await render(transcript(talk([{ ...sent, author_name: 'Salma' }, reply(report)]), { team: true })));
});

test('the reply is drawn as Markdown while it streams', async () => {
 const screen = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: report, working: true } }));
 await drawsTheReport(screen);
 // A code block still being written is drawn as one already.
 document.body.replaceChildren();
 const half = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: 'Here:\n```\nnpm run', working: true } }));
 await expect.element(half.getByText('npm run')).toBeVisible();
 expect(half.container.textContent).not.toContain('```');
});

test('Copy on a table and on a code block puts their text on the clipboard', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
 const screen = await render(transcript(talk([sent, reply(report)])));
 await screen.getByRole('button', { name: 'Copy the table' }).click();
 expect(copied).toEqual(['Channel\tReach\nInstagram\t52,300\nLinkedIn\t14,900']);
 await expect.element(screen.getByRole('button', { name: 'Copied the table' })).toHaveTextContent('Copied');
 await screen.getByRole('button', { name: 'Copy the code' }).click();
 expect(copied.at(-1)).toBe('utm_source=instagram');
});

test('a copy the browser refuses says it was not copied', async () => {
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async () => { throw new Error('denied'); } } });
 vi.spyOn(document, 'execCommand').mockReturnValue(false);
 const screen = await render(transcript(talk([sent, reply(report)])));
 await screen.getByRole('button', { name: 'Copy the code' }).click();
 await expect.element(screen.getByRole('button', { name: 'The code could not be copied. Try again' })).toHaveTextContent('Not copied');
});

test('terminal output is drawn in the system\'s colours, with its name and Copy', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
 const screen = await render(transcript(talk([sent, reply('```\n\u001b[32mdone\u001b[0m \u001b[31mfailed\u001b[0m\n```')])));
 await expect.element(screen.getByText('done')).toHaveClass('t-ok');
 await expect.element(screen.getByText('failed')).toHaveClass('t-err');
 await expect.element(screen.getByText('Terminal', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Copy the terminal output' }).click();
 expect(copied).toEqual(['done failed']);
});

test('a link to a file the reply handed over opens that file; any other path stays words', async () => {
 // A file with no preview of its own (#1489 previews a page, an SVG, Markdown and text in place).
 const screen = await render(transcript(talk([sent, reply('The report is in [report.pdf](report.pdf), the plan in [plan](./plan.md), and [settings](/c/pq-learning/settings).', { files: [{ id: 0, key: 'f1', name: 'report.pdf' }] })])));
 const file = screen.getByRole('link', { name: 'report.pdf' }).first();
 await expect.element(file).toHaveAttribute('href', '/c/pq-learning/files/conversation/cv-2/f1');
 await expect.element(file).toHaveClass('flink');
 expect(screen.container.querySelector('a[href*="settings"]')).toBeNull();
 expect(screen.container.querySelector('a[href*="plan"]')).toBeNull();
 await expect.element(screen.getByText(/the plan in plan, and settings\./)).toBeVisible();
});

test('a reply holding HTML, a script or an image from another site shows it as text or not at all', async () => {
 const body = '<script>window.ranByReply=1</script>\n\n<img src="https://tracker.example/p.gif" onerror="window.ranByReply=1">\n\n![chart](https://cdn.example/chart.png) and <b>bold</b>';
 const screen = await render(transcript(talk([sent, reply(body)])));
 await expect.element(screen.getByText('<script>window.ranByReply=1</script>')).toBeVisible();
 await expect.element(screen.getByText(/^chart and <b>bold<\/b>$/)).toBeVisible();
 expect(screen.container.querySelector('.turn--agent script, .turn--agent img, .turn--agent b')).toBeNull();
 expect((window as { ranByReply?: number }).ranByReply).toBeUndefined();
 // tests/components/offline-setup.ts fails this test if the browser asked tracker.example or cdn.example for anything.
});

test('a person\'s own message is shown as they wrote it', async () => {
 const own = '# not a heading\n- not a list\n**not bold**';
 const screen = await render(transcript(talk([{ ...sent, body: own }])));
 await expect.element(screen.getByText(/# not a heading/)).toBeVisible();
 expect(screen.container.querySelector('.bubble--user')?.textContent).toBe(own);
 expect(screen.container.querySelector('.turn--user :is(h2,h3,ul,strong)')).toBeNull();
});

// #4169: a long reply and a long message of the person's own are drawn whole, never cut, faded or with a fold button,
// in a Conversation and the Team chat, at a computer's width and a phone's in both directions.
test('a 30-line reply and a 30-line message of the person\'s own are drawn whole at full height, with no Expand or Collapse message button, everywhere', async () => {
 const long = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of the plan.`).join('\n');
 for (const team of [false, true]) for (const dir of ['ltr', 'rtl'] as const) for (const width of [1440, 390]) {
  await page.viewport(width, 844);
  document.documentElement.dir = dir;
  const screen = await render(transcript(talk([{ ...sent, body: long }, reply(long, { id: 3 })]), { team }));
  const bubbles = screen.container.querySelectorAll<HTMLElement>('.turn--user .bubble, .turn--agent .bubble');
  expect(bubbles.length, `${team ? 'Team chat' : 'Conversation'} draws the person's message and the reply`).toBe(2);
  for (const bubble of bubbles) expect(bubble.clientHeight, `whole at ${width}px, ${dir}`).toBe(bubble.scrollHeight);
  expect(screen.getByRole('button', { name: /^(Expand|Collapse) message$/ }).all(), 'no fold button').toHaveLength(0);
  expect(screen.container.textContent).not.toMatch(/Expand message|Collapse message/);
  document.body.replaceChildren();
 }
 document.documentElement.dir = 'ltr';
});

test('a long reply is drawn whole while it is written, when it lands and after a reload', async () => {
 const long = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of the plan.`).join('\n');
 const whole = async (screen: Awaited<ReturnType<typeof render>>) => {
  const bubble = screen.container.querySelector<HTMLElement>('.turn--agent .bubble')!;
  expect(bubble.clientHeight, 'whole').toBe(bubble.scrollHeight);
  expect(screen.container.textContent).not.toMatch(/Expand message|Collapse message/);
 };
 const screen = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: long, working: true } }));
 await expect.element(screen.getByText(/Line 30 of the plan\./)).toBeVisible();
 await whole(screen);
 await screen.rerender(transcript(talk([sent, reply(long)])));
 await whole(screen);
 document.body.replaceChildren();
 const reloaded = await render(transcript(talk([sent, reply(long)])));
 await whole(reloaded);
});


// #4165: a reply's direction is its main language by word count, not its first letter, in each part of the Markdown, as a
// Card's own words are (#1042): an Arabic paragraph that opens with a Latin name reads right to left, the other script's
// runs and inline code are isolated, and code blocks stay left to right. The same rule covers Team chat, a reply being
// written, a person's own bubble and the server's first HTML.
const arabicLead = '«Docs Desk» بيرد على أسئلة العملاء من المعرفة الموجودة في الشركة، ويراجع كل إجابة قبل أن يرسلها.';
const arabicId = 'المعرّف في الكود `ag-8823e92ef312f4867aa523e5d9fd5108` يربط المحادثة بالوكيل، والرقم `4165` يخص التذكرة.';
const arabicThird = 'بعد كل تحديث تُقرأ الرسائل من المحرك، ثم تُعرض في المحادثة بالترتيب الصحيح.';
const arabicReply = [arabicLead, arabicId, arabicThird].join('\n\n');
const englishLead = 'مهمّة Plan the launch week and write the emails for the new course.';
const firstWordAt = (element: HTMLElement, side: 'left' | 'right') => {
 const box = element.getBoundingClientRect();
 const first = element.querySelector<HTMLElement>('bdi');
 if (first) { const rect = first.getBoundingClientRect(); return side === 'right' ? box.right - rect.right : rect.left - box.left; }
 const range = document.createRange();
 range.selectNodeContents(element);
 return side === 'right' ? box.right - range.getBoundingClientRect().right : range.getBoundingClientRect().left - box.left;
};
const replyDirectionOf = async (screen: Awaited<ReturnType<typeof render>>, body: string) => {
 const bubble = screen.container.querySelector<HTMLElement>('.turn--agent .bubble--agent')!;
 return { bubble, paragraphs: [...bubble.querySelectorAll<HTMLElement>('p')], body };
};

test('an Arabic reply of three paragraphs reads right to left in each paragraph, even when one opens with a Latin name or holds an id in inline code', async () => {
 const screen = await render(transcript(talk([sent, reply(arabicReply)])));
 const { bubble, paragraphs } = await replyDirectionOf(screen, arabicReply);
 expect(paragraphs).toHaveLength(3);
 expect(getComputedStyle(bubble).direction).toBe('rtl');
 for (const paragraph of paragraphs) {
  expect(paragraph.getAttribute('dir')).toBe('rtl');
  expect(getComputedStyle(paragraph).direction).toBe('rtl');
 }
 expect(firstWordAt(paragraphs[0], 'right'), 'the first words stand at the right edge').toBeLessThan(20);
 const name = paragraphs[0].querySelector<HTMLElement>('bdi')!;
 expect(name.textContent).toBe('Docs Desk');
 expect(name.getAttribute('dir')).toBe('ltr');
 expect(getComputedStyle(name).direction).toBe('ltr');
 const codes = [...paragraphs[1].querySelectorAll<HTMLElement>('code')];
 expect(codes.map(code => [code.textContent, code.getAttribute('dir'), getComputedStyle(code).direction])).toEqual([
  ['ag-8823e92ef312f4867aa523e5d9fd5108', 'ltr', 'ltr'], ['4165', 'ltr', 'ltr']]);
 expect(bubble.textContent).toContain(arabicLead);
 expect(bubble.textContent).toContain(arabicId.replace(/`/g, ''));
 expect(bubble.textContent).toContain(arabicThird);
});

test('an English reply opening with an Arabic word stays left to right, and a reply of both languages gives each paragraph its own direction', async () => {
 const english = await render(transcript(talk([sent, reply(englishLead)])));
 const one = await replyDirectionOf(english, englishLead);
 expect(getComputedStyle(one.bubble).direction).toBe('ltr');
 expect(one.paragraphs[0].getAttribute('dir')).toBe('ltr');
 expect(getComputedStyle(one.paragraphs[0]).direction).toBe('ltr');
 expect(firstWordAt(one.paragraphs[0], 'left'), 'its first words stand at the left edge').toBeLessThan(20);
 expect(one.paragraphs[0].querySelector('bdi')?.textContent).toBe('مهمّة');
 expect(one.paragraphs[0].querySelector('bdi')?.getAttribute('dir')).toBe('rtl');
 document.body.replaceChildren();
 const mixed = await render(transcript(talk([sent, reply([arabicLead, 'Plan the launch week and write the emails.'].join('\n\n'))])));
 const two = await replyDirectionOf(mixed, '');
 expect(two.paragraphs.map(paragraph => [paragraph.getAttribute('dir'), getComputedStyle(paragraph).direction])).toEqual([['rtl', 'rtl'], ['ltr', 'ltr']]);
});

test('a list and a table in Arabic read right to left, their markers and columns on that side, and each item and cell keeps its own language', async () => {
 const body = [
  '- اكتب الخطة كاملة قبل يوم الإطلاق وشاركها مع الفريق',
  '- Write the plan',
  '',
  '| القناة | ملاحظة | العدد |',
  '| --- | --- | ---: |',
  '| إنستجرام | Instagram | 52,300 |',
  '| لينكدإن | LinkedIn | 14,900 |',
 ].join('\n');
 const screen = await render(transcript(talk([sent, reply(body)])));
 const list = screen.container.querySelector<HTMLElement>('.turn--agent ul')!;
 const items = [...list.querySelectorAll<HTMLElement>('li')];
 expect(getComputedStyle(list).direction).toBe('rtl');
 expect(parseFloat(getComputedStyle(list).paddingRight)).toBeGreaterThan(parseFloat(getComputedStyle(list).paddingLeft));
 expect(items.map(item => [item.getAttribute('dir'), getComputedStyle(item).direction])).toEqual([['rtl', 'rtl'], ['ltr', 'ltr']]);
 const table = screen.container.querySelector<HTMLElement>('.turn--agent table')!;
 expect(table.getAttribute('dir')).toBe('rtl');
 expect(getComputedStyle(table).direction).toBe('rtl');
 const heads = [...table.querySelectorAll<HTMLElement>('th')];
 expect(heads.map(cell => [cell.getAttribute('dir'), getComputedStyle(cell).direction])).toEqual([['rtl', 'rtl'], ['rtl', 'rtl'], ['rtl', 'rtl']]);
 expect(heads[0].getBoundingClientRect().right, 'the first column stands at the right').toBeGreaterThan(heads[2].getBoundingClientRect().right);
 const cells = [...table.querySelectorAll<HTMLElement>('tbody td')];
 expect(cells.map(cell => [cell.getAttribute('dir'), getComputedStyle(cell).direction])).toEqual([['rtl', 'rtl'], ['ltr', 'ltr'], ['rtl', 'rtl'], ['rtl', 'rtl'], ['ltr', 'ltr'], ['rtl', 'rtl']]);
});

test('a Latin name, inline code and punctuation stay in place in an Arabic sentence, and a code block stays left to right', async () => {
 const sentence = 'راجع «Docs Desk» في `ag-8823e92ef312f4867aa523e5d9fd5108`، ثم أرسل الرد.';
 const body = [sentence, '', '```', 'npm run build -- --mode production', '```'].join('\n');
 const screen = await render(transcript(talk([sent, reply(body)])));
 const paragraph = screen.container.querySelector<HTMLElement>('.turn--agent .bubble--agent p')!;
 expect(getComputedStyle(paragraph).direction).toBe('rtl');
 expect(paragraph.textContent).toBe(sentence.replace(/`/g, ''));
 expect([...paragraph.querySelectorAll('bdi')].map(one => [one.textContent, one.getAttribute('dir')])).toEqual([['Docs Desk', 'ltr']]);
 const code = paragraph.querySelector<HTMLElement>('code')!;
 expect([code.textContent, code.getAttribute('dir'), getComputedStyle(code).direction]).toEqual(['ag-8823e92ef312f4867aa523e5d9fd5108', 'ltr', 'ltr']);
 const pre = screen.container.querySelector<HTMLElement>('.turn--agent pre')!;
 expect([pre.getAttribute('dir'), getComputedStyle(pre).direction, getComputedStyle(pre).textAlign]).toEqual(['ltr', 'ltr', 'left']);
});

test('the same direction rule covers Team chat, a reply being written, a person\'s own bubble, the server\'s first HTML, a phone and either page direction', async () => {
 const team = await render(transcript(talk([{ ...sent, author_name: 'Salma' }, reply(arabicReply)]), { team: true }));
 expect(getComputedStyle((await replyDirectionOf(team, arabicReply)).paragraphs[0]).direction).toBe('rtl');
 document.body.replaceChildren();
 const writing = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: arabicReply, working: true } }));
 expect(getComputedStyle((await replyDirectionOf(writing, arabicReply)).paragraphs[0]).direction).toBe('rtl');
 document.body.replaceChildren();
 const own = await render(transcript(talk([{ ...sent, body: '«Docs Desk» راجع الطلب ده' }])));
 const bubble = own.container.querySelector<HTMLElement>('.bubble--user')!;
 expect(bubble.getAttribute('dir')).toBe('rtl');
 expect(getComputedStyle(bubble).direction).toBe('rtl');
 expect(bubble.querySelector('bdi')?.textContent).toBe('Docs Desk');
 document.body.replaceChildren();
 // At a phone's width and with the page itself either left to right or right to left, each part keeps its own direction.
 await page.viewport(390, 844);
 for (const dir of ['ltr', 'rtl'] as const) {
  document.documentElement.dir = dir;
  const screen = await render(transcript(talk([sent, reply([arabicLead, 'Plan the launch week and write the emails.'].join('\n\n'))])));
  const { paragraphs } = await replyDirectionOf(screen, '');
  expect(paragraphs.map(paragraph => getComputedStyle(paragraph).direction)).toEqual(['rtl', 'ltr']);
  document.body.replaceChildren();
 }
});

// #4758: a quote, a checklist and struck-out words are drawn, never shown as their marks.
test('an Arabic quote is drawn with its line on the right, a checklist with boxes that say their state, and struck-out words struck', async () => {
 const body = ['ابعت الرسالة دي للعملاء الجدد:', '', '> أهلًا بيك في **الكورس** الجديد', '> أول محاضرة يوم الأحد الساعة سبعة', '', '- [x] كتابة الرسالة', '- [ ] إرسالها للعملاء', '', 'السعر ~~قديم~~ جديد.'].join('\n');
 for (const team of [false, true]) {
  const screen = await render(transcript(talk([sent, reply(body)]), { team }));
  const bubble = screen.container.querySelector<HTMLElement>('.turn--agent .bubble--agent')!;
  const quote = bubble.querySelector<HTMLElement>('blockquote')!;
  const line = getComputedStyle(quote);
  expect([line.direction, line.borderRightWidth, line.borderLeftWidth]).toEqual(['rtl', '2px', '0px']);
  expect(quote.querySelector('strong')?.textContent).toBe('الكورس');
  await expect.element(screen.getByRole('listitem').filter({ hasText: 'كتابة الرسالة' }).getByRole('img', { name: 'Done', exact: true })).toBeVisible();
  await expect.element(screen.getByRole('listitem').filter({ hasText: 'إرسالها للعملاء' }).getByRole('img', { name: 'Not done', exact: true })).toBeVisible();
  // A box is a picture: nothing in the list is pressed.
  expect(bubble.querySelector('li :is(button, input, [role="checkbox"])')).toBeNull();
  expect(bubble.querySelector('del')?.textContent).toBe('قديم');
  expect(bubble.textContent).not.toMatch(/[>~[\]]/);
  document.body.replaceChildren();
 }
});

// #5479: a link in a reply is told from the words around it with no hover, as a phone has none.
const linksReply = (address: string) => [
 `## Read [the heading](${address})`, `The ticket is [this one](${address}) and **the [bold one](${address})**.`, `- See [the item](${address})`,
 `> Quoted from [the source](${address})`, `| Page | State |\n|---|---|\n| [the page](${address}) | open |`,
 `## اقرا [العنوان](${address})`, `التذكرة هي [دي](${address}) و**كمان [التانية](${address})** هنا.`, `- شوف [البند](${address}) ده`,
 `> منقول من [المصدر](${address}) الأصلي`, `| الصفحة | الحالة |\n|---|---|\n| [الصفحة دي](${address}) | مفتوحة |`,
].join('\n\n');
const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
// The luminance of these colours laid one over the other, the first at the bottom.
const luminance = (layers: string[]) => {
 paint.clearRect(0, 0, 1, 1);
 for (const layer of layers) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
 const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
 return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const lineContrast = (link: HTMLElement) => {
 const behind: string[] = [];
 for (let one: HTMLElement | null = link; one; one = one.parentElement) behind.unshift(getComputedStyle(one).backgroundColor);
 const [low, high] = [luminance(['#121212', ...behind]), luminance(['#121212', ...behind, getComputedStyle(link).textDecorationColor])].sort((a, b) => a - b);
 return (high + 0.05) / (low + 0.05);
};
const expectSeen = (links: HTMLElement[], where: string) => {
 for (const link of links) {
  expect(getComputedStyle(link).textDecorationLine, `${link.textContent} ${where}`).toBe('underline');
  expect(lineContrast(link), `${link.textContent} ${where}`).toBeGreaterThanOrEqual(3);
 }
};

test('a web link in a reply is underlined with no hover, wherever it stands in the reply, in Arabic and in English, on a phone and a computer', async () => {
 const body = linksReply('https://example.com/issues/5479');
 for (const width of [390, 1440]) {
  await page.viewport(width, 900);
  for (const [where, node] of [
   ['in a Conversation', transcript(talk([sent, reply(body)]))],
   ['in a Team chat', transcript(talk([sent, reply(body)]), { team: true })],
   ['while it is written', transcript(talk([sent], { pending: true }), { live: { view: null, reply: body, working: true } })],
  ] as const) {
   const screen = await render(node);
   await expect.poll(() => screen.container.querySelectorAll('.bubble--agent a.link').length).toBe(12);
   const links = [...screen.container.querySelectorAll<HTMLElement>('.bubble--agent a.link')];
   for (const place of ['h2', 'p', 'li', 'blockquote', 'td', 'strong']) for (const dir of ['ltr', 'rtl']) {
    expect(links.some(link => link.closest(place) && getComputedStyle(link.closest(place)!).direction === dir), `${place} ${dir}`).toBe(true);
   }
   expectSeen(links, `${where} at ${width}`);
   document.body.replaceChildren();
  }
 }
});

test('a long address wraps inside its bubble, a file link keeps its look, and a link outside a reply is not underlined at rest', async () => {
 await page.viewport(390, 844);
 const address = `https://example.com/${'a-long-address-'.repeat(20)}`;
 const screen = await render(<>{transcript(talk([sent, reply(`It is at ${address} for now.\n\nThe report is in [report.pdf](report.pdf).`, { files: [{ id: 0, key: 'f1', name: 'report.pdf' }] })]))}<a className="link" href="/sign-in">Back</a></>);
 const bubble = screen.container.querySelector<HTMLElement>('.bubble--agent')!;
 const link = bubble.querySelector<HTMLElement>('a.link')!;
 expect(link.getClientRects().length).toBeGreaterThan(1);
 expect(bubble.scrollWidth).toBeLessThanOrEqual(bubble.clientWidth);
 expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(bubble.getBoundingClientRect().right);
 const file = getComputedStyle(bubble.querySelector('.flink')!);
 expect([file.textDecorationLine, file.display, file.fontWeight]).toEqual(['underline', 'inline-flex', '600']);
 expect(getComputedStyle(screen.getByRole('link', { name: 'Back' }).element()).textDecorationLine).toBe('none');
});

test('a web link in a Markdown file is underlined in its preview under the reply and in the pane beside the chat', async () => {
 const real = window.fetch;
 vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith('/files/conversation/cv-2/f-md') ? Promise.resolve(new Response('# Report\n\nRead [the source](https://example.com/source).')) : real(input, init));
 const screen = await render(transcript(talk([sent, reply('The numbers are in [report.md](report.md).', { files: [{ id: 0, key: 'f-md', name: 'report.md' }] })])));
 await screen.getByRole('button', { name: 'report.md' }).click();
 const preview = screen.getByRole('region', { name: 'Preview of report.md' });
 await expect.element(preview.getByRole('link', { name: 'the source' })).toBeVisible();
 expectSeen([preview.getByRole('link', { name: 'the source' }).element() as HTMLElement], 'in the preview');
 await preview.getByRole('button', { name: 'Open', exact: true }).click();
 await expect.poll(() => document.querySelector('.made__doc a.link')).not.toBeNull();
 expectSeen([document.querySelector<HTMLElement>('.made__doc a.link')!], 'in the pane');
});
