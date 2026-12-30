import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AgentAboutsProvider, invalidateAgentAbouts, useAgentAbout } from '@/app/agent-abouts';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';

// #4074: every change of tab on an Agent's page took its About off the page until the Engine answered again, and what
// stands under it jumped.
const address = vi.hoisted(() => ({ path: '/c/rs/agents/a-1' }));
vi.mock('next/navigation', () => ({ usePathname: () => address.path, useSearchParams: () => new URLSearchParams() }));
const Line = () => <p>{useAgentAbout('a-1') ?? 'no about'}</p>;
const drawn = (company = 'co-1', person = 'p-1') => <AgentAboutsProvider company={company} person={person}><Line/></AgentAboutsProvider>;
// A minute after the last read, when the next page opened reads them again.
const later = () => { const now = Date.now() + 61_000; vi.spyOn(Date, 'now').mockReturnValue(now); };
let answers: ((body: unknown, status?: number) => void)[] = [];
const waitFor = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count));
const found = (about: string) => ({ data: { state: 'found', abouts: { 'a-1': about } } });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); answers = []; address.path = '/c/rs/agents/a-1'; });
const engine = () => vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { answers.push((body, status = 200) => resolve(new Response(JSON.stringify(body), { status }))); }));

test('another tab keeps the About on screen until its own read answers, and then shows that answer', async () => {
 engine();
 const screen = await render(drawn());
 await waitFor(1); answers[0](found('Writes the emails'));
 await expect.element(screen.getByText('Writes the emails')).toBeVisible();
 later(); address.path = '/c/rs/agents/a-1/log'; await screen.rerender(drawn());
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
 later(); address.path = '/c/rs/agents/a-1/tools'; await screen.rerender(drawn('co-2'));
 await waitFor(3); answers[2]({}, 500);
 await expect.element(screen.getByText('no about')).toBeVisible();
});

test('a page opened within a minute of the read asks the Engine nothing, and a save asks at once', async () => {
 engine();
 const screen = await render(drawn());
 await waitFor(1);
 // Pressed on before the first read answers: the page opened next waits for that read.
 address.path = '/c/rs/numbers'; await screen.rerender(drawn());
 answers[0](found('Writes the emails'));
 await expect.element(screen.getByText('Writes the emails')).toBeVisible();
 for (const path of ['/c/rs/inbox', '/c/rs/agents']) { address.path = path; await screen.rerender(drawn()); }
 expect(answers).toHaveLength(1);
 invalidateAgentAbouts();
 await waitFor(2); answers[1](found('Writes the newsletter'));
 await expect.element(screen.getByText('Writes the newsletter')).toBeVisible();
});

test('another person signed in on the tab never sees the Abouts read for the one before, and an answer still on its way for them draws nothing', async () => {
 engine();
 const screen = await render(drawn());
 await waitFor(1);
 await screen.rerender(drawn('co-1', 'p-2'));
 await waitFor(2); answers[0](found('Only the Owner sees this Agent')); answers[1]({ data: { state: 'found', abouts: {} } });
 await new Promise(done => setTimeout(done, 50));
 await expect.element(screen.getByText('no about')).toBeVisible();
 await screen.rerender(drawn('co-1', 'p-1'));
 await expect.element(screen.getByText('no about')).toBeVisible();
 // Its read is sent before the test ends: one still waiting for its moment (lib/together.mjs), on the real clock, would take
 // the next test's read along, and that test's fake clock would never send it.
 await waitFor(3);
});

// #5031: a read never answered (a phone changed network, a computer slept) was waited for by every page opened after it.
test('a read that is never answered is given up on, the next page asks again, and the first one\'s late answer changes nothing', async () => {
 engine(); fakeClock();
 const about = () => document.querySelector('p')?.textContent;
 const screen = await render(drawn());
 await vi.advanceTimersByTimeAsync(10);
 expect(answers).toHaveLength(1);
 // Until its limit it is one a slow Engine may still answer: the page opened next waits for it.
 await vi.advanceTimersByTimeAsync(55_000);
 address.path = '/c/rs/agents/a-1/log'; await screen.rerender(drawn());
 await vi.advanceTimersByTimeAsync(10);
 expect(answers).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(5000);
 address.path = '/c/rs/agents/a-1/tools'; await screen.rerender(drawn());
 await vi.advanceTimersByTimeAsync(10);
 expect(answers).toHaveLength(2);
 answers[1](found('Writes the emails'));
 await untilDrawn(() => about() === 'Writes the emails', 'the About');
 answers[0](found('Wrote the emails'));
 for (let task = 0; task < 5; task++) await nextTask();
 expect(about()).toBe('Writes the emails');
});
