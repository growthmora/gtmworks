import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CardWindow } from '@/app/card-window';
import { PeopleFacesProvider } from '@/app/person-face';
import { ToastHost } from '@/app/toast';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/card-window.css';

// #5323: a comment on a Task is there as it is sent, its box takes the next words at once, and a refused one gives its
// words back. The Engine is a route here that answers when the test lets it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/nile/work/kanban' }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const company = '10000000-0000-0000-0000-000000005323', me = 'p1';
let made = 0;
type Comment = CompanyCard['comments'][number];
const old: Comment = { id: 7, author: { person: 'Omnia Said' }, body: 'Keep the price in every ad.', at: 1_790_000_000 };
async function open(closed = () => {}, before = [old], symbol: CompanyCard['symbol'] = null) {
 const id = `t_0000${String(++made).padStart(4, '0')}`;
 const card: CompanyCard = {
  id, title: 'Meta Ads', column: 'todo', archived: false, symbol, agent: { id: 'a1', name: 'Ads' }, question: null, limit: null, line: null, madeBy: null,
  createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
  modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: before, review: null, activity: [], runs: [], files: [] };
 // The comments the Engine was sent, each answered by the test: written there, or refused.
 const sent: { body: string, answers: boolean, answer: (status?: number) => void }[] = [];
 vi.stubGlobal('fetch', async (url: string, asked?: RequestInit) => {
  if (url.startsWith('/api/board/card?')) return Response.json({ card: { ...card, id: new URL(url, location.href).searchParams.get('card'), comments: [...card.comments] } });
  if (!url.startsWith('/api/board/card/comments')) return Response.json({});
  const { body, answer: answers } = JSON.parse(String(asked?.body)) as { body: string, answer: boolean };
  return await new Promise<Response>(resolve => sent.push({ body, answers, answer: (status = 200) => {
   if (status === 200) card.comments = [...card.comments, { id: 8 + card.comments.length, author: { person: 'Laila Hassan' }, body: body.trim(), at: 1_790_000_100 }];
   resolve(Response.json(status === 200 ? { commented: id } : { error: 'boardFailed' }, { status }));
  } }));
 });
 const page = (shown: string) => <PeopleFacesProvider faces={[{ id: me, name: 'Laila Hassan', photo: null }]}><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={shown} me={me} seen={null} writer cardHref={to => `#${to}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={closed}/><ToastHost/>
 </div></LooksProvider></PeopleFacesProvider>;
 const screen = await render(page(id));
 await expect.element(screen.getByText(old.body)).toBeVisible();
 return { screen, sent, show: (other = id) => screen.rerender(page(other)), box: screen.getByRole('textbox', { name: 'Write a comment' }) };
}
const comments = () => [...document.querySelectorAll<HTMLElement>('.cw .lg-row--note')].map(row => [row.querySelector('.lg-name')?.textContent, row.querySelector('.lg-note')?.textContent, row.getAttribute('aria-busy') === 'true'] as const);
const kept = ['Omnia Said', old.body, false] as const;

test('a comment is drawn as it is sent, and the box keeps every word typed next, which go after it in order', async () => {
 const { screen, sent, box } = await open();
 await box.click(); await userEvent.keyboard('Start with the warm audience{Enter}then the cold one');
 await expect.element(box).toHaveValue('then the cold one'); await expect.element(box).toHaveFocus();
 expect(comments()).toEqual([kept, ['Laila Hassan', 'Start with the warm audience', true]]);
 await expect.element(screen.getByRole('tab', { name: 'Comments 2' })).toBeVisible();
 // The next one is drawn too, and waits for the first.
 await userEvent.keyboard('{Enter}');
 await expect.element(box).toHaveValue('');
 expect(comments().map(([, words]) => words)).toEqual([old.body, 'Start with the warm audience', 'then the cold one']);
 expect(sent.map(one => one.body)).toEqual(['Start with the warm audience']);
 sent[0].answer(); await expect.poll(() => sent.length).toBe(2); sent[1].answer();
 // Read again, each is there once, as the Engine keeps it.
 await expect.poll(comments).toEqual([kept, ['Laila Hassan', 'Start with the warm audience', false], ['Laila Hassan', 'then the cold one', false]]);
 await expect.poll(() => localStorage.getItem('gtmworks:unsent') ?? '').not.toContain('cold');
});

test('Escape right after Enter closes the window, and a refusal said by then leaves the words in the Task\'s box', async () => {
 const closed = vi.fn(); const { screen, sent, box } = await open(closed);
 await box.click(); await userEvent.keyboard('Hold it until Sunday{Enter}then ask the shop{Escape}');
 await expect.poll(() => closed.mock.calls.length).toBe(1);
 expect(sent).toHaveLength(1);
 await screen.rerender(<div className="gw"><ToastHost/></div>);
 sent[0].answer(502);
 await expect.element(screen.getByText('The comment wasn’t posted. Try again.')).toBeVisible();
 expect(localStorage.getItem('gtmworks:unsent')).toContain(JSON.stringify('Hold it until Sunday\n\nthen ask the shop'));
});

test('on a Task stopped on a question the first comment answers it, and the next is a comment', async () => {
 const { sent, box } = await open(undefined, undefined, { kind: 'question' });
 await box.click(); await userEvent.keyboard('Yes, both shops{Enter}and the kiosk{Enter}');
 await expect.poll(() => sent.length).toBe(1); sent[0].answer(); await expect.poll(() => sent.length).toBe(2); sent[1].answer();
 expect(sent.map(one => [one.body, one.answers])).toEqual([['Yes, both shops', true], ['and the kiosk', false]]);
});

test('a comment refused on one Task leaves the one on its way on another where it is', async () => {
 const { screen, sent, box, show } = await open();
 await box.click(); await userEvent.keyboard('Start on Sunday{Enter}'); await expect.poll(() => sent.length).toBe(1);
 await show('t_00009999'); await expect.poll(() => comments().length).toBe(1);
 await box.click(); await userEvent.keyboard('End on Friday{Enter}'); await expect.poll(() => sent.length).toBe(2);
 sent[1].answer(502); await expect.element(screen.getByRole('alert')).toBeVisible();
 await show(); await expect.poll(comments).toEqual([kept, ['Laila Hassan', 'Start on Sunday', true]]);
});

test('a refused comment is taken away, says why and gives its words back, before those typed since', async () => {
 const long = [...Array.from({ length: 30 }, (_, index) => ({ ...old, id: index + 1, body: `Note ${index + 1}` })), { ...old, id: 31 }];
 const { screen, sent, box } = await open(undefined, long);
 await box.click(); await userEvent.keyboard('Send it today{Enter}');
 // The comment is drawn above the box, which stays in sight under it, as the reason does under the box.
 await expect.poll(() => comments().at(-1)?.[1]).toBe('Send it today'); await expect.element(box).toBeInViewport({ ratio: 1 });
 await expect.poll(() => sent.length).toBe(1); sent[0].answer(502);
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The comment wasn’t posted. Try again.');
 await expect.element(box).toHaveValue('Send it today'); expect(comments()).toHaveLength(long.length);
 await userEvent.keyboard('{Enter}and tell the team');
 await expect.poll(() => sent.length).toBe(2); sent[1].answer(502);
 await expect.element(box).toHaveValue('Send it today\n\nand tell the team');
 await expect.element(screen.getByRole('alert')).toBeInViewport({ ratio: 1 });
 // Sent again, it goes through as one.
 await userEvent.keyboard('{Enter}'); await expect.poll(() => sent.length).toBe(3); sent[2].answer();
 await expect.poll(comments).toHaveLength(long.length + 1); await expect.element(box).toHaveValue('');
});
