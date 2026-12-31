import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { cdp, page } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { FeedWhen, LogDays, LogFilters } from '@/app/c/[slug]/log/log-client';
import { FeedText, LogEntry } from '@/app/c/[slug]/log/entries';
import { entryOf } from '@/lib/activity-log-read';
import { LogEmpty, LogLoading } from '@/app/c/[slug]/log/parts';
import { i18n } from '@/lib/i18n.mjs';
import { logEmptyNote } from '@/lib/activity-log.mjs';
import { twoFrames } from './two-frames';
import '@/app/globals.css';
import '@/app/log.css';

// The Activity log's filters and its empty note, as the page draws them (moved from activity-log.spec.ts, #218). A
// choice reloads the page with the filter in its address, so the router's push is what a choice does.
const push = vi.hoisted(() => vi.fn<(href: string) => void>());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { push.mockClear(); });

const gone = 'a:ffffffff-ffff-ffff-ffff-ffffffffffff';
const people = [{ value: 'p:20000000-0000-0000-0000-000000000002', label: 'Marta' }];
const agents = [{ value: 'a:30000000-0000-0000-0000-000000000001', label: 'Cora' }];
const log = (who: string, total: number) => <>
 <LogFilters slug="pq-learning" filters={{who,kind:'all',period:'all'}} people={people} agents={agents} count={0}/>
 <div className="lgp-body"><LogEmpty t={i18n().t} slug="pq-learning" note={logEmptyNote({ companyRows: total })}/></div>
</>;

test('a filter that matches nothing says so, still holds once the page has loaded, and offers everything back', async () => {
 const screen = await render(log(gone, 12));
 await expect.element(screen.getByText('Nothing matches these filters.')).toBeVisible();
 // The filters draw their own Show everything link; the note's is the one inside the note.
 await expect.element(page.elementLocator(document.querySelector('.lgp-empty')!).getByRole('link', { name: 'Show everything' })).toHaveAttribute('href', '/c/pq-learning/log');
 await twoFrames();
 expect(push).not.toHaveBeenCalled();
 await expect.element(screen.getByLabelText('Who')).toHaveValue(gone);
 await screen.unmount();

 // A log with no rows at all says it is empty, and has nothing to offer back.
 const empty = await render(log('all', 0));
 await expect.element(empty.getByText(/^Nothing in the log yet\./)).toBeVisible();
 expect(document.querySelector('.lgp-empty a')).toBeNull();
});

test('a filter whose person or Agent is no longer listed shows as such, and Everyone clears it', async () => {
 const screen = await render(log(gone, 12));
 const who = screen.getByLabelText('Who');
 await expect.element(who).toHaveValue(gone);
 expect((who.element() as HTMLSelectElement).selectedOptions[0].textContent).toBe('No longer listed');
 await twoFrames();
 expect(push).not.toHaveBeenCalled();
 await who.selectOptions('all');
 expect(push.mock.calls).toEqual([['/c/pq-learning/log']]);
 await screen.rerender(log('all', 12));
 await expect.element(screen.getByLabelText('Who')).toHaveValue('all');
 // The old board's Card filter left with it (#846).
 expect(screen.getByLabelText('Card').elements()).toHaveLength(0);
});

// #818: the log draws its times and day headings through the one reader-zone rule (app/agent-made.tsx). The server, in
// UTC, draws them in UTC and hidden; once the page hydrates in Cairo (two hours ahead in November, so 22:30 UTC is the
// next day there) the day heading, the row's numeric hour and a feed's day · time read Cairo's, with no hydration error.
test('the log\'s day headings and times the server drew in UTC read in the reader\'s own zone once it hydrates', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 const row = { id: 1, created_at: '2025-11-12T22:30:00Z', actor_kind: 'system', actor_id: null, subject: 'company', action: 'company.created' } as const;
 const view = () => <><div className="gw"><div className="log-page">
  <LogDays items={[{ id: 1, at: row.created_at, node: <LogEntry entry={entryOf(row, {} as never, i18n().t)} me="" t={i18n().t}/> }]}/>
  <FeedWhen value="2025-11-12T06:05:00Z"/>
 </div></div></>;
 for (const [utc, cairo] of [
  [['Wed, Nov 12, 2025', '10:30 PM', 'Wed, Nov 12, 2025 · 6:05 AM'], ['Thu, Nov 13, 2025', '12:30 AM', 'Wed, Nov 12, 2025 · 8:05 AM']],
 ] as const) {
  await zone('UTC');
  const host = document.body.appendChild(document.createElement('div'));
  host.innerHTML = renderToString(view());
  const drawn = () => [...host.querySelectorAll('.lg-day__h, time')];
  expect(drawn().map(node => [node.textContent, getComputedStyle(node).visibility])).toEqual(utc.map(text => [text, 'hidden']));
  await zone('Africa/Cairo');
  const recoverable = vi.fn();
  const root = await act(async () => hydrateRoot(host, view(), { onRecoverableError: recoverable }));
  try {
   await expect.poll(() => drawn().map(node => node.textContent)).toEqual(cairo);
   expect(drawn().map(node => getComputedStyle(node).visibility)).toEqual(cairo.map(() => 'visible'));
   expect(recoverable).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); host.remove(); }
 }
});

// #1568 (ADR 0062): an Agent's own save is a line under the Agent's name and face: the Skill it learned, improved or
// removed, or that it updated one of its memory stores, which never shows a note.
test('an Agent\'s own Skill and memory saves read under the Agent', async () => {
 const agent = '30000000-0000-0000-0000-000000001568';
 const people = { members: [], agents: [{ id: agent, name: 'Lead', connection_id: 'c', is_default: true }] };
 const save = (id: number, action: string, details: Record<string, string>) => ({ id, created_at: '2026-12-04T23:07:54Z', actor_kind: 'agent', actor_id: agent,
  actor_name: 'Lead', subject: 'agent', agent_id: agent, action, details: { agent_name: 'Lead', act: 'a'.repeat(32), ...details }, body: null, source: 'hermes_agent_audit', source_id: id });
 const rows = [
  save(1, 'agent_skill_learned', { skill: 'faq-tuesday' }),
  save(2, 'agent_skill_improved', { skill: 'gtmworks-agents-and-routines' }),
  save(3, 'agent_skill_removed', { skill: 'old-hashtags' }),
  save(4, 'agent_memory_saved', { store: 'memory' }),
  save(5, 'agent_memory_saved', { store: 'user' }),
 ];
 const lines = async () => {
  const screen = await render(<>{rows.map(row => <div className="lg-row" key={row.id}>
   <LogEntry entry={entryOf(row as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role="owner"/></div>)}</>);
  await expect.element(screen.getByText('Lead').first()).toBeVisible();
  const read = [...document.querySelectorAll('.lg-line')].map(line => line.textContent);
  expect(document.querySelectorAll('.lg-face').length, 'each line wears the Agent\'s face').toBe(rows.length);
  // #2066: the learned and improved rows open their Skill's page; the removed row and the memory saves stay plain.
  const quote = (text: string) => `“${text}”`;
  const skillHref = (skill: string) => `/c/pq-learning/settings?section=learning&agent=${agent}&skill=${skill}`;
  expect([...document.querySelectorAll('.lg-obj a')].map(link => [link.textContent, link.getAttribute('href')])).toEqual([
   [quote('faq-tuesday'), skillHref('faq-tuesday')],
   [quote('gtmworks-agents-and-routines'), skillHref('gtmworks-agents-and-routines')],
  ]);
  await screen.unmount();
  return read;
 };
 expect(await lines()).toEqual([
  'Lead learned the skill “faq-tuesday”',
  'Lead improved the skill “gtmworks-agents-and-routines”',
  'Lead removed the skill “old-hashtags”',
  'Lead updated its own memory notes',
  'Lead updated its notes about the people it works with',
 ]);
});

// #2066: the link follows the Settings overlay's own rule: an Administrator, a Manager and a Contributor open Learning; a
// Viewer keeps the row as plain text, as does a Skill name the page would not accept.
test('a learned Skill links for the Roles that read Learning, and stays plain for a Viewer or an unaccepted name', async () => {
 const agent = '30000000-0000-0000-0000-000000002066';
 const people = { members: [], agents: [{ id: agent, name: 'Lead', connection_id: 'c', is_default: true }] };
 const row = (skill: string) => ({ id: 1, created_at: '2026-12-09T09:00:00Z', actor_kind: 'agent', actor_id: agent,
  actor_name: 'Lead', subject: 'agent', agent_id: agent, action: 'agent_skill_improved',
  details: { agent_name: 'Lead', skill }, body: null, source: 'hermes_agent_audit', source_id: 1 });
 const shown = async (role: string, skill = 'weekly-recap') => {
  const screen = await render(<><div className="lg-row">
   <LogEntry entry={entryOf(row(skill) as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role={role}/>
  </div></>);
  const link = document.querySelector<HTMLAnchorElement>('.lg-obj a');
  const read = { href: link?.getAttribute('href'), text: link?.textContent, line: document.querySelector('.lg-line')?.textContent };
  await screen.unmount();
  return read;
 };
 const href = `/c/pq-learning/settings?section=learning&agent=${agent}&skill=weekly-recap`;
 for (const role of ['owner', 'manager', 'contributor'])
  expect(await shown(role), role).toEqual({ href, text: '“weekly-recap”', line: 'Lead improved the skill “weekly-recap”' });
 expect(await shown('viewer')).toEqual({ href: undefined, text: undefined, line: 'Lead improved the skill “weekly-recap”' });
 expect(await shown('owner', 'Weekly Recap')).toEqual({ href: undefined, text: undefined, line: 'Lead improved the skill “Weekly Recap”' });
});

// #2066: the Agent details' log and the one-line feeds (Latest activity, Numbers) open the same Skill page.
test('the details log and the Latest activity feed link a learned Skill to its page', async () => {
 const agent = '30000000-0000-0000-0000-000000002067';
 const people = { members: [], agents: [{ id: agent, name: 'Lead', connection_id: 'c', is_default: true }] };
 const row = { id: 1, created_at: '2026-12-09T09:00:00Z', actor_kind: 'agent', actor_id: agent, actor_name: 'Lead', subject: 'agent',
  agent_id: agent, action: 'agent_skill_learned', details: { agent_name: 'Lead', skill: 'weekly-recap' }, body: null, source: 'hermes_agent_audit', source_id: 1 };
 const href = `/c/pq-learning/settings?section=learning&agent=${agent}&skill=weekly-recap`;
 {
  const screen = await render(<>
   <div className="lg-row"><LogEntry entry={entryOf(row as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role="manager"/></div>
   <span className="feed__t"><FeedText entry={entryOf(row as never, people, i18n().t)} t={i18n().t} slug="pq-learning" role="manager"/></span>
  </>);
  const quotes = '“weekly-recap”';
  const text = `Lead learned the skill ${quotes}`;
  await expect.element(screen.getByText(text, { exact: false }).first()).toBeVisible();
  expect(document.querySelector('.lg-line')?.textContent).toBe(text);
  expect(document.querySelector('.feed__t')?.textContent).toBe(text);
  expect([...document.querySelectorAll('.lg-obj a, .feed__t a')].map(link => link.getAttribute('href'))).toEqual([href, href]);
  await screen.unmount();
 }
});

// #2139 (ADR 0051): an act made through an Outside assistant says so on its row, «from Claude», beside the time; a row made
// in the browser says nothing of the kind.
test('a row an Outside assistant made says it came from that assistant, and a browser row does not', async () => {
 const lead = '30000000-0000-0000-0000-000000002139';
 const omar = '20000000-0000-0000-0000-000000002139';
 const people = { members: [{ person_id: omar, removed_at: null, people: { name: 'Omar' } }], agents: [{ id: lead, name: 'Lead', connection_id: 'c', is_default: true }] };
 const sent = (id: number, via: string | null) => ({ id, created_at: '2026-12-09T09:00:00Z', actor_kind: 'person', actor_id: omar, actor_name: 'Omar', subject: 'agent',
  agent_id: lead, action: 'conversation_message', details: { agent_name: 'Lead', private: true, teller: omar }, body: null, source: 'outside_assistant', source_id: id, via });
 const lines = async () => {
  const screen = await render(<>{[sent(1, 'Claude'), sent(2, null)].map(row => <div className="lg-row" key={row.id}>
   <LogEntry entry={entryOf(row as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role="owner"/></div>)}</>);
  await expect.element(screen.getByText('Omar').first()).toBeVisible();
  const marks = [...document.querySelectorAll('.lg-row')].map(row => row.querySelector('.lg-via')?.textContent ?? null);
  expect([...document.querySelectorAll('.lg-via')].map(mark => mark.getAttribute('data-via'))).toEqual(['Claude']);
  await screen.unmount();
  return marks;
 };
 expect(await lines()).toEqual(['from Claude', null]);
});

// #3370: the period and kind choices load the log with every filter in its address, Who included; a chosen range names
// its two days, and the days are the reader's own zone.
test('the kind and period filters load the log with every filter in its address (#3370)', async () => {
 const who = people[0].value;
 const filters = (next: Record<string, string | undefined> = {}) => ({ who, kind: 'all', period: 'all', ...next });
 const view = (state: ReturnType<typeof filters>) => <>
  <LogFilters slug="pq-learning" filters={state} people={people} agents={agents} count={3}/>
 </>;
 const screen = await render(view(filters()));
 await screen.getByLabelText('Kind').selectOptions('apps');
 expect(push.mock.calls.at(-1)).toEqual([`/c/pq-learning/log?who=${encodeURIComponent(who)}&kind=apps`]);
 // A second choice before the first address arrives keeps the first, never the props the page was drawn with.
 await screen.getByLabelText('Period').selectOptions('7');
 expect(push.mock.calls.at(-1)![0]).toMatch(new RegExp(`^/c/pq-learning/log\\?who=${encodeURIComponent(who)}&kind=apps&period=7&tz=`));
 push.mockClear();
 // A chosen range starts as seven days, today included, whatever the reader's zone.
 await screen.rerender(view(filters({ kind: 'apps' })));
 await screen.getByLabelText('Period').selectOptions('range');
 const rangeUrl = new URL(push.mock.calls.at(-1)![0], 'http://x');
 const fromDay = rangeUrl.searchParams.get('from')!, toDay = rangeUrl.searchParams.get('to')!;
 expect(Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)).toBe(6 * 86400000);
 push.mockClear();
 await screen.rerender(view(filters({ kind: 'apps', period: 'range', from: '2026-12-08', to: '2026-12-14', zone: 'UTC' })));
 await screen.getByLabelText('From').fill('2026-12-09');
 expect(push.mock.calls.at(-1)![0]).toContain('from=2026-12-09');
 expect(push.mock.calls.at(-1)![0]).toContain('to=2026-12-14');
 expect(push.mock.calls.at(-1)![0]).toContain('tz=UTC');
 // Everything clears every filter, not only the one in view.
 expect(screen.getByRole('link', { name: 'Show everything' }).element().getAttribute('href')).toBe('/c/pq-learning/log');
});

// #3370: a line opens its App, Routine, Agent setting or Member, and a thing that is gone stays plain text. A Viewer
// opens no App or Routine page, so those rows stay plain for them too.
test('an App, Routine, Agent setting and Member line open it, and a gone thing has no link (#3370)', async () => {
 const agent = '30000000-0000-0000-0000-000000003370';
 const member = '20000000-0000-0000-0000-000000003370';
 const people = { members: [{ person_id: member, removed_at: null, people: { name: 'Nour' } }],
  agents: [{ id: agent, name: 'Lead', connection_id: 'c', is_default: true }] };
 const row = (id: number, action: string, details: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ id, created_at: `2026-12-14T09:0${id}:00Z`,
  actor_kind: 'person', actor_id: member, actor_name: 'Nour', subject: 'agent', agent_id: agent, action, details, body: null, source: 'hermes_agent_audit', source_id: id, ...over });
 const rows = [
  row(1, 'app_connected', { app: 'airtable' }, { subject: 'company', agent_id: null }),
  row(2, 'routine_changed', { agent_name: 'Lead', routine: 'Weekly report', routine_id: 'aa00000000b1' }),
  row(3, 'agent_setting_changed', { agent_name: 'Lead', setting: 'memory.memory_enabled', old: true, new: false }),
  row(4, 'member_changed', { person_name: 'Nour', old_role: 'viewer', new_role: 'manager' }, { subject: 'member', person_id: member, agent_id: null }),
  row(5, 'routine_deleted', { agent_name: 'Lead', routine: 'Weekly report' }),
  row(6, 'member_removed', { person_name: 'Nour' }, { subject: 'member', person_id: member, agent_id: null }),
  row(7, 'app_connected', { app: 'gone-app' }, { subject: 'company', agent_id: null }),
 ];
 const view = (role: string) => <>{rows.map(each => <div className="lg-row" key={each.id}>
  <LogEntry entry={entryOf(each as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role={role}/></div>)}</>;
 const screen = await render(view('owner'));
 const links = [...document.querySelectorAll<HTMLAnchorElement>('.lg-row .lg-obj a')].map(link => [link.textContent, link.getAttribute('href')]);
 expect(links).toEqual([
  ['“Airtable”', '/c/pq-learning/settings?section=apps&app=airtable'],
  ['“Weekly report”', `/c/pq-learning/settings?section=routines&agent=${agent}&routine=aa00000000b1`],
  ['“Nour”', `/c/pq-learning/settings?section=members#member-${member}`],
 ]);
 expect([...document.querySelectorAll<HTMLAnchorElement>('.lg-act a')].map(link => [link.textContent, link.getAttribute('href')]))
  .toEqual([['Lead', `/c/pq-learning/agents/${agent}/settings?view=advanced`]]);
 await screen.unmount();
 await render(view('viewer'));
 expect([...document.querySelectorAll('.lg-obj a')].map(link => link.getAttribute('href'))).toEqual([`/c/pq-learning/settings?section=members#member-${member}`]);
 expect([...document.querySelectorAll<HTMLAnchorElement>('.lg-act a')].map(link => link.getAttribute('href'))).toEqual([`/c/pq-learning/agents/${agent}/settings`]);
});

// #3370, #4463: an automatic line says more than what happened only where the reader has something to do; one that needs
// nothing, and a person's own line, say nothing of the kind.
test('an automatic line says more only where the reader may act (#3370, #4463)', async () => {
 const agent = '30000000-0000-0000-0000-000000003371';
 const people = { members: [], agents: [{ id: agent, name: 'Lead', connection_id: 'c', is_default: true }] };
 const row = (actor_kind: string, act: { action: string, details: object }, id = 1) => ({ id, created_at: '2026-12-14T09:00:00Z', actor_kind, actor_id: actor_kind === 'system' ? null : agent,
  actor_name: actor_kind === 'system' ? 'gtmworks' : 'Lead', subject: 'agent', agent_id: agent, ...act,
  body: null, source: 'hermes_agent_audit', source_id: id });
 const renamed = { action: 'reserved_skill_renamed', details: { agent_name: 'Lead', skill: 'task-drafts', renamed_to: 'task-drafts-own' } };
 const fallback = { action: 'fallback_model_used', details: { agent_name: 'Lead', from_model: 'vendor/one', to_model: 'vendor/two' } };
 for (const [actor, act, words] of [['system', fallback, 'Its usual model’s accounts ran out. To keep using that model, add another.'], ['system', renamed, undefined], ['agent', renamed, undefined]] as const) {
  const screen = await render(<><div className="lg-row">
   <LogEntry entry={entryOf(row(actor, act) as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role="owner"/></div></>);
  expect(document.querySelector('.lg-auto')?.textContent).toBe(words);
  await screen.unmount();
 }
});


// #3996: a Company knowledge edit shows the text before and after to a reader who may read the knowledge; an older edit
// says the earlier text was not kept, and a Viewer's row carries no text at all.
test('a Company knowledge edit shows the text before and after, or says an older edit kept none', async () => {
 const member = '20000000-0000-0000-0000-000000003996';
 const people = { members: [{ person_id: member, removed_at: null, people: { name: 'Nour' } }], agents: [] };
 const row = (id: number, knowledge?: { old: string, new: string } | 'older') => ({ id, created_at: '2026-12-14T09:00:00Z', actor_kind: 'person', actor_id: member,
  actor_name: 'Nour', subject: 'company', action: 'company_knowledge_changed', details: { part: 'audience', cleared: false }, body: null,
  source: 'company_audit', source_id: id, ...(knowledge ? { knowledge } : {}) });
 const view = (rows: ReturnType<typeof row>[]) => <>{rows.map(each => <div className="lg-row" key={each.id}>
  <LogEntry entry={entryOf(each as never, people, i18n().t)} me="" t={i18n().t} slug="pq-learning" role="owner"/></div>)}</>;
 const screen = await render(view([row(1, { old: 'Old words', new: 'New words' }), row(2, { old: 'New words', new: '' }), row(3, 'older'), row(4)]));
 await expect.element(screen.getByText('Old words')).toBeVisible();
 await expect.element(screen.getByText('New words').first()).toBeVisible();
 await expect.element(screen.getByText('Before', { exact: true }).first()).toBeVisible();
 await expect.element(screen.getByText('After', { exact: true }).first()).toBeVisible();
 const blocks = [...document.querySelectorAll('.lg-row')].map(node => [...node.querySelectorAll('.lg-knowledge')].map(part => part.textContent));
 expect(blocks[0]?.[0]).toBe('BeforeOld wordsAfterNew words');
 expect(blocks[1]?.[0]).toBe('BeforeNew wordsAfterEmpty');
 expect(blocks[2]?.[0], 'an older edit says the earlier text was not kept').toBe('The earlier text was not kept for this edit.');
 expect(blocks[3], 'a row with no text handed to it draws none').toEqual([]);
 await screen.unmount();
});

// #3996: while the Activity log's rows are read, its frame shows the loading placeholder: a busy region whose screen
// reader line says what is loading, and skeleton blocks that stay out of the accessibility tree.
test('the Activity log loading frame is busy, labelled and decorative', async () => {
 const screen = await render(<><div className="gw"><div className="log-page"><div className="lgp"><LogLoading t={i18n().t}/></div></div></div></>);
 const frame = document.querySelector('.log-loading')!;
 expect(frame.getAttribute('aria-busy')).toBe('true');
 expect(frame.querySelector('.sr-only')?.textContent).toBe('Loading the activity log');
 expect(frame.querySelectorAll('.sk').length).toBeGreaterThan(3);
 expect(frame.querySelectorAll('[aria-hidden="true"]').length).toBe(2);
 expect(frame.textContent?.trim()).toBe('Loading the activity log');
 await expect.element(screen.getByText('Loading the activity log')).toBeInTheDocument();
});

test('those who left are offered apart from the Members, and picking one filters the log by them', async () => {
 const former = [{ value: 'p:20000000-0000-0000-0000-000000000009', label: 'Mona' }];
 const screen = await render(<LogFilters slug="pq-learning" filters={{ who: 'all', kind: 'all', period: 'all' }} people={people} former={former} agents={agents} count={3}/>);
 const who = screen.getByLabelText('Who');
 expect([...(who.element() as HTMLSelectElement).querySelectorAll('optgroup')].map(group => group.label)).toEqual(['People', 'Left the Company', 'Agents']);
 await who.selectOptions('Mona');
 expect(push).toHaveBeenLastCalledWith(`/c/pq-learning/log?who=${encodeURIComponent(former[0].value)}`);
});
