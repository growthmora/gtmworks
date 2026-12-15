import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardCallout, CommentField } from '@/app/card-talk';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import en from '@/lib/messages/card-window.en.json';
import ar from '@/lib/messages/card-window.ar.json';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { Language } from '@/lib/i18n.mjs';

// #3403: a Member whose Role is lowered to Viewer while the Card is open, who then posts a comment or an answer, is told
// their Role changed and the box goes, never "Try again"; one removed from the Company meanwhile is told they are no
// longer a member. The server's refusals: 403 `boardNotAllowed` for a Member below the route's Role, 404 `boardNotFound`
// for a person who is no Member (app/api/board/guard.ts notAllowed).
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const person = '9a000000-0000-0000-0000-000000000001';
const say = (language: Language) => {
 const words: Record<string, string> = language === 'ar' ? ar : en;
 return (key: string, ...values: unknown[]) => (words[key] ?? key).replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ''));
};
const cardOf = (fields: Partial<CompanyCard> = {}): CompanyCard => ({
 id: 't_1', title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: { id: 'a1', name: 'Ads' },
 question: null, limit: null, line: null, madeBy: null, createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true,
 priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null, modelOverride: null, providerOverride: null,
 waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [], ...fields,
});
const drawn = async (language: Language, children: React.ReactNode) => render(
 <LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">{children}</div></LooksProvider></LanguageProvider>);
const refusing = (error: string, status: number) => vi.stubGlobal('fetch', async () =>
 new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } }));

test.each(['en', 'ar'] as const)('in the %s interface a comment refused for a lowered Role says the Role changed and drops the box', async language => {
 refusing('boardNotAllowed', 403);
 const c = say(language);
 const screen = await drawn(language, <CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A second comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 expect(screen.container.textContent).not.toContain(c('cwCommentFailed'));
 expect(screen.container.querySelector('#ta-note'), 'no comment box is left to type in').toBeNull();
});

test.each(['en', 'ar'] as const)('in the %s interface a comment refused for a person removed from the Company says so, not "Try again"', async language => {
 refusing('boardNotFound', 404);
 const c = say(language);
 const screen = await drawn(language, <CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A second comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwNotMember'));
 expect(screen.container.querySelector('#ta-note')).toBeNull();
});

test('an answer refused for a lowered Role says the Role changed and drops the answer box', async () => {
 refusing('boardNotAllowed', 403);
 const c = say('en');
 const done = vi.fn();
 const screen = await drawn('en', <CardCallout company={company} writer card={cardOf({ column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' })} person={person} ui="ltr" c={c} sym={<span/>} at={String} onDone={done}/>);
 await screen.getByRole('textbox').fill('Price first.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 expect(screen.container.querySelector('#cw-ans')).toBeNull();
 expect(screen.container.textContent, 'the question stays to read').toContain('Which angle?');
});

test.each([['boardFailed', 500], ['boardNotAllowed', 401]] as const)('a comment refused %s %i still says "Try again" and keeps the box: a signed-out tab is no Role change', async (error, status) => {
 refusing(error, status);
 const c = say('en');
 const screen = await drawn('en', <CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 await screen.getByRole('textbox').fill('A comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwCommentFailed'));
 expect(screen.container.querySelector<HTMLTextAreaElement>('#ta-note')?.value).toBe('A comment.');
});

test('a Continue refused for a lowered Role says it failed, not that commenting is closed', async () => {
 refusing('boardNotAllowed', 403);
 const c = say('en');
 const screen = await drawn('en', <CardCallout company={company} writer card={cardOf({ column: 'blocked', symbol: { kind: 'failed' } })} person={person} ui="ltr" c={c} sym={<span/>} at={String} onDone={() => {}}/>);
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwContinueFailed'));
});

test('an answer refused for a lowered Role leaves Continue to a Card that then stops on a failure', async () => {
 refusing('boardNotAllowed', 403);
 const c = say('en');
 const asking = cardOf({ column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' });
 const draw = (card: CompanyCard) => <CardCallout company={company} writer card={card} person={person} ui="ltr" c={c} sym={<span/>} at={String} onDone={() => {}}/>;
 const screen = await drawn('en', draw(asking));
 await screen.getByRole('textbox').fill('Price first.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwRoleChanged'));
 await screen.rerender(<LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">{draw(cardOf({ column: 'blocked', symbol: { kind: 'failed' } }))}</div></LooksProvider></LanguageProvider>);
 await expect.poll(() => screen.container.querySelector('.cw-call__acts button')?.textContent).toBe(c('cwContinue'));
});
