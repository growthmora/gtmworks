import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps, ReactNode } from 'react';
import { LooksProvider } from '@/lib/agent-looks-client';
import { LanguageProvider } from '@/lib/i18n-client';
import { ToastHost } from '@/app/toast';
import { MadeCard } from '@/app/agent-card';
import { AgentSeersProvider } from '@/app/agent-seers-client';
import { seenBy, type AgentSeers } from '@/lib/agent-seers.mjs';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1548: the "Agent made" card says who in the Company sees the new Agent, and a person who may change it chooses there.
// Shell gives the card the server's read and save (app/agent-seers-client); here they are stand-ins.
const read = vi.fn<(company: string, agent: string) => Promise<AgentSeers | null>>();
const save = vi.fn<(company: string, person: string, agent: string, visible: boolean) => Promise<string>>();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/agents-test/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { read.mockReset(); save.mockReset(); refresh.mockReset(); });

const made = { id: 'ag-reels', connection_id: 'c-1', name: 'Reels Ideas', job: 'Ideas for Reels.', apps: [], fresh: false, created_at: '2026-12-04T09:00:00Z' };
const team = (mona = false): AgentSeers => ({ seen: mona ? 'some' : 'admins', count: mona ? 1 : null, members: [
 { person: 'p-sara', name: 'Sara', role: 'manager', on: false }, { person: 'p-mona', name: 'Mona', role: 'contributor', on: mona },
 { person: 'p-ali', name: 'Ali', role: 'viewer', on: false }] });
// The database the stand-ins read and write: each save the database keeps turns that Member's row, and a read answers
// the rows as they stand, counted as lib/agent-seers counts them.
function held(start: AgentSeers) {
 let now = start;
 read.mockImplementation(async () => now);
 save.mockImplementation(async (_company, person, _agent, visible) => {
  const members = now.members!.map(member => member.person === person ? { ...member, on: visible } : member);
  now = { ...seenBy(members), members };
  return '';
 });
 return { turn: (person: string, on: boolean) => { const members = now.members!.map(member => member.person === person ? { ...member, on } : member); now = { ...seenBy(members), members }; } };
}
function Page({ language = 'en', person = 'p-owner', children }: { language?: Language, person?: string, children: ReactNode }) {
 return <div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><LanguageProvider language={language}><ToastHost/>
  <LooksProvider looks={{ agents: {}, removed: {} }} change={null}><AgentSeersProvider place={{ company: 'co-1', person, read, save }}>{children}</AgentSeersProvider></LooksProvider></LanguageProvider></div>;
}
const card = () => page.getByRole('group', { name: 'Agent made: Reels Ideas' });
const row = () => document.querySelector('.ac-seen');

test('an Agent just made says Administrators only; the Administrator chooses Mona in the card and it then reads Administrators and 1 Member', async () => {
 held(team());
 await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.element(card().getByText('Who sees it')).toBeVisible();
 await expect.element(card().getByText('Administrators only')).toBeVisible();
 expect(read).toHaveBeenCalledWith('co-1', 'ag-reels');
 const choose = card().getByRole('button', { name: 'Choose who sees Reels Ideas' });
 await expect.element(choose).toHaveTextContent('Choose');
 await expect.element(choose).toHaveAttribute('aria-expanded', 'false');
 expect(document.querySelector('.ac-seers')).toBeNull();
 await choose.click();
 await expect.element(choose).toHaveAttribute('aria-expanded', 'true');
 // The Members who are not Administrators, each with their Role and a switch, off as the database holds it.
 expect([...document.querySelectorAll('.ac-seers__who')].map(who => who.textContent)).toEqual(['SaraManager', 'MonaContributor', 'AliViewer']);
 const mona = card().getByRole('switch', { name: 'Mona · Reels Ideas' });
 await expect.element(mona).toHaveAttribute('aria-checked', 'false');
 await mona.click();
 // The same save Settings › Members makes, so the database checks the Role again and writes the Activity log line.
 expect(save).toHaveBeenCalledWith('co-1', 'p-mona', 'ag-reels', true);
 await expect.element(mona).toHaveAttribute('aria-checked', 'true');
 await expect.element(card().getByText('Administrators and 1 Member')).toBeVisible();
 await expect.element(page.getByText('Reels Ideas now shows for Mona')).toBeVisible();
 expect(refresh).toHaveBeenCalled();
 await card().getByRole('switch', { name: 'Ali · Reels Ideas' }).click();
 await expect.element(card().getByText('Administrators and 2 Members')).toBeVisible();
 await card().getByRole('switch', { name: 'Sara · Reels Ideas' }).click();
 await expect.element(card().getByText('Everyone in the Company')).toBeVisible();
});

test('a refused switch turns back with its reason and the card keeps its words', async () => {
 read.mockResolvedValue(team(true));
 save.mockResolvedValue('agentVisibilityFailed');
 await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await card().getByRole('button', { name: 'Choose who sees Reels Ideas' }).click();
 const mona = card().getByRole('switch', { name: 'Mona · Reels Ideas' });
 await mona.click();
 await expect.element(card().getByRole('alert')).toHaveTextContent('Couldn’t change who sees this agent. Try again.');
 await expect.element(mona).toHaveAttribute('aria-checked', 'true');
 await expect.element(card().getByText('Administrators and 1 Member')).toBeVisible();
});

test('a Contributor reads the row without Choose', async () => {
 read.mockResolvedValue({ seen: 'some', count: null, members: null });
 await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.element(card().getByText('Administrators and the Members chosen')).toBeVisible();
 expect(card().getByRole('button', { name: /Choose/ }).elements()).toEqual([]);
 expect(document.querySelector('.ac-seers')).toBeNull();
});

test('a Company with no Member but its Administrators has nobody to choose', async () => {
 read.mockResolvedValue({ seen: 'admins', count: null, members: [] });
 await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.element(card().getByText('Administrators only')).toBeVisible();
 expect(card().getByRole('button', { name: /Choose/ }).elements()).toEqual([]);
});

test('a card drawn under no provider reads nothing and has no row', async () => {
 await render(<div className="gw"><LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }} change={null}><MadeCard slug="agents-test" agent={made}/></LooksProvider></LanguageProvider></div>);
 await expect.element(card().getByText('Job')).toBeVisible();
 expect(read).not.toHaveBeenCalled();
 expect(row()).toBeNull();
});

test('a read that fails draws no row rather than a guess', async () => {
 read.mockResolvedValue(null);
 await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.poll(() => read.mock.calls.length).toBe(1);
 await expect.element(card().getByText('Job')).toBeVisible();
 expect(row()).toBeNull();
});

test('in Arabic the row, its count and Choose are worded as the reference words them', async () => {
 held(team());
 await render(<Page language="ar"><MadeCard slug="agents-test" agent={made}/></Page>);
 const arCard = page.getByRole('group', { name: 'وكيل اتعمل: Reels Ideas' });
 await expect.element(arCard.getByText('مين يشوفه')).toBeVisible();
 await expect.element(arCard.getByText('الأدمنز بس')).toBeVisible();
 await arCard.getByRole('button', { name: 'اختار مين يشوف Reels Ideas' }).click();
 await arCard.getByRole('switch', { name: 'Mona · Reels Ideas' }).click();
 await expect.element(arCard.getByText('الأدمنز وعضو واحد')).toBeVisible();
 await arCard.getByRole('switch', { name: 'Ali · Reels Ideas' }).click();
 await expect.element(arCard.getByText('الأدمنز وعضوين')).toBeVisible();
});

test("the card reads again when Choose is opened, after each switch settles, and when Shell's place comes back from a refresh", async () => {
 const db = held(team());
 const screen = await render(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.element(card().getByText('Administrators only')).toBeVisible();
 // Another Manager turns Mona on: opening Choose reads it.
 db.turn('p-mona', true);
 await card().getByRole('button', { name: 'Choose who sees Reels Ideas' }).click();
 await expect.element(card().getByText('Administrators and 1 Member')).toBeVisible();
 await expect.element(card().getByRole('switch', { name: 'Mona · Reels Ideas' })).toHaveAttribute('aria-checked', 'true');
 // A save written by the database whose answer never came back: the switch says it was not sent, and the read after it
 // shows the row the database holds.
 save.mockImplementationOnce(async (_company, person, _agent, visible) => { db.turn(person, visible); throw new TypeError('Failed to fetch'); });
 const ali = card().getByRole('switch', { name: 'Ali · Reels Ideas' });
 await ali.click();
 await expect.element(card().getByText('Administrators and 2 Members')).toBeVisible();
 await expect.element(ali).toHaveAttribute('aria-checked', 'true');
 // The Team dialog turns Sara on and refreshes: Shell gives a new place, and the card reads again.
 db.turn('p-sara', true);
 const calls = read.mock.calls.length;
 await screen.rerender(<Page><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.poll(() => read.mock.calls.length).toBeGreaterThan(calls);
 await expect.element(card().getByText('Everyone in the Company')).toBeVisible();
});

// #3478: the database refuses a Manager their own row (set_agent_visible, #3465), so Sara, a Manager, reads her own row as
// words, as Settings › Members draws it; every other Member's row keeps its switch.
test("a Manager's own row in Choose reads as words, with no switch the database would refuse", async () => {
 held(team(true));
 const screen = await render(<Page person="p-sara"><MadeCard slug="agents-test" agent={made}/></Page>);
 await card().getByRole('button', { name: 'Choose who sees Reels Ideas' }).click();
 await expect.element(card().getByRole('switch', { name: 'Mona · Reels Ideas' })).toHaveAttribute('aria-checked', 'true');
 expect(card().getByRole('switch', { name: 'Sara · Reels Ideas' }).elements()).toEqual([]);
 await expect.element(card().getByText('Hidden from you')).toBeVisible();
 await expect.element(card().getByRole('switch', { name: 'Ali · Reels Ideas' })).toBeVisible();
 // Turned on by an Administrator, her row reads so once the card reads again.
 read.mockResolvedValue({ seen: 'some', count: 2, members: team(true).members!.map(member => member.person === 'p-sara' ? { ...member, on: true } : member) });
 await screen.rerender(<Page person="p-sara"><MadeCard slug="agents-test" agent={made}/></Page>);
 await expect.element(card().getByText('Shown to you')).toBeVisible();
});

test("in Arabic a Manager's own row reads as the Team table words it", async () => {
 held(team());
 await render(<Page language="ar" person="p-sara"><MadeCard slug="agents-test" agent={made}/></Page>);
 const arCard = page.getByRole('group', { name: 'وكيل اتعمل: Reels Ideas' });
 await arCard.getByRole('button', { name: 'اختار مين يشوف Reels Ideas' }).click();
 await expect.element(arCard.getByText('مخفي عنك')).toBeVisible();
 expect(arCard.getByRole('switch', { name: 'Sara · Reels Ideas' }).elements()).toEqual([]);
});
