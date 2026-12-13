import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page as browser, userEvent } from 'vitest/browser';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { ConversationTurns } from '@/app/conversation-thread';
import { dictating, ReadAloudBar, ReadAloudPlace, requestNamesOf, requestOf } from '@/app/read-aloud';
import { ToastHost } from '@/app/toast';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
import '@/app/conversation.css';

// #1482: a reply read aloud. The page names the Conversation, the reply and a part; the Engine's speech route (behind
// /api/conversation-speak) answers each part as a sound, which the page plays once. The browser's audio element is
// replaced here by one the test ends by hand, so nothing waits a fixed time.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// The sounds made: each one's source, and whether it is playing, ended or paused.
class Sound extends EventTarget {
 static made: Sound[] = [];
 static refuse = false;
 src: string; state: 'new' | 'playing' | 'paused' | 'ended' = 'new';
 constructor(src: string) { super(); this.src = src; Sound.made.push(this); }
 play() { if (Sound.refuse) return Promise.reject(new DOMException('no gesture', 'NotAllowedError')); this.state = 'playing'; return Promise.resolve(); }
 pause() { if (this.state === 'playing') this.state = 'paused'; }
 removeAttribute() {}
 end() { this.state = 'ended'; this.dispatchEvent(new Event('ended')); }
}
const playing = () => Sound.made.filter(sound => sound.state === 'playing');

type Messages = ConversationRecord['messages'];
const at = '2026-06-10T09:41:00Z';
const asked = { id: 1, author: 'person' as const, author_name: 'Nour', body: 'Draft the week-2 newsletter', created_at: at, turn: 't1' };
const reply = { id: 2, author: 'agent' as const, author_name: 'Mira', body: 'Here is the draft. It leads with the tasting.', created_at: at, turn: 't1' };
// What the speech route answers for each part asked, and every request it was sent.
let speech: (body: { reply: number, part: number }) => Response;
let asks: { company: string, conversation: string, reply: number, part: number, text?: string }[] = [];
const spoken = (parts: number) => (body: { part: number }) => Response.json({ state: 'spoken', dataUrl: `data:audio/mpeg;base64,part${body.part}`, mimeType: 'audio/mpeg', part: body.part, parts });
let session: Messages = [];
beforeEach(() => {
 Sound.made = []; Sound.refuse = false; asks = []; speech = spoken(1); session = [asked, reply];
 vi.stubGlobal('Audio', Sound);
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url === '/api/conversation-speak') { const body = JSON.parse(String(init?.body)); asks.push(body); return speech(body); }
  if (url.includes('&intent=read')) return Response.json({ state: 'found', messages: session, nextOffset: session.length, hasMore: false });
  if (url.includes('&intent=usage')) return Response.json({});
  return new Promise<Response>(() => {});
 });
});
afterEach(() => { vi.unstubAllGlobals(); });

let opens = 0;
const conversation = (id: string) => ({ id, agent_id: 'a-mira', agent_name: 'Mira', face: 'c-2' });
// Nour's own Conversation with Mira, its session holding `session`.
const page = (language: 'en' | 'ar' = 'en', person = 'p-nour') => {
 const frame: ConversationRecord = { conversation: conversation(`cv-${++opens}`), messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 return render(<LanguageProvider language={language}><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer person={person}><EngineLoaded initial={frame} team={false}/></ConversationView><ToastHost/></LanguageProvider>);
};

test('Read aloud speaks the reply from the Engine part by part, shows Reading aloud while it speaks, and ends by itself', async () => {
 speech = spoken(2);
 const screen = await page();
 const read = screen.getByRole('button', { name: 'Read aloud' });
 await read.click();
 // The page names the Conversation, the reply and the part, never the words.
 await expect.poll(() => asks.length).toBe(2);
 expect(asks[0]).toEqual({ company: 'co-1', conversation: expect.stringMatching(/^cv-/), reply: 2, part: 0 });
 expect(asks[1].part, 'the next part is asked for while the first plays').toBe(1);
 expect(asks.some(ask => 'text' in ask)).toBe(false);
 await expect.poll(() => playing().map(sound => sound.src)).toEqual(['data:audio/mpeg;base64,part0']);
 // While it speaks: the sender line, the button as Stop and the bar above the box.
 const turn = screen.container.querySelector('.turn--agent')!;
 expect(turn.querySelector('.read-tag')?.textContent).toBe('Reading aloud');
 await expect.element(screen.getByRole('button', { name: 'Stop reading aloud' })).toBeVisible();
 const bar = screen.container.querySelector('.vbar')!;
 expect(bar.textContent).toMatch(/^Reading aloudMira’s \d{1,2}:41(\s?[AP]M)? replyGo to itStop$/);
 playing()[0].end();
 await expect.poll(() => playing().map(sound => sound.src)).toEqual(['data:audio/mpeg;base64,part1']);
 playing()[0].end();
 await expect.poll(() => screen.container.querySelector('.vbar')).toBeNull();
 expect(turn.querySelector('.read-tag')).toBeNull();
 await expect.element(screen.getByRole('button', { name: 'Read aloud' })).toBeVisible();
 expect(asks).toHaveLength(2);
});

test('Stop ends the reading at once, says so, and gives the focus back to the reply\'s Read aloud', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'Read aloud' }).click();
 await expect.poll(() => playing()).toHaveLength(1);
 const sound = playing()[0];
 await screen.getByRole('button', { name: 'Stop reading aloud' }).click();
 expect(sound.state, 'stopped at once').toBe('paused');
 await expect.element(screen.getByText('Stopped reading aloud')).toBeVisible();
 expect(screen.container.querySelector('.vbar')).toBeNull();
 const read = screen.container.querySelector<HTMLButtonElement>('[data-read-aloud="2"]')!;
 expect(read.getAttribute('aria-label')).toBe('Read aloud');
 expect(document.activeElement).toBe(read);
 // From the bar above the box too.
 await screen.getByRole('button', { name: 'Read aloud' }).click();
 await expect.poll(() => playing()).toHaveLength(1);
 const again = playing()[0];
 const bar = screen.container.querySelector('.vbar')!;
 (bar.querySelector('.sbtn') as HTMLButtonElement).click();
 expect(again.state).toBe('paused');
 await expect.poll(() => document.activeElement).toBe(read);
});

test('with the switch on, the next reply is read when it lands and none already there; the switch is the person\'s own', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 const toggle = screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ });
 await expect.element(toggle).toHaveAttribute('aria-checked', 'false');
 await expect.element(toggle).toHaveTextContent('Read replies aloudEach new reply from Mira, as it lands');
 await toggle.click();
 await expect.element(screen.getByText('Replies are read aloud as they land')).toBeVisible();
 expect(asks, 'the reply already there is not read').toHaveLength(0);
 // Turn off in the box turns it off, and on again from the menu.
 await screen.getByRole('button', { name: 'Turn off' }).click();
 await expect.poll(() => document.querySelector('.composer__ctx--auto')).toBeNull();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 await expect.element(screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ })).toHaveAttribute('aria-checked', 'false');
 await screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ }).click();
 await expect.element(screen.getByText('Replies are read aloud as they land')).toBeVisible();
 // Another person in the same browser has their own switch, off.
 await screen.unmount();
 const other = await page('en', 'p-salma');
 await expect.element(other.getByRole('button', { name: 'Read aloud' })).toBeVisible();
 expect(document.querySelector('.composer__ctx--auto')).toBeNull();
 await other.unmount();
 // A turn: the Agent works, then its reply lands.
 const record = (messages: Messages): ConversationRecord => ({ conversation: conversation('cv-turns'), messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false });
 const where = { company: 'co-1', conversation: 'cv-turns', person: 'p-nour', slug: 'rs-learning', agent: { id: 'a-mira', name: 'Mira' } };
 const turns = (messages: Messages, working: boolean) => <LanguageProvider language="en"><ReadAloudPlace where={where}><div className="gw"><ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} live={{ view: null, reply: '', working }}/><ReadAloudBar/></div></ReadAloudPlace></LanguageProvider>;
 const thread = await render(turns([asked, reply], false));
 expect(asks).toHaveLength(0);
 const next = { id: 4, author: 'agent' as const, author_name: 'Mira', body: 'Done: the shops are in.', created_at: at, turn: 't2' };
 await thread.rerender(turns([asked, reply, { ...asked, id: 3, turn: 't2' }], true));
 await thread.rerender(turns([asked, reply, { ...asked, id: 3, turn: 't2' }, next], false));
 await expect.poll(() => asks.map(ask => ask.reply)).toEqual([4]);
 await expect.poll(() => playing()).toHaveLength(1);
 await thread.unmount();
});

test('with the switch on and a message waiting its turn, each reply is read when its own turn ends, not only the last', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 await screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ }).click();
 await screen.unmount();
 const record = (messages: Messages): ConversationRecord => ({ conversation: conversation('cv-queued'), messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false });
 const where = { company: 'co-1', conversation: 'cv-queued', person: 'p-nour', slug: 'rs-learning', agent: { id: 'a-mira', name: 'Mira' } };
 const turns = (messages: Messages, working: boolean) => <LanguageProvider language="en"><ReadAloudPlace where={where}><div className="gw"><ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} live={{ view: null, reply: '', working }}/><ReadAloudBar/></div></ReadAloudPlace></LanguageProvider>;
 const second = { ...asked, id: 3, body: 'Add the two new shops', turn: 't2' };
 const first = { id: 4, author: 'agent' as const, author_name: 'Mira', body: 'Done: the shops are in.', created_at: at, turn: 't2' };
 const third = { ...asked, id: 5, body: 'And the prices', turn: 't3' };
 const last = { id: 6, author: 'agent' as const, author_name: 'Mira', body: 'The prices are in too.', created_at: at, turn: 't3' };
 const thread = await render(turns([asked, reply, second], true));
 // The second turn's words land while the third message still waits: the Agent is still working.
 await thread.rerender(turns([asked, reply, second, first], true));
 expect(asks, 'a turn still going may say more').toHaveLength(0);
 // The third turn starts: the second's reply is final, and read now.
 await thread.rerender(turns([asked, reply, second, first, third], true));
 await expect.poll(() => asks.map(ask => ask.reply)).toEqual([4]);
 // The third turn's reply lands and the Agent stops working: it is read too.
 await thread.rerender(turns([asked, reply, second, first, third, last], false));
 await expect.poll(() => asks.map(ask => ask.reply)).toEqual([4, 6]);
 await thread.unmount();
});

test('with the switch on, sending a message never reads the reply before it again, and the next reply still is', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 await screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ }).click();
 await screen.unmount();
 const record = (messages: Messages): ConversationRecord => ({ conversation: conversation('cv-send'), messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false });
 const where = { company: 'co-1', conversation: 'cv-send', person: 'p-nour', slug: 'rs-learning', agent: { id: 'a-mira', name: 'Mira' } };
 const turns = (messages: Messages, working: boolean) => <LanguageProvider language="en"><ReadAloudPlace where={where}><div className="gw"><ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} live={{ view: null, reply: '', working }}/><ReadAloudBar/></div></ReadAloudPlace></LanguageProvider>;
 // The message as it is sent: not in the session yet, so it has no turn.
 const sending = { ...asked, id: 9, body: 'Add the two new shops', kind: 'sending' as const, turn: undefined };
 const started = { ...asked, id: 3, body: 'Add the two new shops', turn: 't2' };
 const next = { id: 4, author: 'agent' as const, author_name: 'Mira', body: 'Done: the shops are in.', created_at: at, turn: 't2' };
 const thread = await render(turns([asked, reply], false));
 await thread.rerender(turns([asked, reply, sending], true));
 await thread.rerender(turns([asked, reply, started], true));
 await thread.rerender(turns([asked, reply, started, next], true));
 await thread.rerender(turns([asked, reply, started, next], false));
 await expect.poll(() => asks.map(ask => ask.reply)).toEqual([4]);
 await thread.unmount();
});

test('while the person dictates, a new reply is not read, so the microphone never hears it', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 await screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ }).click();
 await screen.unmount();
 const record = (messages: Messages): ConversationRecord => ({ conversation: conversation('cv-dictating'), messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false });
 const where = { company: 'co-1', conversation: 'cv-dictating', person: 'p-nour', slug: 'rs-learning', agent: { id: 'a-mira', name: 'Mira' } };
 const turns = (messages: Messages, working: boolean) => <LanguageProvider language="en"><ReadAloudPlace where={where}><div className="gw"><ConversationTurns slug="rs-learning" company="co-1" record={record(messages)} writer asked={() => {}} live={{ view: null, reply: '', working }}/><ReadAloudBar/></div></ReadAloudPlace></LanguageProvider>;
 const second = { ...asked, id: 3, turn: 't2' };
 const next = { id: 4, author: 'agent' as const, author_name: 'Mira', body: 'Done: the shops are in.', created_at: at, turn: 't2' };
 const thread = await render(turns([asked, reply, second], true));
 let finished = 0;
 dictating(() => { finished++; dictating(null); });
 try {
  await thread.rerender(turns([asked, reply, second, next], false));
  await expect.element(thread.getByRole('button', { name: 'Read aloud' }).last()).toBeVisible();
  expect(asks, 'nothing is read while the microphone records').toHaveLength(0);
  // Pressing Read aloud while it records finishes the recording first (its words kept), then reads.
  await thread.getByRole('button', { name: 'Read aloud' }).last().click();
  await expect.poll(() => asks.map(ask => ask.reply)).toEqual([4]);
  expect(finished).toBe(1);
 } finally { dictating(null); }
 await thread.unmount();
});

test('on a phone only the newest reply shows its row; a tap on another reply opens its row, a second tap or Esc closes it', async () => {
 await browser.viewport(390, 800);
 try {
  const later = { id: 4, author: 'agent' as const, author_name: 'Mira', body: 'And the week-3 outline.', created_at: at, turn: 't2' };
  session = [asked, reply, { ...asked, id: 3, turn: 't2' }, later];
  const screen = await page();
  const rowOf = (id: number) => document.querySelector(`[data-read-aloud="${id}"]`)?.closest('.msg-acts');
  await expect.poll(() => rowOf(2)?.className).toContain('is-shut');
  expect(rowOf(4)?.className).not.toContain('is-shut');
  const older = screen.getByText('Here is the draft. It leads with the tasting.');
  await older.click();
  await expect.poll(() => rowOf(2)?.className).not.toContain('is-shut');
  await older.click();
  await expect.poll(() => rowOf(2)?.className).toContain('is-shut');
  await older.click();
  await expect.poll(() => rowOf(2)?.className).not.toContain('is-shut');
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => rowOf(2)?.className).toContain('is-shut');
  await screen.unmount();
 } finally { await browser.viewport(1280, 800); }
});

test('turning the switch off while a reply is read stops it and still says the switch is off', async () => {
 const screen = await page();
 await screen.getByRole('button', { name: 'More: attach, add a link' }).click();
 await screen.getByRole('menuitemcheckbox', { name: /Read replies aloud/ }).click();
 await screen.getByRole('button', { name: 'Read aloud' }).click();
 await expect.poll(() => playing()).toHaveLength(1);
 await screen.getByRole('button', { name: 'Turn off' }).click();
 await expect.poll(() => playing()).toHaveLength(0);
 await expect.element(screen.getByRole('status').filter({ hasText: 'Replies are no longer read aloud.' })).toBeInTheDocument();
 await screen.unmount();
});

test('with no voice engine, Read aloud says an Administrator sets it up and where; an Administrator gets the way there', async () => {
 speech = () => Response.json({ state: 'unavailable', admin: false });
 const screen = await page();
 await screen.getByRole('button', { name: 'Read aloud' }).click();
 const note = () => screen.container.querySelector('[data-read-aloud-note]')?.textContent;
 await expect.poll(note).toBe('Reading aloud isn’t set up yet. An Administrator sets up Mira’s voice in Settings, under Agents, Mira, Advanced, and its key in Providers.');
 expect(screen.container.querySelector('.vbar')).toBeNull();
 expect(Sound.made).toHaveLength(0);
 await screen.unmount();
 speech = () => Response.json({ state: 'unavailable', admin: true });
 const admin = await page();
 await admin.getByRole('button', { name: 'Read aloud' }).click();
 const link = admin.getByRole('link', { name: 'Set it up in Settings' });
 await expect.element(link).toHaveAttribute('href', '/c/rs-learning/settings?agent=a-mira&tab=advanced');
});

test('in Egyptian Arabic Read aloud and its switch speak the product\'s words', async () => {
 const screen = await page('ar');
 await screen.getByRole('button', { name: 'اقرأ بصوت عالي' }).click();
 await expect.poll(() => screen.container.querySelector('.vbar')?.textContent).toMatch(/^بيقرا بصوت عالي/);
 await expect.element(screen.getByRole('button', { name: 'وقّف القراية بصوت عالي' })).toBeVisible();
});

test('a browser that will not play the sound says so and leaves nothing reading', async () => {
 Sound.refuse = true;
 const screen = await page();
 await screen.getByRole('button', { name: 'Read aloud' }).click();
 await expect.element(screen.getByText('The browser didn’t let the reply play. Press Read aloud to hear it.')).toBeVisible();
 expect(screen.container.querySelector('.vbar')).toBeNull();
});

test('outside a person\'s own Conversation (a Card\'s sheet, a Team chat) no reply has Read aloud', async () => {
 const record: ConversationRecord = { conversation: conversation('cv-sheet'), messages: [asked, reply], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<LanguageProvider language="en"><ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></LanguageProvider>);
 await expect.element(screen.getByText('Here is the draft. It leads with the tasting.')).toBeVisible();
 expect(screen.container.querySelector('[data-read-aloud]')).toBeNull();
});

test('one row under a reply holds Copy, then Read aloud, and the arrow keys move along it (#1477)', async () => {
 const screen = await page();
 const row = screen.getByRole('toolbar', { name: /^Actions for Mira’s .+ reply$/ });
 await expect.element(row.getByRole('button', { name: 'Read aloud' })).toBeVisible();
 expect(screen.getByRole('toolbar', { name: /Mira’s .+ reply/ }).elements(), 'a reply has one row').toHaveLength(1);
 const buttons = [...(row.element() as HTMLElement).querySelectorAll('button')].map(button => button.getAttribute('aria-label'));
 expect(buttons).toEqual(['Copy', 'Read aloud']);
 (row.getByRole('button', { name: 'Copy' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowRight}');
 await expect.element(row.getByRole('button', { name: 'Read aloud' })).toHaveFocus();
});

// #1511: a Turn's send answers both its name and its row; the person's message read back from the session holds only
// the row. Both name the same request, so a live voice conversation says the reply to its own words.
test('requestOf names a Turn by its row on both sides, and a Run by its stamp',()=>{
 expect(requestOf({run:'t-1',row:42})).toBe(requestOf({row:42}));
 expect(requestOf({run:'r-1'})).toBe('run:r-1');
 expect(requestOf(null)).toBeNull();
});

// #1511: the question a Turn waits on names the Turn, its reply names the row: a live voice conversation knows its own
// request by both, so a question on its own Turn leaves it listening again.
test('requestNamesOf names a Turn by its row and its name, and a Run by its stamp',()=>{
 expect(requestNamesOf({run:'t-1',row:42})).toEqual([requestOf({row:42}),'run:t-1']);
 expect(requestNamesOf({run:'t-1',row:42})).toContain(requestOf({run:'t-1'}));
 expect(requestNamesOf({run:'r-1'})).toEqual(['run:r-1']);
 expect(requestNamesOf(null)).toEqual([]);
});
