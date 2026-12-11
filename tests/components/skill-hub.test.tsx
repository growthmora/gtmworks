import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SkillHub } from '@/app/skill-hub';
import en from '@/lib/messages/skills.en.json';
import ar from '@/lib/messages/skills.ar.json';
import '@/app/shell.css';

vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

// #2539: the hub's install check. Hermes's `safe` verdict means no high or critical finding, not no finding at all, so a
// `safe` Skill with findings says "Nothing serious found" and counts them, with the findings listed under it; one with
// none never shows a count. The community Skill's explainer no longer promises "only when nothing was found".
const finding = (description: string) => ({ severity: 'medium', category: 'execution', file: 'scripts/recalc.py', line: 45, description });
const skill = (findings: ReturnType<typeof finding>[]) => ({ name: 'excel-author', description: 'Writes sheets.', identifier: 'official/finance/excel-author', source: 'official', trust: 'builtin', tags: [], text: 'Body', files: ['SKILL.md'], scan: { verdict: 'safe', policy: 'allow', findings } });
const words = (language: 'en' | 'ar') => Object.fromEntries(Object.entries(language === 'en' ? en : ar).filter(([key]) => key.startsWith('hub'))) as Record<string, string>;

const open = async (language: 'en' | 'ar', findings: ReturnType<typeof finding>[]) => {
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input), 'http://localhost');
  const body = url.searchParams.has('skill') ? { skill: skill(findings) } : url.searchParams.has('search') ? { skills: [skill(findings)] } : { places: [] };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
 }));
 const screen = await render(<SkillHub company="rs-learning" text={words(language)}/>);
 await screen.getByRole('searchbox').fill('excel');
 await screen.getByRole('button', { name: words(language).hubSearch, exact: true }).click();
 await screen.getByRole('button', { name: words(language).hubReadLabel.replace('{0}', 'excel-author') }).click();
 await expect.poll(() => document.querySelector('#skill-hub-scan')).not.toBeNull();
 return document.querySelector('#skill-hub-scan')!;
};

test('a safe Skill with findings says nothing serious was found, counts them and lists them under it', async () => {
 const scan = await open('en', [finding('Python subprocess execution')]);
 expect(scan.querySelector('p')!.textContent).toBe('Nothing serious found · 1 finding. The install check allows it.');
 expect([...scan.querySelectorAll('li')].map(one => one.textContent)).toEqual(['medium · scripts/recalc.py:45: Python subprocess execution']);
 expect(document.body.textContent).not.toContain('The check found nothing');
 expect(document.body.textContent).not.toContain('only when nothing was found');
});

test('two or more findings are counted', async () => {
 const scan = await open('en', [finding('One'), finding('Two')]);
 expect(scan.querySelector('p')!.textContent).toBe('Nothing serious found · 2 findings. The install check allows it.');
 expect(scan.querySelectorAll('li').length).toBe(2);
});

test('a safe Skill with no findings says the check found nothing and shows no count', async () => {
 const scan = await open('en', []);
 expect(scan.textContent).toBe('The check found nothing. The install check allows it.');
 expect(scan.querySelector('ul')).toBeNull();
 expect(scan.textContent).not.toMatch(/\d/);
});

test('the Arabic page counts the findings in its own forms and a Skill with none shows no count', async () => {
 const one = await open('ar', [finding('x')]);
 expect(one.querySelector('p')!.textContent).toContain('مفيش حاجة خطيرة · ملاحظة واحدة.');
 expect(one.querySelectorAll('li').length).toBe(1);
 document.body.innerHTML = '';
 const none = await open('ar', []);
 expect(none.textContent).toBe('الفحص ملقاش حاجة. فحص التثبيت بيسمح بيها.');
 expect(document.body.textContent).toContain('ومهارة المجتمع بس لو ملقاش حاجة خطيرة');
 expect(document.body.textContent).not.toContain('ومهارة المجتمع بس لو ملقاش حاجة.');
});
