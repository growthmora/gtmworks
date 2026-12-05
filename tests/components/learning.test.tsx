import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n } from '@/lib/i18n.mjs';
import { LearningSection } from '@/app/settings-learning';
import type { CompanyLearning } from '@/lib/company-learning.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: ({ onClick, ...props }: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))} onClick={event => { onClick?.(event); event.preventDefault(); }}/> }));
const fetchMock = vi.fn(async (_input:string|URL|Request, _init?:RequestInit) => new Response('{}', { status: 200 }));
afterEach(() => { fetchMock.mockReset(); fetchMock.mockImplementation(async () => new Response('{}', { status: 200 })); refresh.mockReset(); vi.unstubAllGlobals(); });

const lead = '3a000000-0000-0000-0000-000000000011';
const writer = '3a000000-0000-0000-0000-000000000021';
const data: CompanyLearning = {
 state: 'found',
 agents: [
  { id: lead, name: 'Lead', learned: [{ name: 'weekly-recap', description: 'Writes the Friday recap.' }] },
  { id: writer, name: 'Writer', learned: null },
 ],
};
const screen = (language:'en'|'ar' = 'en', { canManage = true, value = data, reading = false }: { canManage?: boolean, value?: CompanyLearning, reading?: boolean } = {}) => {
 vi.stubGlobal('fetch', fetchMock);
 return render(<LanguageProvider language={language}>
  <LearningSection t={i18n(language).t} slug="rs-learning" canManage={canManage} data={value} reading={reading}/>
 </LanguageProvider>);
};

test('a Skill an Agent learned shows no restore and no forget: the pinned Engine has no route for either', async () => {
 const view = await screen();
 await expect.element(view.getByText('weekly-recap', { exact: true })).toBeVisible();
 const skill = view.getByText('weekly-recap', { exact: true }).element().closest('li')!;
 expect(skill.textContent).toContain('A skill it learned');
 expect(skill.textContent).toContain('Learned on its own');
 expect(skill.querySelectorAll('button')).toHaveLength(0);
 // Its row opens the Skill's own page (#181); the address names the Agent and the Skill.
 const see = skill.querySelector('a')!;
 expect(see.textContent).toBe('See the steps');
 expect(see.getAttribute('href')).toBe(`/c/rs-learning/settings?section=learning&agent=${lead}&skill=weekly-recap`);
});

// #929: the rule record is gone, and #1483: every Agent learns by itself. The section draws no mode to choose, no
// "Learning suggestions" and no rule or shared lesson, in either language, whatever the reader's Role; its opening line
// says Agents learn by themselves and every save is in the Activity log, and it sends nothing.
test('the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons', async () => {
 for(const language of ['en','ar'] as const) for(const canManage of [true,false]) {
  const view = await screen(language, { canManage });
  const t = i18n(language).t;
  await expect.element(view.getByText('weekly-recap', { exact: true })).toBeVisible();
  const text = document.body.textContent ?? '';
  for(const gone of language==='en'
   ?['Learning suggestions','For the whole company','Per agent','Learns on its own','Asks first','Apply to every agent','A rule it was told','Lessons for the whole company','Forget this','Bring it back']
   :['اقتراحات التعلّم','للشركة كلها','لكل وكيل','يتعلّم لوحده','يستأذن الأول','قاعدة'])
   expect(text, `${language} ${gone}`).not.toContain(gone);
  expect(document.querySelectorAll('[role="radiogroup"], [role="radio"], #ln-h-sug, #ln-h-co, #ln-h-per, #ln-h-lessons, .ln-rule-act')).toHaveLength(0);
  // The opening line, behind the heading's "i".
  expect(document.getElementById('sov-h-info')?.textContent).toBe(t('settingsLearningSub'));
  expect(t('settingsLearningSub')).toContain(language==='en'?'Every save is in the Activity log':'سجل النشاط');
  // What they learned lately and what an Agent may change in itself stay.
  expect(document.getElementById('ln-h-rec')?.textContent).toBe(`${t('settingsLearnRecent')} 1`);
  expect(document.getElementById('ln-h-rules')?.textContent).toBe(t('settingsLearnRules'));
  expect(fetchMock.mock.calls).toHaveLength(0);
  await view.unmount();
 }
});

// The database's Agents come first with nothing learned known yet (#898): the list says it is on its way, or unread once
// the Engine could not be read, never "Nothing here yet".
test('Agents whose learned Skills are not known yet read as on their way, or unread, never as nothing learned', async () => {
 const unknown: CompanyLearning = { state: 'found', agents: data.agents!.map(agent => ({ ...agent, learned: null })) };
 const reading = await screen('en', { value: unknown, reading: true });
 await expect.element(reading.getByText(i18n('en').t('settingsPartReading'))).toBeVisible();
 expect(document.body.textContent).not.toContain(i18n('en').t('settingsLearnNone'));
 await reading.unmount();
 const unread = await screen('ar', { value: unknown });
 await expect.element(unread.getByText('مش قادرين نقرا الوكلاء اتعلّموا إيه دلوقتي.')).toBeVisible();
 await unread.unmount();
 const none = await screen('en', { value: { state: 'found', agents: data.agents!.map(agent => ({ ...agent, learned: [] })) } });
 await expect.element(none.getByText(i18n('en').t('settingsLearnNone'))).toBeVisible();
});

test('what the Agents learned says when it cannot be read, or is still on its way', async () => {
 const unread = await screen('ar', { value: { state: 'failed', agents: null } });
 await expect.element(unread.getByText('مش قادرين نقرا الوكلاء اتعلّموا إيه دلوقتي.')).toBeVisible();
 await unread.unmount();
 const reading = await screen('en', { value: { state: 'failed', agents: null }, reading: true });
 await expect.element(reading.getByText(i18n('en').t('settingsPartReading'))).toBeVisible();
});
