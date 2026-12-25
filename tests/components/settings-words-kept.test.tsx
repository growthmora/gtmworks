import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { RoutinesSection } from '@/app/settings-routines';
import { AgentRoutines } from '@/app/agent-routines';
import { AgentMemory } from '@/app/agent-memory';
import MemberNote from '@/app/member-note';
import { saveMemberNote } from '@/app/member-note-actions';
import { YourProfile } from '@/app/settings-profile';
import { CompanyProfile } from '@/app/settings-company-profile';
import SkillWrite from '@/app/c/[slug]/[[...section]]/skill-write';
import { writeSkill } from '@/app/c/[slug]/[[...section]]/skill-actions';
import skills from '@/lib/messages/skills.en.json';
import type { Routine } from '@/lib/engine.mjs';
import { openRows } from './open-rows';

// #5222: what is typed in a Routine, an Agent's memory note, a Skill, your note, your bio and the company's description is
// kept in the person's own browser, as a Task's boxes are (#1746, app/kept-text.ts), and is there when the box is drawn again.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }), usePathname: () => '/c/rs-learning/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn() }));
vi.mock('@/app/c/[slug]/[[...section]]/skill-actions', () => ({ writeSkill: vi.fn() }));
beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); });

const routine = (prompt: string): Routine => ({ id: 'r1', name: 'Weekly recap', prompt, schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: 'UTC', on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after: [], onEngineDisk: false } });
const section = (prompt = 'Write the weekly recap.', person = 'p1') => <RoutinesSection company="co" person={person} state="found" canManage now={new Date().toISOString()}
 agents={[{ agent: 'a1', name: 'Lead', connection: 'c-a1', main: true, state: 'found', routines: [routine(prompt)] }]}/>;
/** Every request the page sends, answered with `body`. */
const serve = (body: unknown, status = 200) => { const sent: Record<string, unknown>[] = []; vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => { if (init?.body) sent.push(JSON.parse(String(init.body))); return Response.json(body, { status }); }); return sent; };
/** The page left and opened again: drawn from nothing but the browser. */
const again = async (screen: Awaited<ReturnType<typeof render>>, node: ReactNode) => { await screen.unmount(); return render(<>{node}</>); };
const words = 'Three posts for the winter roast, one a week';
const drafts = () => Object.keys((JSON.parse(localStorage.getItem('gtmworks:unsent') ?? '{"drafts":{}}') as { drafts: object }).drafts);

test('a new Routine in Settings has its words again after another page, for this person alone, until it is cancelled or added', async () => {
 serve({ routine: routine(words), logged: true });
 const open = async (screen: Awaited<ReturnType<typeof render>>) => { await screen.getByRole('button', { name: 'Add a routine' }).click(); return screen.getByLabelText('What to do'); };
 let screen = await render(section());
 await (await open(screen)).fill(words);
 screen = await again(screen, section('Write the weekly recap.', 'p2'));
 await expect.element(await open(screen)).toHaveValue('');
 screen = await again(screen, section());
 await (await open(screen)).fill(words);
 screen = await again(screen, section());
 await expect.element(await open(screen)).toHaveValue(words);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 expect(drafts()).toEqual([]);
 await (await open(screen)).fill(words);
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
 await expect.poll(drafts).toEqual([]);
});

test('a new Routine on the Agent’s page has its words again, until it is cancelled', async () => {
 serve({ routines: [] });
 const page = <AgentRoutines company="co" person="p1" agent="a1" name="Lead" canManage canWrite/>;
 const open = async (screen: Awaited<ReturnType<typeof render>>) => { await screen.getByRole('button', { name: 'Add', exact: true }).click(); return screen.getByRole('textbox', { name: 'New routine' }); };
 let screen = await render(page);
 await (await open(screen)).fill(words);
 screen = await again(screen, page);
 await expect.element(await open(screen)).toHaveValue(words);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 expect(drafts()).toEqual([]);
});

test('a Routine’s text left unsaved is in its field again, and is saved over the text it was started from', async () => {
 const open = async (screen: Awaited<ReturnType<typeof render>>) => { await openRows(); await screen.getByRole('button', { name: 'Edit “Weekly recap”' }).click(); return screen.getByRole('textbox', { name: 'What to do' }); };
 serve({ models: [], skills: [] });
 let screen = await render(section());
 await (await open(screen)).fill(words);
 // Somebody else saved another text meanwhile: the save names the one these words were started from, so it is refused as changed.
 screen = await again(screen, section('Write the recap in Arabic.'));
 await expect.element(await open(screen)).toHaveValue(words);
 const sent = serve({ error: 'routineTextChanged', routine: routine('Write the recap in Arabic.') }, 409);
 await screen.getByRole('button', { name: 'Save', exact: true }).click();
 await expect.element(screen.getByText('Write the recap in Arabic.')).toBeVisible();
 expect(sent[0]).toMatchObject({ prompt: words, was: 'Write the weekly recap.' });
 await screen.getByRole('button', { name: 'Cancel' }).click();
 expect(drafts()).toEqual([]);
});

test('an Agent’s memory note being changed has its words again, on that note alone', async () => {
 const notes = [{ id: 'memory:memory:0:4d2c1b0a9f8e', text: 'Prefers short subject lines.' }, { id: 'memory:profile:1:7a1b2c3d4e5f', text: 'Works in Cairo.' }];
 const page = <AgentMemory company="co" person="p1" agent={{ id: 'a1', name: 'Lead' }} notes={notes} main={false} canReset={false} canEdit canForget={false}/>;
 const open = async (screen: Awaited<ReturnType<typeof render>>, text: string) => { await screen.getByRole('button', { name: `Edit: ${text}` }).click(); return screen.getByRole('textbox', { name: 'Edit note' }); };
 let screen = await render(page);
 await (await open(screen, notes[0].text)).fill(words);
 screen = await again(screen, page);
 await expect.element(await open(screen, notes[1].text)).toHaveValue(notes[1].text);
 screen = await again(screen, page);
 await expect.element(await open(screen, notes[0].text)).toHaveValue(words);
 await screen.getByRole('button', { name: 'Cancel' }).click();
 expect(drafts()).toEqual([]);
});

test('a Skill’s text is in its box again until it is saved', async () => {
 vi.mocked(writeSkill).mockResolvedValue({ state: 'written', name: 'recap' });
 const page = <SkillWrite company="co" person="p1" slug="rs" agents={[{ id: 'a1', name: 'Lead' }]} file={false} words={skills as unknown as Record<string, string>}/>;
 let screen = await render(page);
 await screen.getByRole('textbox').fill('---\nname: recap\n---\nWrite it short.');
 screen = await again(screen, page);
 await expect.element(screen.getByRole('textbox')).toHaveValue('---\nname: recap\n---\nWrite it short.');
 await screen.getByRole('button', { name: 'Save skill' }).click();
 await expect.poll(drafts).toEqual([]);
});

// The three fields that always show a saved text say that what is in them is not saved, and never bring words back over a
// text that has changed since.
const profile = (bio: string) => <YourProfile profile={{ person: 'p1', name: 'Maya', username: 'maya', bio, photo: null }}/>;
const company = (description: string) => <CompanyProfile company="co" person="p1" companyName="Acme" owner details={{ shortName: 'acme', website: '', description, logo: null, ai: true }}/>;
for (const [name, field, page, save, answer] of [
 ['your note', 'Your note for the agents', (text: string) => <MemberNote company="co" person="p1" note={text}/>, 'Save note', {}],
 ['your bio', 'Bio', profile, 'Save profile', { username: 'maya', bio: words }],
 ['the company’s description', 'Description', company, 'Save details', { shortName: 'acme', website: '', description: words }],
] as const) test(`${name} has its words again and says they are not saved; a save lets them go`, async () => {
 vi.mocked(saveMemberNote).mockResolvedValue('memberNoteSaved'); serve(answer);
 let screen = await render(<>{page('As it was saved.')}</>);
 await screen.getByRole('textbox', { name: field }).fill(words);
 screen = await again(screen, page('As it was saved.'));
 await expect.element(screen.getByRole('textbox', { name: field })).toHaveValue(words);
 await expect.element(screen.getByText('You have unsaved changes')).toBeVisible();
 screen = await again(screen, page('Changed on another computer.'));
 await expect.element(screen.getByRole('textbox', { name: field })).toHaveValue('Changed on another computer.');
 await expect.element(screen.getByText('You have unsaved changes')).not.toBeInTheDocument();
 screen = await again(screen, page('As it was saved.'));
 await screen.getByRole('button', { name: save }).click();
 await expect.poll(drafts).toEqual([]);
 await expect.element(screen.getByRole('textbox', { name: field })).toHaveValue(words);
});
