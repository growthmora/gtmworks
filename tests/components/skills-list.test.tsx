import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ReactNode } from 'react';
import { LooksProvider } from '@/lib/agent-looks-client';
import { ToastHost } from '@/app/toast';
import SkillsList from '@/app/c/[slug]/[[...section]]/skills-list';
import { listWordKeys, skillsModel, type AgentSkills } from '@/lib/skills-page.mjs';
import en from '@/lib/messages/skills.en.json';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// #2039: the Skills page's list. Each Skill by its plain name in one of four groups; with one Agent picked, its switch saves
// at once through the save an Agent's Skills tab makes (POST /api/agent-page, `skill:<name>`), with Saved, a toast and
// Undo; with All agents, who has it, opening to one switch per Agent; a search by plain word or raw name; a shared Skill
// and a Role that may not change Skills show the state, not a switch.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/agents-test/skills', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.unstubAllGlobals(); });

const agents: AgentSkills[] = [
 { id: 'a-lead', name: 'Lead', own: true, skills: [
  { name: 'brand-voice', title: 'Brand voice', description: 'How the brand sounds', provenance: 'external', shared: true, enabled: true, learned: false },
  { name: 'humanizer', title: 'Write like a person', description: 'Makes drafts sound human', provenance: 'hub', shared: false, enabled: true, learned: false },
  { name: 'excel-post-ideas', title: 'Excel post ideas', description: 'Ideas for Excel posts', provenance: 'agent', shared: false, enabled: true, learned: true },
  { name: 'claude-code', title: 'Hand coding to a helper', description: 'Delegates code', provenance: 'bundled', shared: false, enabled: false, learned: false }] },
 { id: 'a-ads', name: 'Ads', own: true, skills: [
  { name: 'brand-voice', title: 'Brand voice', description: 'How the brand sounds', provenance: 'external', shared: true, enabled: true, learned: false },
  { name: 'humanizer', title: 'Write like a person', description: 'Makes drafts sound human', provenance: 'hub', shared: false, enabled: false, learned: false }] },
];
const listWords = (text: Record<string, string>) => Object.fromEntries(listWordKeys.map(key => [key, (text as Record<string, string>)[key]]));
function saves(ok = true, answer = '{"saved":{}}') {
 const posts: unknown[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { posts.push(JSON.parse(String(init?.body))); return new Response(ok ? answer : '{"error":"agentPageFailed"}', { status: ok ? 200 : 502 }); }));
 return posts;
}
function Shown({ manage = true, children }: { manage?: boolean, children?: ReactNode }) {
 return <div className="gw"><><ToastHost/><LooksProvider looks={{ agents: {}, removed: {} }} change={null}>
  <SkillsList company="co-1" model={skillsModel(agents)} manage={manage} words={listWords(en)}/>{children}</LooksProvider></></div>;
}
const chips = () => page.getByRole('group', { name: 'Show the skills of' });
const group = (name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });

test('the page shows the Agent chips, the search and the four groups with counts, each Skill by its plain name', async () => {
 saves();
 await render(<Shown/>);
 await expect.element(chips().getByRole('button', { name: 'All agents' })).toHaveAttribute('aria-pressed', 'true');
 await expect.element(chips().getByRole('button', { name: 'Lead' })).toBeVisible();
 await expect.element(chips().getByRole('button', { name: 'Ads' })).toBeVisible();
 await expect.element(page.getByRole('searchbox', { name: 'Search for a skill' })).toBeVisible();
 for (const [name, count, open] of [['Company knowledge', '1', 'true'], ['Installed by the team', '1', 'true'], ['Learned by the agent itself', '1', 'false'], ['Built into gtmworks', '1', 'false']]) {
  const heading = page.getByRole('heading', { name: `${name} ${count}` });
  await expect.element(heading).toBeVisible();
  await expect.element(heading.getByRole('button')).toHaveAttribute('aria-expanded', open);
 }
 await expect.element(group('Installed by the team').getByText('Write like a person')).toBeVisible();
 expect(page.getByText('humanizer', { exact: true }).elements(), 'the raw name is never the row\'s title').toEqual([]);
 await page.getByRole('button', { name: 'Built into gtmworks 1' }).click();
 await expect.element(page.getByText('Hand coding to a helper')).toBeVisible();
});

// The Engine down: a count of zero would say that the Agents have no Skills.
test('Agents whose Skills could not be read are named, and with none read no group counts zero', async () => {
 const draw = (given: AgentSkills[]) => <div className="gw"><LooksProvider looks={{ agents: {}, removed: {} }} change={null}><SkillsList company="co-1" model={skillsModel(given)} manage words={listWords(en)}/></LooksProvider></div>;
 const unread = (agent: AgentSkills): AgentSkills => ({ ...agent, skills: null });
 const screen = await render(draw([agents[0], unread(agents[1])]));
 await expect.element(page.getByText('The skills of Ads cannot be read right now.')).toBeVisible();
 await expect.element(page.getByRole('heading', { name: 'Company knowledge 1' })).toBeVisible();
 await screen.rerender(draw(agents.map(unread)));
 await expect.element(page.getByText('These skills cannot be read right now.')).toBeVisible();
 await expect.element(page.getByRole('button', { name: 'Try again' })).toBeVisible();
 expect(page.getByRole('heading').elements()).toEqual([]);
});

// #5018: the Skill the Engine loads into every reviewing Agent.
test('the Skill reviews need has a switch only while it is off, and no Undo once it is on', async () => {
 const posts = saves();
 const review = (enabled: boolean) => ({ name: 'sdlc-review', title: 'Review the work', description: 'Reviews what was handed in', provenance: 'bundled', shared: false, enabled, learned: false, needed: true as const });
 const both: AgentSkills[] = [{ ...agents[0], skills: [review(true)] }, { ...agents[1], skills: [review(false)] }];
 await render(<div className="gw"><><ToastHost/><LooksProvider looks={{ agents: {}, removed: {} }} change={null}><SkillsList company="co-1" model={skillsModel(both)} manage words={listWords(en)}/></LooksProvider></></div>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 await page.getByRole('button', { name: /^Built into gtmworks/ }).click();
 await expect.element(page.getByText('Agents need it to review work, so it stays on.')).toBeVisible();
 expect(page.getByRole('switch').elements()).toEqual([]);
 await chips().getByRole('button', { name: 'Ads' }).click();
 await page.getByRole('switch').click();
 await expect.element(page.getByText('Agents need it to review work, so it stays on.')).toBeVisible();
 expect(posts).toEqual([{ company: 'co-1', agent: 'a-ads', changes: { 'skill:sdlc-review': 'on' } }]);
 expect(page.getByRole('button', { name: 'Undo' }).elements()).toEqual([]);
});

test('one Agent picked: its switch saves at once through the Engine, with Saved, a toast and Undo', async () => {
 const posts = saves();
 await render(<Shown/>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 await expect.element(page.getByRole('heading', { name: 'Installed by the team On 1 of 1' })).toBeVisible();
 const toggle = page.getByRole('switch', { name: 'Write like a person for Lead' });
 await expect.element(toggle).toHaveAttribute('aria-checked', 'true');
 await toggle.click();
 await expect.element(toggle).toHaveAttribute('aria-checked', 'false');
 expect(posts).toEqual([{ company: 'co-1', agent: 'a-lead', changes: { 'skill:humanizer': 'off' } }]);
 await expect.element(page.getByText('Saved', { exact: true })).toBeVisible();
 await expect.element(page.getByText('Write like a person turned off for Lead')).toBeVisible();
 await expect.element(page.getByRole('heading', { name: 'Installed by the team On 0 of 1' })).toBeVisible();
 await page.getByRole('button', { name: 'Undo' }).click();
 await expect.element(toggle).toHaveAttribute('aria-checked', 'true');
 expect(posts.at(-1)).toEqual({ company: 'co-1', agent: 'a-lead', changes: { 'skill:humanizer': 'on' } });
 await expect.element(page.getByText('Write like a person turned on for Lead')).toBeVisible();
});

test('a switch saved while open Conversations kept their skills says so, and keeps Saved and Undo', async () => {
 saves(true, '{"saved":{},"openKept":true}');
 await render(<Shown/>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 const toggle = page.getByRole('switch', { name: 'Write like a person for Lead' });
 await toggle.click();
 await expect.element(toggle).toHaveAttribute('aria-checked', 'false');
 await expect.element(page.getByText('Saved', { exact: true })).toBeVisible();
 await expect.element(page.getByText('Write like a person turned off for Lead. Open conversations keep the old skills.')).toBeVisible();
 await expect.element(page.getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('Undo pressed twice while it saves is one save, and the toast\'s Undo is used up', async () => {
 const posts: unknown[] = [];
 const held: (() => void)[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
  posts.push(JSON.parse(String(init?.body)));
  if (posts.length > 1) await new Promise<void>(done => held.push(done));
  return new Response('{"saved":{}}', { status: 200 });
 }));
 await render(<Shown/>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 const toggle = page.getByRole('switch', { name: 'Write like a person for Lead' });
 await toggle.click();
 const undo = page.getByRole('button', { name: 'Undo' });
 await undo.click();
 await expect.poll(() => posts.length).toBe(2);
 if (undo.elements().length) await undo.click({ force: true });
 held.splice(0).forEach(done => done());
 await expect.element(toggle).toHaveAttribute('aria-checked', 'true');
 expect(posts).toEqual([{ company: 'co-1', agent: 'a-lead', changes: { 'skill:humanizer': 'off' } }, { company: 'co-1', agent: 'a-lead', changes: { 'skill:humanizer': 'on' } }]);
});

test('a switch the Engine did not save goes back, and says so', async () => {
 saves(false);
 await render(<Shown/>);
 await chips().getByRole('button', { name: 'Ads' }).click();
 const toggle = page.getByRole('switch', { name: 'Write like a person for Ads' });
 await toggle.click();
 await expect.element(page.getByText('Write like a person could not be switched for Ads. Try again.')).toBeVisible();
 await expect.element(toggle).toHaveAttribute('aria-checked', 'false');
 expect(page.getByText('Saved', { exact: true }).elements()).toEqual([]);
});

test('all agents: each Skill shows who has it, and opens to its description and one switch per Agent', async () => {
 const posts = saves();
 await render(<Shown/>);
 const team = group('Installed by the team');
 await expect.element(team.getByText('On 1 of 2')).toBeVisible();
 expect(group('Company knowledge').getByText(/On \d+ of/).elements(), 'a Skill every Agent has says nothing').toEqual([]);
 const row = team.getByRole('button', { name: /Write like a person/ });
 await expect.element(row).toHaveAttribute('aria-expanded', 'false');
 await row.click();
 await expect.element(row).toHaveAttribute('aria-expanded', 'true');
 await expect.element(team.getByText('Makes drafts sound human')).toBeVisible();
 await expect.element(team.getByRole('switch', { name: 'Write like a person for Lead' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(team.getByRole('switch', { name: 'Write like a person for Ads' })).toHaveAttribute('aria-checked', 'false');
 await team.getByRole('switch', { name: 'Write like a person for Ads' }).click();
 expect(posts).toEqual([{ company: 'co-1', agent: 'a-ads', changes: { 'skill:humanizer': 'on' } }]);
 await expect.poll(() => team.getByText(/On \d+ of/).elements().length).toBe(0);
 // A Skill nobody has on says so.
 await page.getByRole('button', { name: 'Built into gtmworks 1' }).click();
 await expect.element(group('Built into gtmworks').getByText('Off for everyone')).toBeVisible();
});

test('a search finds a Skill by plain name, description and raw name, and the empty state clears it', async () => {
 saves();
 await render(<Shown/>);
 const search = page.getByRole('searchbox', { name: 'Search for a skill' });
 await search.fill('excel posts');
 await expect.element(page.getByText('Excel post ideas')).toBeVisible();
 await expect.element(page.getByRole('heading', { name: 'Learned by the agent itself 1' }).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
 expect(page.getByRole('heading', { name: /Company knowledge/ }).elements(), 'a group with no hit is hidden').toEqual([]);
 await search.fill('person');
 await expect.element(page.getByText('Write like a person')).toBeVisible();
 expect(page.getByText(/Also called/).elements()).toEqual([]);
 await search.fill('humanizer');
 await expect.element(page.getByText('Write like a person')).toBeVisible();
 await expect.element(page.getByText('Also called humanizer')).toBeVisible();
 await search.fill('podcast');
 await expect.element(page.getByText('No skill by that name.')).toBeVisible();
 await page.getByRole('button', { name: 'Clear search' }).click();
 await expect.element(search).toHaveValue('');
 await expect.element(search).toHaveFocus();
 await expect.element(page.getByRole('heading', { name: 'Company knowledge 1' })).toBeVisible();
});

test('a Skill of the shared folder shows its state and why, with no switch', async () => {
 saves();
 await render(<Shown/>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 const shared = group('Company knowledge');
 await expect.element(shared.getByText('Brand voice')).toBeVisible();
 await expect.element(shared.getByText('Shared by every agent, so there’s no switch.')).toBeVisible();
 expect(shared.getByRole('switch').elements()).toEqual([]);
});

test('a Role that may not change Skills reads the list with no switch', async () => {
 saves();
 await render(<Shown manage={false}/>);
 await chips().getByRole('button', { name: 'Lead' }).click();
 await expect.element(page.getByText('Write like a person')).toBeVisible();
 expect(page.getByRole('switch').elements()).toEqual([]);
 expect(page.getByText(/can’t be switched/).elements(), 'nor a reason it cannot act on').toEqual([]);
});

test('Karim\'s case: humanizer is switched off for Lead from this page in at most 3 presses at 390', async () => {
 const posts = saves();
 await page.viewport(390, 844);
 await render(<Shown/>);
 let presses = 0;
 const press = async (target: ReturnType<typeof page.getByRole>) => { presses++; await userEvent.click(target); };
 await press(chips().getByRole('button', { name: 'Lead' }));
 const toggle = page.getByRole('switch', { name: 'Write like a person for Lead' });
 await expect.element(toggle).toBeInViewport();
 await press(toggle);
 expect(posts).toEqual([{ company: 'co-1', agent: 'a-lead', changes: { 'skill:humanizer': 'off' } }]);
 expect(presses).toBeLessThanOrEqual(3);
});
