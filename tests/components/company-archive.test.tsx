import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CompanyArchive } from '@/app/settings-company-archive';
import { ToastHost } from '@/app/toast';
import { messages as en } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #3912: the Company's auto-archive control reads every Agent's choice, says how many are set differently, saves the
// chosen value for every Agent through the settings route, and is read-only for a Member who is not an Administrator.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });
const agents=[{agent:'a1',name:'Lead',value:'off'},{agent:'a2',name:'Writer',value:'7'},{agent:'a3',name:'Ads',value:'7'},{agent:'a4',name:'SEO',value:'off'}];
const read={state:'found',agents};

test('an Administrator sees how many Agents differ, saves After 12 hours and the control reads the new value', async () => {
 const sent: object[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const asked = new URL(url, 'http://x');
  if (asked.searchParams.get('kept') === '1') return Promise.resolve(new Response(JSON.stringify({ kept: false }), { status: 200 }));
  if (asked.pathname === '/api/agent-settings') {
   sent.push(JSON.parse(String(init?.body)));
   return Promise.resolve(new Response(JSON.stringify({ value: '0.5', savedAt: Date.now(),
    agents: agents.map(agent => ({ agent: agent.agent, name: agent.name, outcome: 'written' })) }), { status: 200 }));
  }
  if (asked.searchParams.get('part') === 'companyArchive') return Promise.resolve(new Response(JSON.stringify({ data: read, readAt: Date.now() }), { status: 200 }));
  return Promise.resolve(new Response('{}', { status: 404 }));
 });
 const screen = await render(<><ToastHost /><CompanyArchive company="10000000-0000-0000-0000-000000000912" owner asked={1} /></>);
 const select = screen.getByRole('combobox', { name: en.settingsCompanyArchiveLabel });
 await expect.poll(() => (select.element() as HTMLSelectElement).value).toBe('off');
 expect(document.querySelector('#co-archive-differ')?.textContent).toBe('2 Agents are set differently');
 await select.selectOptions('0.5');
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toEqual({ company: '10000000-0000-0000-0000-000000000912', setting: 'archive', value: '0.5' });
 await expect.poll(() => (select.element() as HTMLSelectElement).value).toBe('0.5');
 expect(document.querySelector('#co-archive-differ')).toBeNull();
 await expect.element(screen.getByText(en.settingsCompanyArchiveApplied)).toBeVisible();
 await screen.unmount();
});

test('a Manager reads the Company control with no change and its line', async () => {
 const calls: string[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const asked = new URL(url, 'http://x');
  calls.push(`${init?.method ?? 'GET'} ${asked.pathname}${asked.searchParams.get('part') ? `?part=${asked.searchParams.get('part')}` : ''}`);
  if (asked.searchParams.get('kept') === '1') return Promise.resolve(new Response(JSON.stringify({ kept: false }), { status: 200 }));
  if (asked.searchParams.get('part') === 'companyArchive') return Promise.resolve(new Response(JSON.stringify({ data: read, readAt: Date.now() }), { status: 200 }));
  return Promise.resolve(new Response('{}', { status: 404 }));
 });
 const screen = await render(<><CompanyArchive company="10000000-0000-0000-0000-000000000913" owner={false} asked={1} /></>);
 await expect.poll(() => document.querySelector('#co-archive')?.getAttribute('data-fact')).toBe('true');
 await expect.poll(() => document.querySelector('#co-archive')?.textContent).toContain(en.settingsCompanyArchiveOff);
 expect(document.querySelector('select#co-archive')).toBeNull();
 await expect.element(screen.getByText(en.settingsCompanyArchiveReadOnly)).toBeVisible();
 expect(calls.some(call => call.startsWith('POST'))).toBe(false);
 await screen.unmount();
});
