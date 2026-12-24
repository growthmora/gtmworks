import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardDescription } from '@/app/card-description';
import { MarkdownBlocks } from '@/app/reply-markdown';
import { parseReply } from '@/lib/reply-markdown.mjs';
import { directionOf, OwnWords } from '@/lib/bidi';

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
