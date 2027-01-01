import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SkillHub } from '@/app/skill-hub';
import en from '@/lib/messages/skills.en.json';
import '@/app/shell.css';

vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
afterEach(() => { vi.unstubAllGlobals(); });

// #2539: the hub's install check. Hermes's `safe` verdict means no high or critical finding, not no finding at all, so a
// `safe` Skill with findings says "Nothing serious found" and counts them, with the findings listed under it; one with
// none never shows a count. The community Skill's explainer no longer promises "only when nothing was found".
const finding = (description: string) => ({ severity: 'medium', category: 'execution', file: 'scripts/recalc.py', line: 45, description });
const skill = (findings: ReturnType<typeof finding>[]) => ({ name: 'excel-author', description: 'Writes sheets.', identifier: 'official/finance/excel-author', source: 'official', trust: 'builtin', tags: [], text: 'Body', files: ['SKILL.md'], scan: { verdict: 'safe', policy: 'allow', findings } });
const words = () => Object.fromEntries(Object.entries(en).filter(([key]) => key.startsWith('hub'))) as Record<string, string>;

const open = async (findings: ReturnType<typeof finding>[]) => {
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input), 'http://localhost');
  const body = url.searchParams.has('skill') ? { skill: skill(findings) } : url.searchParams.has('search') ? { skills: [skill(findings)] } : { places: [] };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
 }));
 const screen = await render(<SkillHub company="pq-learning" text={words()}/>);
 await screen.getByRole('searchbox').fill('excel');
 await screen.getByRole('button', { name: words().hubSearch, exact: true }).click();
 await screen.getByRole('button', { name: words().hubReadLabel.replace('{0}', 'excel-author') }).click();
 await expect.poll(() => document.querySelector('#skill-hub-scan')).not.toBeNull();
 return document.querySelector('#skill-hub-scan')!;
};

test('a safe Skill with findings says nothing serious was found, counts them and lists them under it', async () => {
 const scan = await open([finding('Python subprocess execution')]);
 expect(scan.querySelector('p')!.textContent).toBe('Nothing serious found · 1 finding. The install check allows it.');
 expect([...scan.querySelectorAll('li')].map(one => one.textContent)).toEqual(['medium · scripts/recalc.py:45: Python subprocess execution']);
 expect(document.body.textContent).not.toContain('The check found nothing');
 expect(document.body.textContent).not.toContain('only when nothing was found');
});

test('two or more findings are counted', async () => {
 const scan = await open([finding('One'), finding('Two')]);
 expect(scan.querySelector('p')!.textContent).toBe('Nothing serious found · 2 findings. The install check allows it.');
 expect(scan.querySelectorAll('li').length).toBe(2);
});

test('a safe Skill with no findings says the check found nothing and shows no count', async () => {
 const scan = await open([]);
 expect(scan.textContent).toBe('The check found nothing. The install check allows it.');
 expect(scan.querySelector('ul')).toBeNull();
 expect(scan.textContent).not.toMatch(/\d/);
});

test('a search cut at the best matches says how many are shown, and one that is whole says nothing', async () => {
 let more = true;
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(String(input).includes('search=') ? { skills: [skill([])], more } : { places: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 const screen = await render(<SkillHub company="pq-learning" text={words()}/>);
 const search = async () => { await screen.getByRole('searchbox').fill('excel'); await screen.getByRole('button', { name: words().hubSearch, exact: true }).click(); };
 await search();
 await expect.element(screen.getByText('These are the first 1. Add a word to find others.')).toBeInTheDocument();
 more = false;
 await search();
 await expect.poll(() => document.querySelector('#skill-hub-more')).toBeNull();
 expect(document.querySelectorAll('#skill-hub-results li').length).toBe(1);
});

// Where a Skill is installed, unread: the words ask for nothing, since Try again stands beside them.
test('the hub whose installed places cannot be read says so beside Try again, once', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
 await render(<SkillHub company="pq-learning" text={words()}/>);
 await expect.poll(() => [...document.querySelectorAll('[role="status"]')].map(node => node.textContent)).toContain('The hub can’t be reached right now. Try again');
});
