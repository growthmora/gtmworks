import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { CardDescription } from '@/app/card-description';
import { MarkdownBlocks } from '@/app/reply-markdown';
import { parseReply } from '@/lib/reply-markdown.mjs';
import { directionOf, OwnWords } from '@/lib/bidi';
import { LogEntry } from '@/app/c/[slug]/log/entries';
import { entryOf } from '@/lib/activity-log-read';
import { WaitsStrip } from '@/app/board-attention';
import { Turn } from '@/app/conversation/turn';
import { RoutineRow } from '@/app/settings-routines';
import { AgentSettingsGroups } from '@/app/agent-settings-groups';
import { AgentsWeek } from '@/app/c/[slug]/numbers/numbers-board';
import { ConversationTurns } from '@/app/conversation-thread';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/numbers.css';
import type { Routine } from '@/lib/engine.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'pq-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/agent-visibility-actions', () => ({ readAgentSeersPage: vi.fn(async () => null) }));

// #307: every reply card is laid out once from its title's first strong letter, as the reference sets `dir` once on the
// card (cardHTML). Every letter is strong, in whatever script, so a script the helper has not seen before reads left to
// right; only a right-to-left script turns the card round; a title with no strong letter keeps the interface's direction.
test.each([
  ['Arabic', 'انشر مقال «كورس محاسب شامل اونلاين»', 'rtl'],
  ['Hebrew', 'פרסום הפוסט', 'rtl'],
  ['Latin', 'Publish the article', 'ltr'],
  ['Latin Extended Additional', 'Ẁhere the Vietnamese title starts', 'ltr'],
  ['Armenian', 'Հրապարակել հոդվածը', 'ltr'],
  ['CJK', '发布文章', 'ltr'],
] as const)('a title in %s sets the card %s, whatever the interface says', (_, title, direction) => {
  expect([directionOf(title, 'ltr'), directionOf(title, 'rtl')]).toEqual([direction, direction]);
});

test.each(['2026', '🎉', '— · —'] as const)('a title with no strong letter (%s) keeps the interface\'s own direction', title => {
  expect([directionOf(title, 'ltr'), directionOf(title, 'rtl')]).toEqual(['ltr', 'rtl']);
});

test.each([['SEO سابه مسودة', 'ltr'], ['مراجعة SEO', 'rtl']] as const)('the first strong letter decides the card (%s), not the script that comes later', (title, direction) => {
  expect(directionOf(title, 'rtl')).toBe(direction);
});

// #4758: a name keeps the bracket it opened. A run of the other script takes the closing bracket that follows it at once
// when it opened one, in both directions, so the bracket is never drawn on the name's far side.
const said = (text: string) => text;
test.each([
  ['لـ «Hermes (test)» و', ['Hermes (test)']],
  ['شوف الملف Report (final [v2])، تمام', ['Report (final [v2])']],
  ['Ask سارة (مبيعات) about the plan today', ['سارة (مبيعات)']],
  // The marks a name ends with before its bracket are the name's too.
  ['عميلنا Acme (Inc.)، و CTR (50%) زاد مع Lang (C++) و Plan (v2 ) بس كده', ['Acme (Inc.)', 'CTR (50%)', 'Lang (C++)', 'Plan (v2 )']],
  // A bracket that opened before the run is the line's own, and one a run opened is never looked for past the line's own words.
  ['الاسم Hermes (test. ده الاسم) بس كده', ['Hermes (test']],
  ['رقم (test) بس', ['test']],
  ['الفريق (مع Hermes (test)) جاهز', ['Hermes (test)']],
  ['دي قائمة المهام Report (a [b) كده تمام خلاص', ['Report (a [b)']],
] as const)('in «%s» each run of the other script is isolated with its own brackets', async (line, runs) => {
  const one = await render(<OwnWords text={line}/>);
  expect([...one.container.querySelectorAll('bdi')].map(run => run.textContent)).toEqual([...runs]);
  expect(one.container.textContent).toBe(line);
});

test('a run that crosses bold words keeps its closing bracket, in a reply and in a Card', async () => {
  const line = 'لـ «Hermes (**test**)» و Report (**final**) بس كده';
  for (const drawn of [<MarkdownBlocks key="reply" blocks={parseReply(line)} c={said}/>, <CardDescription key="card" body={line} c={said}/>]) {
    const one = await render(drawn);
    expect([...one.container.querySelectorAll('bdi')].map(run => run.textContent)).toEqual(['Hermes (test)', 'Report (final)']);
    expect(one.container.textContent).toBe(line.replaceAll('**', ''));
    await one.unmount();
  }
});

// A phone's Arabic day: a number, an address or a mark written against a Latin word stays with it, and a number in groups
// keeps its groups' order. Before, «3.2x» was cut after its point and drawn «2x.3», and a phone number last group first.
// A number of a country code nobody has.
const abroad = `+${999} 555 123 4567`;
test.each([
  ['العائد 3.2x على 1,200kg و10-15GB', ['3.2x', '1,200kg', '10-15GB']],
  ['كود SAVE20% مع 50% off لأول 100 عميل', ['SAVE20%', '50% off']],
  ['هاشتاج #Ramadan2026 وكتبناه بـ C++ و .NET', ['#Ramadan2026', 'C++', '.NET']],
  [`كلمني على ${abroad} أو 0555-123-4567 أو 055 123 4567 بعد الظهر`, [abroad, '0555-123-4567', '055 123 4567']],
  ['التسليم 2026-12-24 بميزانية 10 000 000 جنيه', ['2026-12-24', '10 000 000']],
  ['التفاصيل هنا: https://example.com/تقرير?id=12&lang=ar.', ['https://example.com/تقرير?id=12&lang=ar']],
  // A number of the Arabic line's own, and a range read from the right, are left to it.
  ['عندنا 25 عميل من 1-3 أيام في 2026', []],
] as const)('in «%s» the numbers and addresses are read as written', async (line, runs) => {
  const one = await render(<OwnWords text={line}/>);
  expect([...one.container.querySelectorAll('bdi')].map(run => run.textContent)).toEqual([...runs]);
  expect(one.container.textContent).toBe(line);
});

test('a phone number in bold keeps its order in a reply', async () => {
  const one = await render(<MarkdownBlocks blocks={parseReply(`كلم المندوب على **${abroad}** بعد الظهر`)} c={said}/>);
  expect(one.container.querySelector('strong bdi')?.textContent).toBe(abroad);
});

test('a long number or address costs no time to read', async () => {
  const started = performance.now();
  for (const text of [`${'0'.repeat(20000)}س`, `${'10 000 '.repeat(4000)}س`, `https://${'a.'.repeat(8000)} س`]) await render(<OwnWords text={text}/>);
  expect(performance.now() - started).toBeLessThan(2000);
});

// A sentence of the interface's that opens with a name is still the interface's sentence: isolated whole, it took the
// name's direction, and an Arabic name drew its full stop before its first word.
const stopsAtItsRight = (line: Element) => {
 const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), range = document.createRange();
 let last: Text | undefined; for (let node = texts.nextNode(); node; node = texts.nextNode()) if ((node as Text).data.includes('.')) last = node as Text;
 range.setStart(last!, last!.data.lastIndexOf('.')); range.setEnd(last!, last!.data.lastIndexOf('.') + 1);
 return Math.abs(range.getBoundingClientRect().right - line.getBoundingClientRect().right) < 2;
};
const arabicName = 'مساعد الحملات';
const routine = { id: 'aa000000a1', name: 'Weekly report', prompt: 'Write it.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on: true, state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastCause: null, toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after: [], onEngineDisk: false } } as unknown as Routine;

test('a sentence that opens with an Arabic name ends at its right: the cost of a Routine\'s team chat and a reply that never came', async () => {
 await page.viewport(1000, 800);
 const note = { id: 1, kind: 'noReply', to: arabicName, author: 'agent', author_name: 'Mira', body: '', created_at: '2026-06-10T09:41:00Z', turn: 't1' };
 const turn = { message: note, rise: '', onAnswer: undefined, names: true } as unknown as ComponentProps<typeof Turn>;
 const screen = await render(<div className="gw" style={{ width: 900 }}><RoutineRow t={i18n().t} company="co-1" agent="ag-1" agentName={arabicName} routine={routine} canManage now={new Date().toISOString()}/><ul><Turn {...turn}/></ul></div>);
 const cost = () => screen.container.querySelector('.rt-chat__d');
 if (!cost()) await screen.getByRole('button', { name: 'Weekly report', exact: true }).click();
 await expect.poll(cost).not.toBeNull();
 expect(stopsAtItsRight(cost()!)).toBe(true);
 expect(stopsAtItsRight(screen.container.querySelector('[data-kind=noReply] > span')!)).toBe(true);
});

test('a sentence that opens with an Arabic name keeps its order where a line takes its direction from its words: the Main row, the week on Numbers and an artifact\'s line count', async () => {
 await page.viewport(1000, 800);
 vi.stubGlobal('WebSocket', class extends EventTarget { readyState = 0; close() { this.readyState = 3; } });
 const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/every?') ? json({ cards: [], archivedDone: [], boards: [{ slug: 'default', name: 'Default' }] })
  : url.startsWith('/api/agent-routines?') ? json({ agents: [{ agent: { id: 'ag-1', name: arabicName }, routines: [{ id: 'r-1', name: 'Recap', runs: [{ at: Math.floor(Date.now() / 1000) - 60 }], failed: false }] }] })
  : json({}, 404));
 const at = '2026-06-10T09:41:00Z';
 const record = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mira', face: 'c-2' }, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
  messages: [{ id: 1, author: 'agent', author_name: 'Mira', created_at: at, body: `\`\`\`html ${arabicName.split(' ')[0]}.html\n<p>Mon</p>\n\`\`\`` }] } as unknown as ComponentProps<typeof ConversationTurns>['record'];
 const screen = await render(<div dir="ltr"><div className="gw" style={{ width: 900 }}>
  <div className="ag-page"><AgentSettingsGroups t={i18n().t} slug="pq-learning" company="co-1" personName="Omar" agent={{ id: 'ag-1', connection_id: 'cn-1', name: arabicName, is_default: true }} readAt={0} owner canManage/></div>
  <main className="numbers-page"><AgentsWeek company="co-1" slug="pq-learning" role="owner" logged={[]}/></main>
  <ConversationTurns slug="pq-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div>);
 // Where a part of a line stands.
 const stands = (line: Element, part: string) => {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
   const from = text.data.indexOf(part);
   if (from >= 0) { range.setStart(text, from); range.setEnd(text, from + part.length); return range.getBoundingClientRect(); }
  }
  throw new Error(`${part} is not in ${line.textContent}`);
 };
 const lines: [() => Element | null | undefined, string, string][] = [
  [() => screen.container.querySelector('#set-main .panel-row__t'), arabicName, 'is the main'],
  [() => screen.container.querySelector('.feed__t'), arabicName, 'ran'],
  [() => [...screen.container.querySelectorAll('bdi')].find(each => each.textContent!.includes('.html') && each.textContent!.includes('line')), '.html', 'line'],
 ];
 for (const [line, name, rest] of lines) {
  await expect.poll(line).toBeTruthy();
  expect([rest, stands(line()!, name).right <= stands(line()!, rest).left + 1]).toEqual([rest, true]);
 }
 vi.unstubAllGlobals();
});

test('the marks around a quoted Arabic title open on its left and close on its right: an activity line and the Board\'s waiting strip', async () => {
 await page.viewport(1000, 800);
 const title = 'تقرير الصباح';
 const row = { id: 1, created_at: '2026-06-10T09:41:00Z', actor_kind: 'agent', actor_id: 'ag-1', actor_name: 'Mira', subject: 'agent', agent_id: 'ag-1', action: 'agent_skill_learned', details: { agent_name: 'Mira', skill: title }, body: null, source: 'hermes_agent_audit', source_id: 1 };
 const waiting = [{ id: 't1', title, status: 'blocked', block_kind: 'needs_input', block_reason: 'Which one?', assignee: null, latest_summary: null, age: {}, waits: { mine: true } }] as unknown as ComponentProps<typeof WaitsStrip>['cards'];
 const screen = await render(<div className="gw" style={{ width: 900 }}><div className="lg-row"><LogEntry entry={entryOf(row as never, { members: [], agents: [] }, i18n().t)} me="" t={i18n().t}/></div><WaitsStrip cards={waiting} onOpen={() => {}}/></div>);
 for (const line of ['.lg-obj', '.waits-strip__t']) {
  const [open, name, close] = ['“', title, '”'].map(part => {
   const walker = document.createTreeWalker(screen.container.querySelector(line)!, NodeFilter.SHOW_TEXT), range = document.createRange();
   let text = walker.nextNode() as Text; while (!text.data.includes(part)) text = walker.nextNode() as Text;
   range.setStart(text, text.data.indexOf(part)); range.setEnd(text, text.data.indexOf(part) + part.length);
   return range.getBoundingClientRect();
  });
  expect([line, open.right <= name.left + 1, close.left >= name.right - 1]).toEqual([line, true, true]);
 }
});
