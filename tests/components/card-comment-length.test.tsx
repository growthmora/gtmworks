import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardCallout, CommentField } from '@/app/card-talk';
import { ReviewCallout } from '@/app/card-review';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import en from '@/lib/messages/card-window.en.json';
import ar from '@/lib/messages/card-window.ar.json';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { Language } from '@/lib/i18n.mjs';

// #1745: the Card's comment box, its answer box and the Send back reason stop at 20,000 characters, and a text past the
// limit that reaches the server still says so under the box, in English and Arabic, keeping the person's words.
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
const refused = (path: string, posted: unknown[]) => vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
 if (!url.startsWith(path)) return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
 posted.push(JSON.parse(String(init?.body)));
 return new Response(JSON.stringify({ error: 'cardTooLong' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
});

test.each(['en', 'ar'] as const)('in the %s interface the comment box stops at 20,000 characters and a too-long text says why, keeping it', async language => {
 const posted: unknown[] = [];
 refused('/api/board/card/comments', posted);
 const c = say(language);
 const screen = await drawn(language, <CommentField company={company} card={cardOf()} person={person} c={c} onDone={() => {}}/>);
 const box = screen.container.querySelector<HTMLTextAreaElement>('#ta-note')!;
 expect(box.getAttribute('maxlength')).toBe('20000');
 await screen.getByRole('textbox').fill('Too long comment.');
 (screen.container.querySelector('.composer__send') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwTooLong'));
 expect(box.value, 'the words stay in the box').toBe('Too long comment.');
 expect(posted).toEqual([{ company, card: 't_1', body: 'Too long comment.', answer: false }]);
});

test.each(['en', 'ar'] as const)('in the %s interface the answer box stops at 20,000 characters and a too-long answer says why, keeping it', async language => {
 const posted: unknown[] = [];
 refused('/api/board/card/comments', posted);
 const c = say(language);
 const done = vi.fn();
 const screen = await drawn(language, <CardCallout company={company} writer card={cardOf({ column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle?' })} person={person} ui={language === 'ar' ? 'rtl' : 'ltr'} c={c} sym={<span/>} at={String} onDone={done}/>);
 const box = screen.container.querySelector<HTMLTextAreaElement>('#cw-ans')!;
 expect(box.getAttribute('maxlength')).toBe('20000');
 await screen.getByRole('textbox').fill('Too long answer.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwTooLong'));
 expect(box.value, 'the words stay in the box').toBe('Too long answer.');
 expect(posted).toEqual([{ company, card: 't_1', body: 'Too long answer.', answer: true }]);
 expect(done, 'a too-long answer does not read the Card again and lose the box').not.toHaveBeenCalled();
});

test.each(['en', 'ar'] as const)('in the %s interface the Send back reason stops at 20,000 characters and a too-long reason says why, keeping it', async language => {
 const posted: unknown[] = [];
 refused('/api/board/card/review', posted);
 const c = say(language);
 const screen = await drawn(language, <ReviewCallout company={company} reviewer person={person} ui={language === 'ar' ? 'rtl' : 'ltr'} c={c} sym={() => <span/>} label="Needs review"
  card={cardOf({ column: 'waiting', symbol: { kind: 'review' }, review: { state: 'requested', by: { agent: { id: 'a1', name: 'Ads' } }, text: 'Done.', at: null } })} onDone={() => {}}/>);
 await screen.getByRole('button', { name: c('cwSendBack') }).click();
 await expect.poll(() => screen.container.querySelector('#cw-reason')).not.toBeNull();
 const box = screen.container.querySelector<HTMLTextAreaElement>('#cw-reason')!;
 expect(box.getAttribute('maxlength')).toBe('20000');
 await screen.getByRole('textbox').fill('Too long reason.');
 await screen.getByRole('button', { name: c('cwSendBack') }).click();
 await expect.poll(() => screen.container.querySelector('[role="alert"]')?.textContent).toBe(c('cwTooLong'));
 expect(box.value, 'the words stay in the box').toBe('Too long reason.');
 expect(posted).toEqual([{ company, card: 't_1', action: 'sendBack', reason: 'Too long reason.' }]);
});
