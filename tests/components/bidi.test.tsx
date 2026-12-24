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
