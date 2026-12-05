import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { LanguageProvider } from '@/lib/i18n-client';
import { i18n, counted } from '@/lib/i18n.mjs';
import { LearningSection } from '@/app/settings-learning';
import { AgentLearningMode } from '@/app/settings-learning-client';
import type { CompanyLearning } from '@/lib/company-learning.mjs';
import { twoFrames } from './two-frames';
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
  { id: lead, name: 'Lead', own: true, shared: false, mode: 'ask', learned: [{ name: 'weekly-recap', description: 'Writes the Friday recap.' }] },
  { id: writer, name: 'Writer', own: true, shared: false, mode: 'auto', learned: null },
 ],
};
// Each screen is its own Company, so a mode one test saved is never held over another's page (app/settings-saved.ts).
let companies = 0;
let company = '';
const screen = (language:'en'|'ar' = 'en', { canManage = true, owner = true, value = data }: { canManage?: boolean, owner?: boolean, value?: CompanyLearning } = {}) => {
 vi.stubGlobal('fetch', fetchMock);
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 return render(<LanguageProvider language={language}>
  <LearningSection t={i18n(language).t} slug="rs-learning" company={company} canManage={canManage} owner={owner} data={value} readAt={Date.now()}/>
 </LanguageProvider>);
};
const bodyOf = async (call:number) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const companyModes = (view:Awaited<ReturnType<typeof screen>>) => view.getByRole('radiogroup', { name: 'For the whole company' });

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

// #929: the rule record is gone. The section keeps the learning mode and the Skills an Agent learned, and draws no rule
// an Agent was told, no shared lesson and no forget or restore, in either language, whatever the reader's Role.
test('the Learning section shows the learning mode and nothing about rules or lessons', async () => {
 for(const language of ['en','ar'] as const) {
  const view = await screen(language);
  await expect.element(view.getByRole('radiogroup', { name: language==='en'?'For the whole company':'للشركة كلها' })).toBeVisible();
  const text = document.body.textContent ?? '';
  const t = i18n(language).t;
  for(const gone of ['A rule it was told','Lessons for the whole company','No lesson is shared with every agent yet.','Forget this','Bring it back','Forgotten'])
   expect(text).not.toContain(gone);
  expect(text).not.toContain(language==='en'?'rule it was told':'قاعدة');
  expect(document.querySelectorAll('#ln-h-lessons, .ln-rule-act')).toHaveLength(0);
  expect(text).toContain(t('settingsLearnOnItsOwn'));
  await view.unmount();
 }
});

// #938: the Company's mode is applied to every Agent, never stored, and no Agent follows the Company.
const apply = (view:Awaited<ReturnType<typeof screen>>) => view.getByRole('button', { name: i18n('en').t('settingsApply'), exact: true });
test('the Owner applies the Company mode and picks one Agent\'s, each written through the settings route', async () => {
 const owner = await screen();
 // The Agents disagree, so the picker starts on the main Agent's, and the section says how many learn another way.
 await expect.element(companyModes(owner).getByRole('radio', { name: /^Asks first/ })).toHaveAttribute('aria-checked', 'true');
 expect(companyModes(owner).getByRole('radio', { name: /^Asks first/ }).element().getAttribute('aria-disabled')).toBeNull();
 expect(document.getElementById('ln-co-held')?.textContent).toBe(i18n('en').t(...counted('settingsLearnDiffer', 2, '1', '2', 'Asks first')));
 const leadModes = owner.getByRole('radiogroup', { name: 'Lead' });
 expect(leadModes.getByRole('radio', { name: 'Asks first', exact: true }).element().getAttribute('aria-checked')).toBe('true');
 const writerModes = owner.getByRole('radiogroup', { name: 'Writer' });
 expect(writerModes.getByRole('radio', { name: 'Learns on its own', exact: true }).element().getAttribute('aria-checked')).toBe('true');
 // No Agent's control offers to follow the Company, in either language.
 expect(writerModes.getByRole('radio').elements()).toHaveLength(2);
 expect(document.body.textContent).not.toMatch(/Follow the company/);
 // Picking sends nothing; Apply asks first, naming the Agent written over, and then sends the mode.
 await companyModes(owner).getByRole('radio', { name: /^Learns on its own/ }).click();
 expect(fetchMock.mock.calls).toHaveLength(0);
 await apply(owner).click();
 const dialog = owner.getByRole('dialog', { name: i18n('en').t('settingsLearnConfirm', 'Learns on its own') });
 await expect.element(dialog.getByText(i18n('en').t(...counted('settingsLearnConfirmOver', 1)))).toBeVisible();
 expect([...document.querySelectorAll('dialog .cf-row')].map(row => row.textContent)).toEqual(['Lead']);
 await dialog.getByRole('button', { name: i18n('en').t('settingsApply') }).click();
 await expect.poll(() => fetchMock.mock.calls.length).toBe(1);
 expect(fetchMock.mock.calls[0][0]).toBe('/api/agent-settings');
 expect(await bodyOf(0)).toEqual({ company, mode: 'auto' });
 await owner.getByRole('radiogroup', { name: 'Writer' }).getByRole('radio', { name: 'Asks first', exact: true }).click();
 await expect.poll(() => fetchMock.mock.calls.length).toBe(2);
 expect(await bodyOf(1)).toEqual({ company, agent: writer, mode: 'ask' });
});

test('a reader below Owner sees the Company mode and each Agent\'s with no choice', async () => {
 const reader = await screen('en', { canManage: false, owner: false });
 await expect.element(companyModes(reader).getByRole('radio', { name: /^Asks first/ })).toBeVisible();
 expect(reader.getByRole('radio').elements()).toHaveLength(2);
 expect(reader.getByRole('radio').elements().every(element => element.getAttribute('aria-disabled') === 'true')).toBe(true);
 expect(reader.getByRole('radiogroup', { name: 'Lead' }).elements()).toHaveLength(0);
 // The mode most Agents hold, the main Agent's first among equals, is marked and has the Tab stop.
 expect(reader.getByRole('radio').elements().map(element => element.tabIndex)).toEqual([-1, 0]);
 expect(reader.getByRole('button', { name: i18n('en').t('settingsApply') }).elements()).toHaveLength(0);
});

test('the mode choices are one Tab stop and the arrow keys move and select them, left in Arabic', async () => {
 const view = await screen('en', { value: { ...data, agents: (data.agents ?? []).map(agent => ({ ...agent, mode: 'auto' as const })) } });
 const auto = companyModes(view).getByRole('radio', { name: /^Learns on its own/ });
 const ask = companyModes(view).getByRole('radio', { name: /^Asks first/ });
 await expect.element(auto).toHaveAttribute('aria-checked', 'true');
 expect(auto.element().tabIndex).toBe(0);
 expect(ask.element().tabIndex).toBe(-1);
 auto.element().focus();
 await userEvent.keyboard('{ArrowRight}');
 // The Company's cards only pick; the apply sends.
 await expect.element(ask).toHaveAttribute('aria-checked', 'true');
 expect(document.activeElement?.id).toBe(`ln-co-ask`);
 expect(fetchMock.mock.calls).toHaveLength(0);
 await view.unmount();
 const arabic = await screen('ar', { value: { ...data, agents: (data.agents ?? []).map(agent => ({ ...agent, mode: 'auto' as const })) } });
 const arabicAuto = arabic.getByRole('radiogroup', { name: 'للشركة كلها' }).getByRole('radio', { name: /^يتعلّم لوحده/ });
 await expect.element(arabicAuto).toHaveAttribute('aria-checked', 'true');
 arabicAuto.element().focus();
 await userEvent.keyboard('{ArrowLeft}');
 await expect.element(arabic.getByRole('radiogroup', { name: 'للشركة كلها' }).getByRole('radio', { name: /^يستأذن الأول/ })).toHaveAttribute('aria-checked', 'true');
 expect(document.activeElement?.id).toBe('ln-co-ask');
 expect(document.body.textContent).not.toContain('زي الشركة');
});

test('one Agent\'s mode is one Tab stop and the arrow keys move and select it; a mode it has not chosen still has one', async () => {
 const view = await screen('en', { value: { ...data, agents: [{ id: writer, name: 'Writer', own: true, shared: false, mode: 'auto', learned: null }] } });
 const writerModes = view.getByRole('radiogroup', { name: 'Writer' });
 const auto = writerModes.getByRole('radio', { name: 'Learns on its own', exact: true });
 const ask = writerModes.getByRole('radio', { name: 'Asks first', exact: true });
 await expect.element(auto).toHaveAttribute('aria-checked', 'true');
 expect(auto.element().tabIndex).toBe(0);
 expect(ask.element().tabIndex).toBe(-1);
 // The request is held open: the choice the arrow reached is marked at once and keeps the focus (#588); a second press is
 // marked at once too and sent once the first has answered, so the profile ends on the last choice (#663).
 const answers: ((response:Response) => void)[] = [];
 fetchMock.mockImplementation(() => new Promise<Response>(resolve => { answers.push(resolve); }));
 auto.element().focus();
 await userEvent.keyboard('{ArrowRight}');
 await expect.poll(() => fetchMock.mock.calls.length).toBe(1);
 expect(await bodyOf(0)).toEqual({ company, agent: writer, mode: 'ask' });
 await expect.element(ask).toHaveAttribute('aria-checked', 'true');
 await expect.element(view.getByText(i18n('en').t('settingsSaving'))).toBeVisible();
 await twoFrames();
 expect(document.activeElement?.id).toBe(`ln-${writer}-ask`);
 expect(ask.element().getAttribute('aria-disabled')).toBeNull();
 await userEvent.keyboard('{ArrowLeft}');
 await expect.element(auto).toHaveAttribute('aria-checked', 'true');
 expect(fetchMock.mock.calls).toHaveLength(1);
 expect(document.activeElement?.id).toBe(`ln-${writer}-auto`);
 answers[0](new Response(JSON.stringify({ mode: 'ask', savedAt: Date.now() }), { status: 200 }));
 await expect.poll(() => fetchMock.mock.calls.length).toBe(2);
 expect(await bodyOf(1)).toEqual({ company, agent: writer, mode: 'auto' });
 answers[1](new Response(JSON.stringify({ mode: 'auto', savedAt: Date.now() }), { status: 200 }));
 await expect.element(view.getByText(i18n('en').t('settingsSaving'))).not.toBeInTheDocument();
 await expect.element(auto).toHaveAttribute('aria-checked', 'true');
 expect(refresh).not.toHaveBeenCalled();
 await view.unmount();
 // A mode the screen does not know leaves the first choice as the group's one Tab stop.
 const unknown = await render(<LanguageProvider language="en"><AgentLearningMode agent={writer} labelId="ln-t" mode={null} onChoose={() => {}}/></LanguageProvider>);
 expect(unknown.getByRole('radio', { name: 'Learns on its own' }).element().tabIndex).toBe(0);
 expect(unknown.getByRole('radio', { name: 'Asks first' }).element().tabIndex).toBe(-1);
});

// #663, #938: an applied mode is held on every Agent row it was written to; nothing reads the page again.
test('a Company mode shows on every Agent row it was written to, and an Agent changed alone then counts as differing', async () => {
 let answer!: (response:Response) => void;
 fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { answer = resolve; }));
 const view = await screen();
 const leadRow = document.getElementById(`ln-ag-t-${lead}`)!.closest('.ln-ag')!;
 const writerRow = document.getElementById(`ln-ag-t-${writer}`)!.closest('.ln-ag')!;
 expect(leadRow.textContent).toContain('Asks first');
 await companyModes(view).getByRole('radio', { name: /^Learns on its own/ }).click();
 await apply(view).click();
 await view.getByRole('dialog').getByRole('button', { name: i18n('en').t('settingsApply') }).click();
 await expect.poll(() => document.getElementById('ln-co-apply')?.textContent).toBe(i18n('en').t('settingsApplying'));
 answer(new Response(JSON.stringify({ value: 'auto', agents: [{ agent: lead, name: 'Lead', outcome: 'written' }, { agent: writer, name: 'Writer', outcome: 'unchanged' }], savedAt: Date.now() }), { status: 200 }));
 await expect.poll(() => leadRow.querySelector('.panel-row__d')?.textContent).toBe('Learns on its own');
 expect(writerRow.querySelector('.panel-row__d')?.textContent).toBe('Learns on its own');
 await expect.poll(() => document.getElementById('ln-co-held')?.textContent).toBe(i18n('en').t('settingsLearnAll', 'Learns on its own'));
 expect(refresh).not.toHaveBeenCalled();
 // An Agent's own choice then counts as differing, again with no read of the page, and no apply is sent for it.
 await view.getByRole('radiogroup', { name: 'Writer' }).getByRole('radio', { name: 'Asks first', exact: true }).click();
 await expect.poll(() => writerRow.querySelector('.panel-row__d')?.textContent).toBe('Asks first');
 await expect.poll(() => document.getElementById('ln-co-held')?.textContent).toBe(i18n('en').t(...counted('settingsLearnDiffer', 2, '1', '2', 'Learns on its own')));
 expect(fetchMock.mock.calls).toHaveLength(2);
 expect(refresh).not.toHaveBeenCalled();
});

test('a mode save that fails goes back to the mode held before it and says why', async () => {
 fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error: 'settingMismatch' }), { status: 502 }));
 const view = await screen();
 const writerModes = view.getByRole('radiogroup', { name: 'Writer' });
 await writerModes.getByRole('radio', { name: 'Asks first', exact: true }).click();
 await expect.element(view.getByRole('alert')).toHaveTextContent(i18n('en').t('settingsLearnModeFailed'));
 await expect.element(writerModes.getByRole('radio', { name: 'Learns on its own', exact: true })).toHaveAttribute('aria-checked', 'true');
 expect(document.getElementById(`ln-ag-t-${writer}`)!.closest('.ln-ag')!.querySelector('.panel-row__d')?.textContent).toBe('Learns on its own');
 expect(refresh).not.toHaveBeenCalled();
});

test('a Company with an Agent whose profile cannot be read names it, and that Agent has no control', async () => {
 const view = await screen('ar', { value: { ...data, agents: [
  { id: lead, name: 'Lead', own: true, shared: false, mode: 'ask', learned: null },
  { id: writer, name: 'Writer', own: true, shared: false, mode: null, learned: null },
 ] } });
 expect(view.getByText('مش قادرين نقرا وضع التعلّم دلوقتي.').elements().length).toBeGreaterThan(0);
 await expect.element(view.getByText(i18n('ar').t('settingsLearnUnreadOf', 'Writer'))).toBeVisible();
 await expect.element(view.getByRole('radiogroup', { name: 'Lead' }).getByRole('radio', { name: 'يستأذن الأول' })).toBeVisible();
 expect(view.getByRole('radiogroup', { name: 'Lead' }).getByRole('radio', { name: 'يستأذن الأول' }).element().getAttribute('aria-checked')).toBe('true');
 expect(view.getByRole('radiogroup', { name: 'Writer' }).elements()).toHaveLength(0);
});

// #1312: in "Asks first" the pinned Engine (v0.23.0, tools/write_approval.py) stages every note or Skill write in the
// profile's pending folder, and its management listener has no route that lists or approves one. The section never says
// a suggestion waits on this page: it says the write is held and not saved, and that gtmworks has no place to approve it.
test('"Asks first" says a new note or Skill is held unsaved, and the page never claims to list or approve it', async () => {
 for(const language of ['en','ar'] as const) {
  const t = i18n(language).t;
  const view = await screen(language);
  await expect.element(view.getByText(t('settingsLearnSuggestNone'), { exact: true })).toBeVisible();
  const section = document.getElementById('ln-h-sug')!.closest('section')!;
  expect(section.textContent).toContain(t('settingsLearnSuggestNone'));
  // Only the heading's "i" is a control: nothing to approve, refuse or open.
  expect(section.querySelectorAll('.panel-card button, .panel-card a, li')).toHaveLength(0);
  const text = document.body.textContent ?? '';
  expect(text).toContain(t('settingsLearnAskD'));
  await view.unmount();
 }
 const en = i18n('en').t, ar = i18n('ar').t;
 for(const key of ['settingsLearnAskD','settingsLearnSuggestHint','settingsLearnAskHint','settingsLearnTapHint','settingsLearnSuggestNone'] as const) {
  expect(en(key), key).not.toMatch(/waits? here|for an OK here|right away[^.]*either way/i);
  expect(ar(key), key).not.toMatch(/بتستنى هنا|موافقة هنا|في الحالتين/);
 }
 expect(en('settingsLearnAskD')).toMatch(/held as a suggestion/);
 expect(en('settingsLearnSuggestNone')).toMatch(/can’t show or approve/);
});
