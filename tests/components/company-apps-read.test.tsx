import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AppsSheetProvider } from '@/app/apps-sheet';
import AppsSection from '@/app/settings-apps';
import { useAppsReader } from '@/app/apps-sheet-open';
import { useCompanyApps, retestApp } from '@/app/company-apps-read';
import type { AppItem } from '@/app/settings-apps-client';
import { LanguageProvider } from '@/lib/i18n-client';
import { apps } from '@/lib/app-catalogue.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/settings', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: object) => <a {...props}/>, pageBeingOpened: () => null }));

// Settings › Apps (#2634, ADR 0055): the Shell's button and the section of Settings both ask for the Company's apps as the
// page draws. They share one read of the list and one test of each app, and an app's test answer that was asked before
// another's never replaces the newer one.
// The tests of one tab share Settings' queue of four: a test a case leaves unanswered is answered when the case ends.
const open: Asked[] = [];
afterEach(() => { for (const asked of open.splice(0)) asked.answers.splice(0).forEach(answer => answer(Response.json({}, { status: 500 }))); vi.unstubAllGlobals(); });
const item = (key: string, state: AppItem['state']): AppItem => {
 const app = apps.find(each => each.key === key)!;
 return { key, name: app.name, mark: app.mark, category: app.category, source: app.source, state, agents: [{ id: 'a-1', name: 'Lead', connection: 'c-1', main: true, own: true, state }], use: '', can: '', words: app.name };
};
type Asked = { kept: number, lists: number, tests: string[], answers: ((response: Response) => void)[] };
function engine(list: AppItem[]) {
 const asked: Asked = { kept: 0, lists: 0, tests: [], answers: [] }; open.push(asked);
 vi.stubGlobal('fetch', (url: string) => {
  const address = new URL(url, 'http://gtm.test');
  if (address.searchParams.has('test')) { asked.tests.push(address.searchParams.get('test')!); return new Promise<Response>(resolve => asked.answers.push(resolve)); }
  if (address.searchParams.has('kept')) { asked.kept++; return Promise.resolve(Response.json({ kept: false })); }
  asked.lists++;
  return Promise.resolve(Response.json({ apps: list }));
 });
 return asked;
}
let companies = 0;
const tested = (state: string) => new Response(JSON.stringify({ state, agents: [{ id: 'a-1', state }] }), { status: 200 });

test('one page draw makes one read of the apps and one test of each app that is on, however many parts show them', async () => {
 const asked = engine([item('linear', 'checking'), item('klaviyo', 'checking'), item('notion', 'off')]);
 const company = `c-once-${++companies}`;
 const Parts = () => <><AppsSection slug="rs" company={company} owner failed={false}/><Second company={company}/></>;
 function Second({ company }: { company: string }) { useCompanyApps(useAppsReader(company)); return null; }
 await render(<LanguageProvider language="en"><AppsSheetProvider company={company} person="p-owner" owner rtl={false}><Parts/></AppsSheetProvider></LanguageProvider>);
 await expect.poll(() => asked.tests.length, { timeout: 4000 }).toBe(2);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(asked.lists).toBe(1);
 expect(asked.kept).toBe(1);
 expect([...asked.tests].sort()).toEqual(['klaviyo', 'linear']);
});

test('a test asked again for an app is the one that answers: the older test\'s answer, landing last, never replaces it', async () => {
 const asked = engine([item('linear', 'checking')]);
 const company = `c-order-${++companies}`;
 const reader = { company, person: '', language: 'en' };
 function Show() { const held = useCompanyApps(reader); return <p data-state>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
 await render(<LanguageProvider language="en"><Show/></LanguageProvider>);
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
 retestApp(reader, 'linear');
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = asked.answers;
 const state = () => document.querySelector('[data-state]')?.textContent;
 second(tested('connected'));
 await expect.poll(state, { timeout: 4000 }).toBe('connected');
 first(tested('attention'));
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(state()).toBe('connected');
});

test('an older test that answers first does not stop the newer one from answering after it', async () => {
 const asked = engine([item('linear', 'checking')]);
 const company = `c-first-${++companies}`;
 const reader = { company, person: '', language: 'en' };
 function Show() { const held = useCompanyApps(reader); return <p data-state>{held?.find(each => each.key === 'linear')?.state ?? 'none'}</p>; }
 await render(<LanguageProvider language="en"><Show/></LanguageProvider>);
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(1);
 retestApp(reader, 'linear');
 await expect.poll(() => asked.answers.length, { timeout: 4000 }).toBe(2);
 const [first, second] = asked.answers;
 const state = () => document.querySelector('[data-state]')?.textContent;
 first(tested('attention'));
 await expect.poll(state, { timeout: 4000 }).toBe('attention');
 second(tested('connected'));
 await expect.poll(state, { timeout: 4000 }).toBe('connected');
});
