import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { citesOf, withCites, type Cite } from '@/lib/cites.mjs';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const drawn: { unmount: () => unknown }[] = [];
afterEach(async () => { for (const one of drawn.splice(0)) await one.unmount(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); document.getSelection()?.removeAllRanges(); });

// #5034: words selected in an Agent's reply are answered with a comment of their own. Drawn in a Team chat, whose transcript,
// message box and cards are the ones a private Conversation draws; both chats on a whole stack are tests/cites.spec.ts.
const at = (id: number) => new Date(1_790_000_000_000 + id * 60_000).toISOString();
const person = (id: number, body: string): ConversationMessage => ({ id, author: 'person', author_name: 'Karim', body, created_at: at(id) });
const agent = (id: number, body: string): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at(id) });
const plan = 'ابدأ بـ Google Ads ثم راجع النتائج.\n\n| Channel | Budget |\n|---|---|\n| Search | 400 |\n| Social | 250 |\n\n- first point\n- second point\n\n```js\nconst a = 1;\n  run(a);\n```';
const chat = [person(1, 'What is the plan?'), agent(2, plan), person(3, 'And after that?'), agent(4, 'Then we measure for a week.')];

type Sent = { message: string, sendKey: string };
async function open({ messages = chat, writer = true, older = [] as ConversationMessage[], refuse = () => false, id = 'ag-1' }: { id?: string, messages?: ConversationMessage[], writer?: boolean, older?: ConversationMessage[], refuse?: () => boolean } = {}) {
 const sent: Sent[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') { sent.push(JSON.parse(String(options.body))); return refuse() ? Response.json({ error: 'teamChatFailed' }, { status: 502 }) : Response.json({ run: 'r-1' }); }
  if (url.includes('offset=')) return Response.json({ messages: older, writing: false, failedMessage: null, more: false, runEnd: null, nextOffset: 100 });
  if (url.startsWith('/api/team-chat')) return Response.json({ messages, writing: false, failedMessage: null, more: older.length > 0, runEnd: null, nextOffset: messages.length });
  return Response.json({});
 }));
 const screen = await render(<div className="gw" style={{ height: 700, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id, name: 'Mona' }} personName="Laila" writer={writer} writing={false} more={older.length > 0} nextOffset={30}
   record={{ conversation: { id, agent_id: id, agent_name: 'Mona', face: id }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 drawn.push(screen);
 Object.assign(screen.container.querySelector<HTMLElement>('.transcript')!.style, { height: '360px', overflowY: 'auto', flex: 'none' });
 return { screen, sent };
}
// The first text at or after `from` that holds `words`, inside `root`.
function place(words: string, root: Element = document.querySelector('.turns')!): [Text, number] {
 const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
 while (walker.nextNode()) { const found = (walker.currentNode as Text).data.indexOf(words); if (found >= 0) return [walker.currentNode as Text, found]; }
 throw new Error(`"${words}" is not drawn`);
}
const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))));
async function select(from: string, to = from) {
 const [start, begins] = place(from), [end, ends] = place(to);
 document.getSelection()!.setBaseAndExtent(start, begins, end, ends + to.length);
 await frames();
}
const bar = () => document.querySelector('.cite-bar');
const citeButton = () => bar()!.querySelector<HTMLButtonElement>('button')!;
const cite = async (from: string, to = from) => { await select(from, to); await expect.poll(bar).not.toBeNull(); citeButton().click(); await expect.poll(() => document.activeElement?.className).toBe('cite-edit__in'); };
const tiles = () => [...document.querySelectorAll('.att')].map(tile => [...tile.querySelectorAll('.att__n, .att__m')].map(line => line.textContent));
const comment = () => document.querySelector<HTMLTextAreaElement>('.cite-edit__in');
const message = (screen: Awaited<ReturnType<typeof open>>['screen']) => screen.getByRole('textbox', { name: 'Message', exact: true });

test('the bar is shown for words of one reply alone, and Escape or an empty selection takes it away with the words left selected', async () => {
 const { screen } = await open();
 await select('first point', 'second point');
 await expect.poll(bar).not.toBeNull();
 // The keyboard is led from the words to the bar.
 await userEvent.keyboard('{Tab}');
 expect(document.activeElement).toBe(citeButton());
 await userEvent.keyboard('{Escape}');
 await expect.poll(bar).toBeNull();
 expect(document.getSelection()!.toString()).toContain('second point');
 await select('Then we');
 await expect.poll(bar).not.toBeNull();
 document.getSelection()!.removeAllRanges();
 await expect.poll(bar).toBeNull();
 // A mouse still selecting has no bar under it: it waits for the button to be let go.
 const reply = screen.container.querySelector('[data-reply="4"] .bubble')!;
 reply.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
 await select('measure');
 expect(bar()).toBeNull();
 reply.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
 await expect.poll(bar).not.toBeNull();
 // A finger's selection is read while it is held: its handles are moved with it down.
 document.getSelection()!.removeAllRanges();
 await expect.poll(bar).toBeNull();
 reply.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
 await select('for a week');
 await expect.poll(bar).not.toBeNull();
 reply.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
 // A person's own words, and words of two messages.
 await select('What is the plan?');
 await expect.poll(bar).toBeNull();
 await select('second point', 'And after');
 expect(bar()).toBeNull();
 await select('second point', 'Then we');
 expect(bar()).toBeNull();
 // Into the next message's name alone, none of its words.
 const [begins, from] = place('Then we'); const [name] = place('Karim');
 document.getSelection()!.setBaseAndExtent(name, 0, begins, from + 4); await frames();
 expect(bar()).toBeNull();
});

test('a triple press that ends past its reply is that reply\'s', async () => {
 await open();
 const [start] = place('Then we'); const turn = start.parentElement!.closest('li')!;
 document.getSelection()!.setBaseAndExtent(start, 0, turn, turn.childNodes.length);
 await expect.poll(bar).not.toBeNull();
 citeButton().click();
 await expect.poll(() => tiles()[0]?.[0]).toBe('Then we measure for a week.');
});

test('another Agent\'s message in the chat is no reply of this Agent\'s: it is not cited', async () => {
 await open({ messages: [...chat, { ...agent(5, 'Handed over from the other side.'), author_name: 'Noor', kind: 'fromAgent', to: 'Mona' }] });
 await select('Handed over'); await frames();
 expect(bar()).toBeNull();
 await select('Then we');
 await expect.poll(bar).not.toBeNull();
});

test('a Viewer is offered no Cite', async () => {
 await open({ writer: false });
 await select('first point'); await frames();
 expect(document.getSelection()!.toString()).toBe('first point');
 expect(bar()).toBeNull();
});

test('a selection over 8,000 characters shows Cite off and says why', async () => {
 await open({ messages: [person(1, 'Go'), agent(2, `begin ${'word '.repeat(1700)}finish`)] });
 await select('begin', 'finish');
 await expect.poll(bar).not.toBeNull();
 expect(citeButton().disabled).toBe(true);
 expect(bar()!.textContent).toContain('Too long to cite. Select up to 8,000 characters.');
});

test('mixed words, a table, a list and code are quoted as they were selected, with no word of the page\'s own', async () => {
 const { sent } = await open();
 await cite('ابدأ', 'النتائج');
 await userEvent.keyboard('{Enter}');
 await cite('Channel', 'run(a);');
 // Cmd+Enter, a Mac's own, sends as Ctrl+Enter does.
 await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
 await expect.poll(() => sent.length).toBe(1);
 const { words, cites } = citesOf(sent[0].message);
 expect(words).toBe('');
 expect(cites.map(each => each.quote)).toEqual(['ابدأ بـ Google Ads ثم راجع النتائج', 'Channel\tBudget\nSearch\t400\nSocial\t250\nfirst point\nsecond point\nconst a = 1;\n  run(a);']);
});

test('in the comment Enter saves, Shift+Enter breaks the line, Escape puts back what it was, and an Enter that ends a composed word saves nothing', async () => {
 const { screen, sent } = await open();
 await cite('first point');
 await userEvent.keyboard('Why{Shift>}{Enter}{/Shift}this?');
 for (const ends of [{ isComposing: true }, { keyCode: 229 }]) comment()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...ends }));
 await frames();
 expect(comment()?.value).toBe('Why\nthis?');
 await userEvent.keyboard('{Enter}');
 await expect.poll(comment).toBeNull();
 expect(document.activeElement).toBe(message(screen).element());
 expect(tiles()).toEqual([['first point', 'Why this?']]);
 // Its tile opens it again.
 await screen.getByRole('button', { name: /^Cited: first point/ }).click();
 await expect.poll(() => comment()?.value).toBe('Why\nthis?');
 await userEvent.keyboard(' More{Escape}');
 expect(tiles()).toEqual([['first point', 'Why this?']]);
 // Ctrl+Enter saves and sends, the words in the box with it.
 await userEvent.type(message(screen), 'Tell me');
 await cite('Then we');
 await userEvent.keyboard('And this{Control>}{Enter}{/Control}');
 await expect.poll(() => sent.length).toBe(1);
 expect(citesOf(sent[0].message)).toMatchObject({ words: 'Tell me', cites: [{ reply: 2, quote: 'first point', comment: 'Why\nthis?' }, { reply: 4, quote: 'Then we', comment: 'And this' }] });
 await expect.poll(tiles).toEqual([]);
});

test('a cite is removed from its tile, and quotes that take the message past its limit are said before it is sent', async () => {
 const { screen, sent } = await open({ messages: [person(1, 'Go'), agent(2, `one ${'a'.repeat(7000)} two ${'b'.repeat(7000)} three ${'c'.repeat(7000)} four`)] });
 for (const [from, to] of [['one', ' two'], ['two', ' three'], ['three', ' four']]) { await cite(from, to); await userEvent.keyboard('{Enter}'); }
 await expect.element(screen.getByText(/^Over 20,000 characters/)).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
 expect(sent).toEqual([]);
 await screen.getByRole('button', { name: /^Remove the cite: two/ }).click();
 await expect.poll(() => tiles().length).toBe(2);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => citesOf(sent[0]?.message).cites.length).toBe(2);
});

test('an unsent cite and its comment come back after a reload and after another chat, and a refused message keeps them and is sent again the same', async () => {
 let first = true;
 const refuse = () => { const now = first; first = false; return now; };
 await open();
 await cite('second point');
 // Not saved yet: what was written is kept all the same.
 await userEvent.keyboard('Is it?');
 await frames();
 for (const one of drawn.splice(0)) await one.unmount();
 // Another chat holds none of them.
 await open({ id: 'ag-2' }); await frames();
 expect(tiles()).toEqual([]);
 for (const one of drawn.splice(0)) await one.unmount();
 const { screen, sent } = await open({ refuse });
 await expect.poll(tiles).toEqual([['second point', 'Is it?']]);
 await expect.element(message(screen)).toHaveValue('');
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => sent.length).toBe(1);
 await expect.poll(tiles).toEqual([['second point', 'Is it?']]);
 await screen.getByRole('button', { name: 'Send', exact: true }).click();
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1]).toEqual(sent[0]);
});

const cited = (more: Partial<Cite>): string => withCites('What does this mean?', [{ reply: 2, at: 0, quote: 'second point', comment: 'This one', ...more }]);
const card = () => document.querySelector<HTMLButtonElement>('button.cite');
const lit = () => [...(CSS.highlights.get('gw-cited') ?? [])].map(range => (range as Range).toString()).join('');

test('a sent cite is a card with its quote and comment, never the form it travels in, and it goes to the words and lights them', async () => {
 const { screen } = await open({ messages: [...chat, person(5, cited({}))] });
 await expect.poll(card).not.toBeNull();
 expect(screen.container.querySelector('.cite__w')!.textContent).toBe('second point');
 expect(screen.container.querySelector('.cite__c')!.textContent).toBe('This one');
 expect(screen.container.textContent).toContain('What does this mean?');
 expect(document.body.textContent).not.toContain('earlier replies ---');
 card()!.click();
 await expect.poll(lit).toBe('second point');
 const [words] = place('second point'); const view = screen.container.querySelector('.transcript')!.getBoundingClientRect();
 await expect.poll(() => { const now = words.parentElement!.getBoundingClientRect(); return now.top >= view.top && now.bottom <= view.bottom; }).toBe(true);
 await expect.poll(lit, { timeout: 5000 }).toBe('');
});

test('a card reads the earlier messages until its reply is drawn, and says so when the reply is gone or changed', async () => {
 const newest = [person(20, cited({})), person(21, cited({ reply: 9 })), person(22, cited({ quote: 'never said' }))];
 const { screen } = await open({ messages: newest, older: chat });
 const cards = () => [...document.querySelectorAll<HTMLButtonElement>('button.cite')];
 await expect.poll(() => cards().length).toBe(3);
 cards()[0].click();
 await expect.poll(lit).toBe('second point');
 cards()[1].click();
 await expect.element(screen.getByText('That reply is no longer in this chat.')).toBeVisible();
 cards()[2].click();
 await expect.element(screen.getByText('That reply no longer says these words.')).toBeVisible();
 expect(cards()[2].textContent).toContain('never said');
});
