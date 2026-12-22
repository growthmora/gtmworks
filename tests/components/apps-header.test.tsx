import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AppsList, AppDetail, type AppItem, type AppsPlace } from '@/app/settings-apps-client';
import en from '@/lib/messages/apps.en.json';
import type { AppAgent } from '@/lib/app-catalogue.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/sheet.css';
import '@/app/apps.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

// #2699 (class B): at a phone's width the Connect apps sheet's title never wraps a few letters a line beside its badges
// ("3 connected", "1 waiting for a sign-in"): the badges take a line of their own under it. An App's own page and the
// own-tool form keep their title whole beside the back and close buttons, a long App name included.
const lead: AppAgent = { id: 'a-1', name: 'Lead', connection: 'c-1', main: true, own: true, state: 'connected' };
const app = (key: string, name: string, state: AppItem['state']): AppItem => ({ key, name, mark: key.slice(0, 2).toUpperCase(), category: 'more', source: 'custom', auth: 'none', state, use: '', can: '', words: name,
  agents: [{ ...lead, state }] });
const items = [app('one', 'one', 'connected'), app('two', 'two', 'connected'), app('three', 'three', 'connected'), app('wait', 'wait', 'waiting'), app('fix', 'fix', 'attention')];
const sheet: AppsPlace = { kind: 'sheet', slug: 'rs', open: vi.fn(), back: vi.fn(), close: vi.fn() };
const drawn = (body: React.ReactNode) => render(<>
  <div className="gw"><div className="apps-sheet" style={{ width: 390, padding: 16, boxSizing: 'border-box' }}>{body}</div></div></>);
// One line of the title: its box is no taller than one line, and wider than its longest word.
const oneLine = (title: HTMLElement) => title.getBoundingClientRect().height <= parseFloat(getComputedStyle(title).lineHeight) * 1.2;

test(`at 390 px the sheet's title keeps one line, with its badges on a line of their own under it`, async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })));
  const text = (en) as Record<string, string>;
  await drawn(<AppsList company="c-header" place={sheet} owner items={items} text={text}/>);
  const title = document.getElementById('apps-title')!;
  const badges = document.querySelector('.apps-tallies')!;
  await expect.poll(() => badges.querySelectorAll('.badge').length).toBe(3);
  expect(oneLine(title), `title ${title.getBoundingClientRect().width}×${title.getBoundingClientRect().height}`).toBe(true);
  expect(title.getBoundingClientRect().width).toBeGreaterThan(120);
  expect(badges.getBoundingClientRect().top).toBeGreaterThanOrEqual(title.getBoundingClientRect().bottom - 1);
  vi.unstubAllGlobals();
});

test('at 390 px an App page with a long name and the own-tool form keep their titles whole beside their buttons', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ history: { added: null, connected: null } }), { status: 200 })));
  const long = app('mailchimp-transactional', 'Mailchimp Transactional', 'connected');
  const page = await drawn(<AppDetail place={sheet} company="c-header" owner item={long} text={en as Record<string, string>} failed={false}/>);
  const words = (title: HTMLElement) => { const range = document.createRange(); range.selectNodeContents(title); return [...range.getClientRects()].length; };
  const title = document.getElementById('apps-title')!;
  await expect.poll(() => title.textContent).toBe('Mailchimp Transactional');
  expect(title.getBoundingClientRect().width).toBeGreaterThan(120);
  expect(words(title)).toBeLessThanOrEqual(2);
  await page.unmount();
  const own: AppItem = { key: 'own', name: 'Your own tool (MCP)', mark: 'MC', category: 'more', source: 'own', state: 'off', use: '', can: '', words: '', agents: [{ ...lead, state: 'off' }] };
  await drawn(<AppDetail place={sheet} company="c-header" owner item={own} text={en as Record<string, string>} failed={false}/>);
  expect(document.getElementById('apps-title')!.getBoundingClientRect().width).toBeGreaterThan(120);
  vi.unstubAllGlobals();
});

// What comes with the apps (the tally, an Administrator's own tool, the kinds) has its place kept while they are read, so
// the list under it starts where it will stay: it used to drop by up to 72 px as a person reached for it.
for (const width of [390, 760]) test(`at ${width} px the list starts where it will stay once the apps are read`, async () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  const settings: AppsPlace = { kind: 'address', slug: 'rs' };
  const own: AppItem = { key: 'own', name: 'Your own tool (MCP)', mark: 'MC', category: 'more', source: 'own', state: 'off', use: '', can: '', words: '', agents: [{ ...lead, state: 'off' }] };
  const list = (read: AppItem[] | undefined) => <div className="gw"><div className="sov sov-apps" style={{ width }}><AppsList company="c-header" place={settings} owner items={read} text={en as Record<string, string>}/></div></div>;
  const screen = await render(list(undefined));
  const top = () => Math.round(document.getElementById('apps-body')!.getBoundingClientRect().top);
  const reading = top();
  await screen.rerender(list([app('one', 'one', 'connected'), own]));
  await expect.element(screen.getByRole('link', { name: 'Add your own tool' })).toBeVisible();
  expect(top()).toBe(reading);
  vi.unstubAllGlobals();
});
