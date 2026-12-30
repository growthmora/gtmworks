import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardCallout, CommentField } from '@/app/card-talk';
import { CardWindow } from '@/app/card-window';
import { LooksProvider } from '@/lib/agent-looks-client';
import en from '@/lib/messages/card-window.en.json';
import type { CompanyCard } from '@/lib/company-card.mjs';

// #3403: a Member whose Role is lowered to Viewer while the Card is open, who then posts a comment or an answer, is told
// their Role changed and the box goes, never "Try again"; one removed from the Company meanwhile is told they are no
// longer a member. The server's refusals: 403 `boardNotAllowed` for a Member below the route's Role, 404 `boardNotFound`
// for a person who is no Member (app/api/board/guard.ts notAllowed).
// #4468: the page follows a changed Role by itself (#4402) and draws the window again for a Viewer, often before anything
// is refused: the window says the Role changed in place of each box it had offered, and only there.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const person = '9a000000-0000-0000-0000-000000000001';
const say = () => {
 const words: Record<string, string> = en;
 return (key: string, ...values: unknown[]) => (words[key] ?? key).replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
};
const cardOf = (fields: Partial<CompanyCard> = {}): CompanyCard => ({
 id: 't_1', title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: { id: 'a1', name: 'Ads' },
 question: null, limit: null, line: null, madeBy: null, createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true,
 priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null, modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [],
 waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [], ...fields,
});
const drawn = async (children: React.ReactNode) => render(
 <><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">{children}</div></LooksProvider></>);
const refusing = (error: string, status: number) => vi.stubGlobal('fetch', async () =>
 new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } }));

test('a comment refused for a lowered Role says the Role changed and drops the box', async () => {
 refusing('boardNotAllowed', 403);
 const c = say();
 const screen = await drawn(<CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A second comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 expect(screen.container.textContent).not.toContain(c('cwCommentFailed'));
 expect(screen.container.querySelector('#ta-note'), 'no comment box is left to type in').toBeNull();
});

test('a comment refused for a person removed from the Company says so, not "Try again"', async () => {
 refusing('boardNotFound', 404);
 const c = say();
 const screen = await drawn(<CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A second comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwNotMember'));
 expect(screen.container.querySelector('#ta-note')).toBeNull();
});

test('an answer refused for a lowered Role says the Role changed and drops the answer box', async () => {
 refusing('boardNotAllowed', 403);
 const c = say();
 const done = vi.fn();
 const screen = await drawn(<CardCallout company={company} writer card={cardOf({ column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' })} person={person} c={c} sym={<span/>} at={String} onDone={done}/>);
 await screen.getByRole('textbox').fill('Price first.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 expect(screen.container.querySelector('#cw-ans')).toBeNull();
 expect(screen.container.textContent, 'the question stays to read').toContain('Which angle?');
});

test.each([['boardFailed', 500], ['boardNotAllowed', 401]] as const)('a comment refused %s %i still says "Try again" and keeps the box: a signed-out tab is no Role change', async (error, status) => {
 refusing(error, status);
 const c = say();
 const screen = await drawn(<CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwCommentFailed'));
 expect(screen.container.querySelector<HTMLTextAreaElement>('#ta-note')?.value).toBe('A comment.');
});

test('a Continue refused for a lowered Role says it failed, not that commenting is closed', async () => {
 refusing('boardNotAllowed', 403);
 const c = say();
 const screen = await drawn(<CardCallout company={company} writer card={cardOf({ column: 'blocked', symbol: { kind: 'failed' } })} person={person} c={c} sym={<span/>} at={String} onDone={() => {}}/>);
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwContinueFailed'));
});

test('an answer refused for a lowered Role leaves Continue to a Card that then stops on a failure', async () => {
 refusing('boardNotAllowed', 403);
 const c = say();
 const asking = cardOf({ column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' });
 const draw = (card: CompanyCard) => <CardCallout company={company} writer card={card} person={person} c={c} sym={<span/>} at={String} onDone={() => {}}/>;
 const screen = await drawn(draw(asking));
 await screen.getByRole('textbox').fill('Price first.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 await screen.rerender(<><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">{draw(cardOf({ column: 'blocked', symbol: { kind: 'failed' } }))}</div></LooksProvider></>);
 await expect.poll(() => screen.container.querySelector('.cw-call__acts button')?.textContent).toBe(c('cwContinue'));
});

// The window as the page draws it for the reader's Role, over the Cards the route answers.
const windowFor = (writer: boolean, id: string) => <><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
 <CardWindow company={company} id={id} me={person} seen={null} writer={writer} cardHref={to => `#${to}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
</div></LooksProvider></>;
const answering = (...cards: CompanyCard[]) => vi.stubGlobal('fetch', async (url: string) => {
 const card = cards.find(one => url.startsWith('/api/board/card?') && new URL(url, location.href).searchParams.get('card') === one.id);
 return Response.json(card ? { card } : {});
});
const said = (root: Element, inside: string) => [...root.querySelectorAll(`${inside} [role="alert"]`)].map(line => line.textContent);

test('a window drawn again for a lowered Role says so in place of the comment box, on the Card that had it alone', async () => {
 const c = say();
 answering(cardOf({ id: 't_open' }), cardOf({ id: 't_next', title: 'Next Card' }));
 const screen = await render(windowFor(true, 't_open'));
 await expect.poll(() => screen.container.querySelector('#ta-note')).not.toBeNull();
 await screen.rerender(windowFor(false, 't_open'));
 await expect.poll(() => said(screen.container, '.cw-comp')).toEqual([c('cwRoleChanged')]);
 expect(screen.container.querySelector('#ta-note')).toBeNull();
 expect(screen.container.querySelector('.ro-line'), 'the line stands in place of Read only').toBeNull();
 // A Card first opened as a Viewer never offered them a box: it reads Read only.
 await screen.rerender(windowFor(false, 't_next'));
 await expect.poll(() => screen.container.querySelector('#cw-title')?.textContent).toBe('Next Card');
 expect(screen.container.querySelector('.ro-line')?.textContent).toBe(c('cwReadOnly'));
 expect(said(screen.container, '.cw-comp')).toEqual([]);
});

test('a question\'s answer box gives way to the same line, and both boxes are back with the Role', async () => {
 const c = say();
 answering(cardOf({ id: 't_asks', column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' }));
 const screen = await render(windowFor(true, 't_asks'));
 await expect.poll(() => screen.container.querySelector('#cw-ans')).not.toBeNull();
 await screen.rerender(windowFor(false, 't_asks'));
 await expect.poll(() => said(screen.container, '.cw-call')).toEqual([c('cwRoleChanged')]);
 expect(screen.container.querySelector('#cw-ans')).toBeNull();
 expect(screen.container.querySelector('.cw-call')?.textContent, 'the question stays to read').toContain('Which angle?');
 await screen.rerender(windowFor(true, 't_asks'));
 await expect.poll(() => screen.container.querySelector('#cw-ans')).not.toBeNull();
 expect(screen.container.querySelector('#ta-note')).not.toBeNull();
 expect(said(screen.container, '.cw')).toEqual([]);
});

test('an answer refused before the page draws again leaves one line, and the box is back with the Role', async () => {
 const c = say();
 const asks = cardOf({ id: 't_refused', column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' });
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/card?') ? Response.json({ card: asks }) : Response.json({ error: 'boardNotAllowed' }, { status: 403 }));
 const screen = await render(windowFor(true, 't_refused'));
 await screen.getByRole('textbox', { name: 'Your answer' }).fill('Price first.');
 await screen.getByRole('button', { name: 'Send answer' }).click();
 await expect.poll(() => said(screen.container, '.cw-call')).toEqual([c('cwRoleChanged')]);
 await screen.rerender(windowFor(false, 't_refused'));
 await expect.poll(() => said(screen.container, '.cw-comp')).toEqual([c('cwRoleChanged')]);
 expect(said(screen.container, '.cw-call')).toEqual([c('cwRoleChanged')]);
 await screen.rerender(windowFor(true, 't_refused'));
 await expect.poll(() => screen.container.querySelector<HTMLTextAreaElement>('#cw-ans')?.value).toBe('Price first.');
 expect(said(screen.container, '.cw')).toEqual([]);
});

test('a Card stopped on a failure says nothing of commenting at the top when the Role is lowered', async () => {
 const c = say();
 answering(cardOf({ id: 't_failed', column: 'blocked', symbol: { kind: 'failed' } }));
 const screen = await render(windowFor(true, 't_failed'));
 await expect.poll(() => screen.container.querySelector('.cw-call__acts button')).not.toBeNull();
 await screen.rerender(windowFor(false, 't_failed'));
 await expect.poll(() => said(screen.container, '.cw-comp')).toEqual([c('cwRoleChanged')]);
 expect(said(screen.container, '.cw-call')).toEqual([]);
});

test('a question asked after the Role was lowered is read with no word of an answer box that never stood there', async () => {
 const c = say();
 answering(cardOf({ id: 't_later' }));
 const screen = await render(windowFor(true, 't_later'));
 await expect.poll(() => screen.container.querySelector('#ta-note')).not.toBeNull();
 await screen.rerender(windowFor(false, 't_later'));
 await expect.poll(() => said(screen.container, '.cw-comp')).toEqual([c('cwRoleChanged')]);
 answering(cardOf({ id: 't_later', column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' }));
 window.dispatchEvent(new Event('focus'));
 await expect.poll(() => screen.container.querySelector('.cw-call')?.textContent).toContain('Which angle?');
 expect(said(screen.container, '.cw-call')).toEqual([]);
});
