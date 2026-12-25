import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/card-window.css';

// #1746: what a person types on a Card is kept in their own browser, as a Conversation's unsent message is (#1478,
// lib/unsent-draft): the comment, the answer to an Agent's question, a send-back reason, the title and the description
// come back when the window is drawn again, after a reload, Back or Forward; a box that opens on a press opens by itself
// when its draft waited; sending, saving or cancelling clears it; another person or another Card finds none of it; and
// nothing of it is on the server.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const ads = { id: 'a1', name: 'Ads' };
let made = 0;
const cardOf = (id: string, change: Partial<CompanyCard> = {}): CompanyCard => ({
 id, title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: ads, question: null, limit: null, line: null, madeBy: null,
 createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [], ...change,
});
// The browser's kept drafts, as lib/unsent-draft writes them.
const kept = () => JSON.parse(localStorage.getItem('gtmworks:unsent') ?? 'null') as { person: string, drafts: Record<string, { text: string, from?: string }> } | null;
const draftOf = (place: string) => kept()?.drafts[place];
// A window over the same Card, as a reload, Back or a new visit draws it; the route answers the Card and each write.
const windowOf = (card: CompanyCard, person: string) => <><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
 <CardWindow company={company} id={card.id} me={person} seen={null} writer cardHref={id => `#${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
</div></LooksProvider></>;
async function open(card: CompanyCard, person = 'p1') {
 vi.stubGlobal('fetch', async (url: string) => url.startsWith('/api/board/card?')
  ? Response.json({ card })
  : new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
 const screen = await render(windowOf(card, person));
 await expect.poll(() => screen.container.querySelector('#cw-title')?.textContent).toBe(card.title);
 return screen;
}

test('a comment typed on a Card is back after a reload, in localStorage, and sending clears it', async () => {
 const card = cardOf(`t_${++made}`);
 const screen = await open(card);
 const field = screen.getByRole('textbox', { name: 'Write a comment' });
 await field.fill('Hold the price in every ad.');
 // The words are in this browser, for this person, this Card and this box.
 expect(draftOf(`card:${card.id}:comment`)?.text).toBe('Hold the price in every ad.');
 expect(kept()?.person).toBe('p1');
 // A reload draws the window again from nothing but the browser: the comment is in the box.
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('Hold the price in every ad.');
 // Sent, the box keeps nothing.
 await again.getByRole('button', { name: 'Post the comment' }).click();
 await expect.element(again.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('');
 expect(draftOf(`card:${card.id}:comment`)).toBeUndefined();
});

test('an answer to an Agent\'s question is back after a reload, and sending it clears it', async () => {
 const card = cardOf(`t_${++made}`, { column: 'waiting', symbol: { kind: 'question' }, question: 'Which angle should the ads take?' });
 const screen = await open(card);
 const box = screen.getByRole('textbox', { name: 'Your answer' });
 await box.fill('The accountant who works from home.');
 expect(draftOf(`card:${card.id}:answer`)?.text).toBe('The accountant who works from home.');
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('textbox', { name: 'Your answer' })).toHaveValue('The accountant who works from home.');
 await again.getByRole('button', { name: 'Send answer' }).click();
 await expect.element(again.getByRole('textbox', { name: 'Your answer' })).toHaveValue('');
 expect(draftOf(`card:${card.id}:answer`)).toBeUndefined();
});

test('a send-back reason typed and left comes back with its box open, and cancelling clears it', async () => {
 const card = cardOf(`t_${++made}`, { column: 'waiting', symbol: { kind: 'review' }, review: { state: 'requested', by: { agent: ads }, text: 'Draft is ready.', at: null } });
 const screen = await open(card);
 await screen.getByRole('button', { name: 'Send back' }).click();
 // An opened box with nothing typed keeps nothing.
 expect(draftOf(`card:${card.id}:sendback`)).toBeUndefined();
 await screen.getByRole('textbox', { name: 'The reason' }).fill('The second hook is too long.');
 expect(draftOf(`card:${card.id}:sendback`)?.text).toBe('The second hook is too long.');
 // Back, and Forward: the box opens by itself with the reason in view.
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('textbox', { name: 'The reason' })).toHaveValue('The second hook is too long.');
 // Cancelled, the reason is let go.
 await again.getByRole('button', { name: 'Cancel' }).click();
 expect(draftOf(`card:${card.id}:sendback`)).toBeUndefined();
});

test('a title typed and left comes back with its field open, and saving over the title it opened on keeps the Card\'s title', async () => {
 const card = cardOf(`t_${++made}`, { title: 'Launch email' });
 const screen = await open(card);
 await screen.getByRole('button', { name: 'Launch email' }).click();
 // Opened and unchanged, the title keeps nothing that would open the field again.
 expect(draftOf(`card:${card.id}:title`)).toBeUndefined();
 await screen.getByRole('textbox', { name: 'Task title' }).fill('Launch email to the 2025 group');
 expect(draftOf(`card:${card.id}:title`)).toMatchObject({ text: 'Launch email to the 2025 group', from: 'Launch email' });
 await screen.unmount();
 const again = await open(card);
 // The field opens by itself, over the title the person started from, so a save is still checked against it.
 await expect.element(again.getByRole('textbox', { name: 'Task title' })).toHaveValue('Launch email to the 2025 group');
 await again.getByRole('button', { name: 'Save' }).click();
 await expect.element(again.getByRole('button', { name: 'Launch email' })).toBeVisible();
 await vi.waitFor(() => expect(draftOf(`card:${card.id}:title`)).toBeUndefined());
});

test('a description typed and left comes back with its field open, and a cancel clears it', async () => {
 const card = cardOf(`t_${++made}`, { description: 'Tell the old students.' });
 const screen = await open(card);
 await screen.getByRole('button', { name: 'Edit the description' }).click();
 // Opened and unchanged, the description keeps nothing.
 expect(draftOf(`card:${card.id}:description`)).toBeUndefined();
 await screen.getByRole('textbox', { name: 'Description' }).fill('Tell the old students.\n\nOnly the 2025 group.');
 expect(draftOf(`card:${card.id}:description`)?.text).toBe('Tell the old students.\n\nOnly the 2025 group.');
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('textbox', { name: 'Description' })).toHaveValue('Tell the old students.\n\nOnly the 2025 group.');
 await again.getByRole('button', { name: 'Cancel' }).click();
 expect(draftOf(`card:${card.id}:description`)).toBeUndefined();
});

// #5209: typed back to what it said, a field is nothing to keep. It was kept as an emptied one, which a Save then saved.
for (const { what, opener, field, said } of [
 { what: 'title', opener: 'Launch email', field: 'Task title', said: 'Launch email' },
 { what: 'description', opener: 'Edit the description', field: 'Description', said: 'Tell the old students.' },
]) test(`a ${what} typed in and typed back to what it said keeps nothing, and its field stays closed after a reload`, async () => {
 const card = cardOf(`t_${++made}`, { title: 'Launch email', description: 'Tell the old students.' });
 const screen = await open(card);
 await screen.getByRole('button', { name: opener }).click();
 const box = screen.getByRole('textbox', { name: field });
 await box.fill('Something else');
 expect(draftOf(`card:${card.id}:${what}`)).toMatchObject({ text: 'Something else', from: said });
 await box.fill(said);
 await expect.element(box).toHaveValue(said);
 expect(draftOf(`card:${card.id}:${what}`)).toBeUndefined();
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('button', { name: opener })).toBeVisible();
 await expect.element(again.getByRole('textbox', { name: field })).not.toBeInTheDocument();
});

test('drafts are per person and per Card: another Card and another person on the same browser show nothing', async () => {
 const first = cardOf(`t_${++made}`);
 const second = cardOf(`t_${++made}`);
 const screen = await open(first);
 await screen.getByRole('textbox', { name: 'Write a comment' }).fill('Only on the first Card.');
 await screen.unmount();
 // Another Card, the same person: its box is empty.
 const other = await open(second);
 await expect.element(other.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('');
 expect(draftOf(`card:${second.id}:comment`)).toBeUndefined();
 await other.unmount();
 // Another person on the same browser profile: nothing of the first person's, here nor on their Card.
 const someoneElse = await open(first, 'p2');
 await expect.element(someoneElse.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('');
 expect(draftOf(`card:${first.id}:comment`)).toBeUndefined();
});

test('a description cleared in the editor comes back open and empty, the change the person made', async () => {
 const card = cardOf(`t_${++made}`, { description: 'Tell the old students.' });
 const screen = await open(card);
 await screen.getByRole('button', { name: 'Edit the description' }).click();
 await screen.getByRole('textbox', { name: 'Description' }).fill('');
 expect(draftOf(`card:${card.id}:description`)).toMatchObject({ text: '', from: 'Tell the old students.' });
 await screen.unmount();
 const again = await open(card);
 await expect.element(again.getByRole('textbox', { name: 'Description' })).toHaveValue('');
 await again.getByRole('button', { name: 'Cancel' }).click();
 expect(draftOf(`card:${card.id}:description`)).toBeUndefined();
});

test('a send answered after the box was left and written again leaves the newer draft alone', async () => {
 const card = cardOf(`t_${++made}`);
 let answer: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/board/card?')) return Response.json({ card });
  if (url.startsWith('/api/board/card/comments')) return await new Promise<Response>(resolve => { answer = resolve; });
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
 });
 const screen = await render(windowOf(card, 'p1'));
 await expect.poll(() => screen.container.querySelector('#cw-title')?.textContent).toBe(card.title);
 await screen.getByRole('textbox', { name: 'Write a comment' }).fill('The first comment.');
 await screen.getByRole('button', { name: 'Post the comment' }).click();
 // The Card is left and opened again while the send is on its way; the person writes another comment.
 await screen.unmount();
 const again = await render(windowOf(card, 'p1'));
 await expect.element(again.getByRole('textbox', { name: 'Write a comment' })).toHaveValue('The first comment.');
 await again.getByRole('textbox', { name: 'Write a comment' }).fill('The second comment.');
 answer(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
 // The first send's answer clears only its own words: the newer comment is still the browser's.
 await expect.poll(() => draftOf(`card:${card.id}:comment`)?.text).toBe('The second comment.');
});
