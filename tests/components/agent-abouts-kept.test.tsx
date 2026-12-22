import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AgentAboutsProvider, useAgentAbout } from '@/app/agent-abouts';

// #4074: every change of tab on an Agent's page took its About off the page until the Engine answered again, and what
// stands under it jumped.
const address = vi.hoisted(() => ({ path: '/c/rs/agents/a-1' }));
vi.mock('next/navigation', () => ({ usePathname: () => address.path, useSearchParams: () => new URLSearchParams() }));
const Line = () => <p>{useAgentAbout('a-1') ?? 'no about'}</p>;
const drawn = (company = 'co-1') => <AgentAboutsProvider company={company}><Line/></AgentAboutsProvider>;
let answers: ((body: unknown, status?: number) => void)[] = [];
const waitFor = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count));
const found = (about: string) => ({ data: { state: 'found', abouts: { 'a-1': about } } });
afterEach(() => { vi.unstubAllGlobals(); answers = []; address.path = '/c/rs/agents/a-1'; });
const engine = () => vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { answers.push((body, status = 200) => resolve(new Response(JSON.stringify(body), { status }))); }));

test('another tab keeps the About on screen until its own read answers, and then shows that answer', async () => {
 engine();
 const screen = await render(drawn());
 await waitFor(1); answers[0](found('Writes the emails'));
 await expect.element(screen.getByText('Writes the emails')).toBeVisible();
 address.path = '/c/rs/agents/a-1/log'; await screen.rerender(drawn());
 await waitFor(2);
 await expect.element(screen.getByText('Writes the emails')).toBeVisible();
 answers[1](found('Writes the landing pages'));
 await expect.element(screen.getByText('Writes the landing pages')).toBeVisible();
});

test('a read that fails leaves no About, and another Company never shows the last one\'s', async () => {
 engine();
 const screen = await render(drawn());
 await waitFor(1); answers[0](found('Writes the emails'));
 await expect.element(screen.getByText('Writes the emails')).toBeVisible();
 await screen.rerender(drawn('co-2'));
 await expect.element(screen.getByText('no about')).toBeVisible();
 await waitFor(2); answers[1](found('Another team\'s'));
 await expect.element(screen.getByText('Another team\'s')).toBeVisible();
 address.path = '/c/rs/agents/a-1/tools'; await screen.rerender(drawn('co-2'));
 await waitFor(3); answers[2]({}, 500);
 await expect.element(screen.getByText('no about')).toBeVisible();
});
