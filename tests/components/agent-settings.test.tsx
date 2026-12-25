import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import { AgentAbout, AgentSaveBar, AgentSkills, type AgentSkillRow } from '@/app/settings-agent-form';
import { seedDraft, setDraftValue, useDraftValue, changedValues } from '@/app/settings-draft';
import { AgentPageTabs } from '@/app/agents-place-tabs';
import { AgentDraftGuard } from '@/app/agent-draft-guard';
import { ToastHost } from '@/app/toast';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #161: an Agent's About holds a draft until Save; the bar appears only when the draft differs, Cancel puts back what was
// saved with the focus on About, and every way out of the page keeps it while the draft differs, flashes the bar and puts
// the focus on Save.
const push = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));

beforeEach(async () => { await page.viewport(1440, 900); });
afterEach(() => { push.mockReset(); refresh.mockReset(); vi.restoreAllMocks(); });

// The Agent page as the server draws it: the back link, the tabs, About in its draft, the bar after the panel, the toasts
// the page raises and the guard that holds every way out while the draft differs. Each test takes a new Agent, so the
// page's one draft starts from the read.
let count = 0;
const skillsOf = (list: {name:string,description?:string,enabled?:boolean,learned?:boolean}[]): AgentSkillRow[] => list.map(skill => ({ name: skill.name, description: skill.description ?? '', enabled: skill.enabled ?? true, learned: skill.learned ?? false }));
const agentPage = (description = 'Runs the Meta ads.', skills: AgentSkillRow[] = [], editable = true) => {
 const agent = `ag-${++count}`;
 const view = render(<>
  <ToastHost />
  <a href="#out" id="rail-chats">Chats</a>
  <AgentDraftGuard>
   <a href="#all" id="ag-back">All agents</a>
   <AgentPageTabs slug="rs-learning" agent={agent} tab="settings" name="Lead"/>
   <div id="agp" role="tabpanel"><AgentAbout agent={agent} name="Lead" description={description}/><AgentSkills agent={agent} name="Lead" slug="rs-learning" learning skills={skills} editable={editable}/></div>
   <AgentSaveBar company="10000000-0000-0000-0000-000000000001" agent={agent} name="Lead"/>
  </AgentDraftGuard>
 </>);
 return Object.assign(view, { agent });
};
const bar = () => document.getElementById('dp-savebar')!;

// A click's default action, as the page left it when the guard finished.
function watchClicks() {
 const prevented: boolean[] = [];
 const record = (event: MouseEvent) => { prevented.push(event.defaultPrevented); event.preventDefault(); };
 document.addEventListener('click', record, true);
 return { prevented, stop: () => document.removeEventListener('click', record, true) };
}

test('the bar is hidden until the draft differs, and back to hidden when it matches again', async () => {
 const screen = await agentPage();
 const field = screen.getByRole('textbox', { name: 'What Lead does' });
 await expect.element(field).toHaveValue('Runs the Meta ads.');
 expect(bar().hidden).toBe(true);
 await field.fill('Runs the Meta and Google ads.');
 await expect.element(screen.getByRole('region', { name: 'Save settings' })).toBeVisible();
 await expect.element(screen.getByText('You have unsaved changes')).toBeVisible();
 await field.fill('Runs the Meta ads.');
 await expect.poll(() => bar().hidden).toBe(true);
});

test('Cancel puts back what was saved, puts the focus on About and says so', async () => {
 const screen = await agentPage();
 const field = screen.getByRole('textbox', { name: 'What Lead does' });
 await field.fill('Something else.');
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(field).toHaveValue('Runs the Meta ads.');
 await expect.element(field).toHaveFocus();
 await expect.poll(() => bar().hidden).toBe(true);
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Back to your saved settings');
});

test('Save sends About and shows what the Engine kept, then says the Agent uses it from the next message', async () => {
 const answer = { saved: { about: 'Plans and runs the Meta ads.' } };
 const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 const screen = await agentPage();
 const field = screen.getByRole('textbox', { name: 'What Lead does' });
 await field.fill('  Plans and runs the Meta ads.  ');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 const sent = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
 expect(sent).toEqual({ company: '10000000-0000-0000-0000-000000000001', agent: sent.agent, changes: { about: '  Plans and runs the Meta ads.  ' }, was: { about: 'Runs the Meta ads.' } });
 await expect.element(field).toHaveValue('Plans and runs the Meta ads.');
 await expect.poll(() => bar().hidden).toBe(true);
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Saved. Lead will use the new settings from the next message');
});

test('a Save the server refuses says so and keeps the draft', async () => {
 vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'agentPageFailed' }), { status: 502, headers: { 'Content-Type': 'application/json' } }));
 const screen = await agentPage();
 const field = screen.getByRole('textbox', { name: 'What Lead does' });
 await field.fill('Something else.');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not save the settings. Try again.');
 await expect.element(field).toHaveValue('Something else.');
 await expect.poll(() => bar().hidden).toBe(false);
});

// #3139: a save at Settings' own address reads the page again under a one-off address, which mounts the bar anew. The line
// saying what was not saved is the draft's, so the bar drawn again still says it, until a new Save or Cancel.
test('the line saying what was not saved stays when the page is drawn again and the bar is mounted anew', async () => {
 vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'agentPageFailed' }), { status: 502, headers: { 'Content-Type': 'application/json' } }));
 const screen = await agentPage();
 await screen.getByRole('textbox', { name: 'What Lead does' }).fill('Something else.');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not save the settings. Try again.');
 // The same Agent's bar, mounted anew beside the page, which then goes.
 const again = await render(<><AgentSaveBar company="10000000-0000-0000-0000-000000000001" agent={`ag-${count}`} name="Lead"/></>);
 screen.unmount();
 await expect.element(again.getByRole('alert')).toHaveTextContent('Could not save the settings. Try again.');
 again.unmount();
});

test('a Save that answers after another Agent is opened changes nothing on that Agent', async () => {
 let respond!: (response: Response) => void;
 const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(resolve => { respond = resolve; }));
 const a = await agentPage('Runs the Meta ads.');
 const aField = a.getByRole('textbox', { name: 'What Lead does' });
 await aField.fill('A changed.');
 await a.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => fetchSpy.mock.calls.length).toBe(1);
 // The person cancels and opens another Agent while A's save waits: the store is B's when A's answer arrives.
 const other = `ag-other-${++count}`;
 seedDraft(other, { about: 'Writes the Friday recap.' });
 const b = await render(<><DraftProbe agent={other}/></>);
 await expect.element(b.getByText('Writes the Friday recap.')).toBeVisible();
 respond(new Response(JSON.stringify({ saved: { about: 'A from the server.' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 await new Promise(resolve => setTimeout(resolve, 20));
 await expect.element(b.getByText('Writes the Friday recap.')).toBeVisible();
 expect(changedValues(other)).toEqual({});
 await expect.poll(() => bar().hidden).toBe(true);
 expect(document.querySelector('.toast')?.textContent ?? '').not.toContain('Saved.');
});
function DraftProbe({ agent }: { agent: string }) {
 return <p>{useDraftValue(agent, 'about', '')}</p>;
}

// #4455: the voice's speed is drawn while its read is on its way (#1599). The read, landing between Save and its answer, moved the
// draft on, so the answer was dropped without a word: the Engine held the speed and the bar said "unsaved" for good.
test('a read that lands while Save is on its way does not drop its answer, and the bar goes (#4455)', async () => {
 let respond!: (response: Response) => void;
 const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(resolve => { respond = resolve; }));
 const screen = await agentPage();
 const agent = `ag-${count}`;
 setDraftValue(agent, 'voice.speed', '0.85');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => fetchSpy.mock.calls.length).toBe(1);
 seedDraft(agent, { 'voice.speed': '1' });
 respond(Response.json({ saved: { voice: { speed: 0.85, voice: null } } }));
 await expect.poll(() => bar().hidden).toBe(true);
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Saved.');
 expect(changedValues(agent)).toEqual({});
});

test('an edit made while Save waits survives the read-back and keeps the bar', async () => {
 let respond!: (response: Response) => void;
 const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(resolve => { respond = resolve; }));
 const screen = await agentPage('Runs the Meta ads.');
 const field = screen.getByRole('textbox', { name: 'What Lead does' });
 await field.fill('first');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => fetchSpy.mock.calls.length).toBe(1);
 await field.fill('second');
 respond(new Response(JSON.stringify({ saved: { about: 'first' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 // The read-back is what was saved, so Cancel goes back to it; the later edit stays in the draft and the bar stays open.
 await expect.element(field).toHaveValue('second');
 await expect.poll(() => bar().hidden).toBe(false);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(field).toHaveValue('first');
 await expect.poll(() => bar().hidden).toBe(true);
});

for (const way of ['the back link', 'a link out of the page', 'the Memory tab'] as const) test(`leaving by ${way} while the draft differs keeps the page, flashes the bar and puts the focus on Save`, async () => {
 const screen = await agentPage();
 await screen.getByRole('textbox', { name: 'What Lead does' }).fill('Something else.');
 const clicks = watchClicks();
 try {
  if (way === 'the back link') await screen.getByRole('link', { name: 'All agents', exact: true }).click();
  else if (way === 'a link out of the page') await screen.getByRole('link', { name: 'Chats' }).click();
  else await screen.getByRole('tab', { name: 'Memory' }).click();
 } finally { clicks.stop(); }
 expect(clicks.prevented.at(-1), 'the page kept the click').toBe(true);
 expect(push).not.toHaveBeenCalled();
 expect(location.hash, 'the page stayed').not.toBe('#out');
 await expect.element(screen.getByRole('button', { name: 'Save', exact: true })).toHaveFocus();
 await expect.poll(() => bar().className).toContain('is-flash');
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Save or discard your changes first');
 await expect.element(screen.getByRole('textbox', { name: 'What Lead does' })).toHaveValue('Something else.');
});

test('the Skills heading counts the switches that are on, a learned skill is marked, and one Save sends every changed field', async () => {
 const answer = { saved: { about: 'Plans and runs the Meta and Google ads.', 'skill:weekly-recap': 'off', 'skill:ads-brief': 'on' } };
 const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 const skills = skillsOf([
  { name: 'weekly-recap', description: 'Writes the Friday recap.', learned: true },
  { name: 'ads-brief', description: 'Drafts the week of ads.', enabled: false },
  { name: 'hub-skill', description: 'From the hub.' },
 ]);
 const screen = await agentPage('Runs the Meta ads.', skills);
 await expect.element(screen.getByRole('heading', { name: 'Skills 2/3' })).toBeVisible();
 expect(screen.getByText('Learned on its own').elements()).toHaveLength(1);
 expect(bar().hidden).toBe(true);
 // Two switches changed; the heading follows the draft before the save.
 await screen.getByRole('switch', { name: 'weekly-recap' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Skills 1/3' })).toBeVisible();
 await screen.getByRole('switch', { name: 'ads-brief' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Skills 2/3' })).toBeVisible();
 await expect.element(screen.getByRole('region', { name: 'Save settings' })).toBeVisible();
 await screen.getByRole('textbox', { name: 'What Lead does' }).fill('  Plans and runs the Meta and Google ads.  ');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 const sent = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
 expect(sent.changes).toEqual({
  about: '  Plans and runs the Meta and Google ads.  ',
  'skill:weekly-recap': 'off',
  'skill:ads-brief': 'on',
 });
 await expect.poll(() => bar().hidden).toBe(true);
 await expect.element(screen.getByRole('switch', { name: 'weekly-recap' })).toHaveAttribute('aria-checked', 'false');
});

test('a Contributor reads On and Off for each skill and is offered no switch', async () => {
 const screen = await agentPage('Runs the Meta ads.', skillsOf([
  { name: 'weekly-recap' },
  { name: 'ads-brief', enabled: false },
 ]), false);
 expect(screen.getByRole('switch').elements()).toHaveLength(0);
 await expect.element(screen.getByText('On')).toBeVisible();
 await expect.element(screen.getByText('Off')).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'Skills 1/2' })).toBeVisible();
});

// #4220: Save sends every changed field in one request, which the server writes one after another.
test('a Save that kept some of the fields shows those as saved, and Cancel goes back to them, never to what the Engine no longer holds', async () => {
 const screen = await agentPage('Runs the Meta ads.', skillsOf([{ name: 'recap' }]));
 const about = screen.getByRole('textbox', { name: 'What Lead does' });
 await about.fill('Runs every ad.');
 await screen.getByRole('switch', { name: 'recap' }).click();
 vi.spyOn(window, 'fetch').mockImplementation(async input => String(input) === '/api/agent-page' ? Response.json({ error: 'agentPageFailed', saved: { about: 'Runs every ad.' } }, { status: 502 }) : Response.json({}));
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => bar().textContent).toContain('Some of your changes were saved.');
 expect(changedValues(`ag-${count}`)).toEqual({ 'skill:recap': 'off' });
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.element(about).toHaveValue('Runs every ad.');
 await expect.element(screen.getByRole('switch', { name: 'recap' })).toHaveAttribute('aria-checked', 'true');
 expect(bar().hidden).toBe(true);
});

test('a Save over an About someone else changed keeps both texts on the page, and the next Save goes over it knowingly (#4292)', async () => {
 const screen = await agentPage('Runs the Meta ads.');
 const about = screen.getByRole('textbox', { name: 'What Lead does' });
 await about.fill('Runs every ad.');
 const sent: { was?: unknown }[] = [];
 vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
  if (String(input) !== '/api/agent-page') return Response.json({});
  sent.push(JSON.parse(String(init?.body)) as { was?: unknown });
  return sent.length === 1 ? Response.json({ error: 'agentPageChanged', now: { about: 'Runs Google too.' } }, { status: 409 }) : Response.json({ saved: { about: 'Runs every ad.' } });
 });
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => bar().textContent).toContain('Someone changed this while you were editing.');
 await expect.element(about).toHaveValue('Runs every ad.');
 expect(document.querySelector('#set-desc-now')?.textContent).toContain('Runs Google too.');
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => bar().hidden).toBe(true);
 expect(document.querySelector('#set-desc-now')).toBeNull();
 expect(sent.map(each => each.was)).toEqual([{ about: 'Runs the Meta ads.' }, { about: 'Runs Google too.' }]);
});

test('Cancel waits while Save is on its way, so the page never shows values the Engine has just replaced', async () => {
 const screen = await agentPage();
 const about = screen.getByRole('textbox', { name: 'What Lead does' });
 await about.fill('Runs every ad.');
 let answer = (_: Response) => { void _; };
 vi.spyOn(window, 'fetch').mockImplementation(input => String(input) === '/api/agent-page' ? new Promise(resolve => { answer = resolve; }) : Promise.resolve(Response.json({})));
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 const cancel = screen.getByRole('button', { name: 'Cancel' });
 await expect.element(cancel).toHaveAttribute('aria-disabled', 'true');
 (cancel.element() as HTMLButtonElement).click();
 await expect.element(about).toHaveValue('Runs every ad.');
 answer(Response.json({ saved: { about: 'Runs every ad.' } }));
 await expect.poll(() => bar().hidden).toBe(true);
 await expect.element(about).toHaveValue('Runs every ad.');
});

test('a Save whose answer was lost says it may be saved and reads the page again', async () => {
 const screen = await agentPage();
 await screen.getByRole('textbox', { name: 'What Lead does' }).fill('Runs every ad.');
 vi.spyOn(window, 'fetch').mockImplementation(async input => { if (String(input) === '/api/agent-page') throw new TypeError('Failed to fetch'); return Response.json({}); });
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.poll(() => bar().textContent).toContain('your changes may be saved already');
 await expect.poll(() => refresh.mock.calls.length).toBe(1);
 // The page read again holds what the Engine kept: nothing is left unsaved.
 seedDraft(`ag-${count}`, { about: 'Runs every ad.' });
 await expect.poll(() => bar().hidden).toBe(true);
});

// What the browser does as the tab closes or reloads: a page that holds the event back is asked about first.
const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
test('a tab closed or reloaded over unsaved changes is asked about first, and one with nothing unsaved is not (#4332)', async () => {
 const screen = await agentPage('Runs the Meta ads.');
 expect(leaving()).toBe(false);
 await screen.getByRole('textbox', { name: 'What Lead does' }).fill('Runs every ad.');
 await expect.poll(() => bar().hidden).toBe(false);
 expect(leaving()).toBe(true);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.poll(() => bar().hidden).toBe(true);
 expect(leaving()).toBe(false);
});
