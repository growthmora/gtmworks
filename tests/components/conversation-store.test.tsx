import { expect, test, vi } from 'vitest';
import { createConversationStore, type EngineRead, type Keep } from '@/app/conversation/conversation-store';
import type { Messages } from '@/app/conversation/store-rows';

// The Conversation store (ADR 0063) through its interface: answers fed out of order, and the view it gives back. The
// store never asks the Engine: each case numbers its reads as the page does (`read()`), then lands the answers in the order
// the Engine might.
const at = '2026-06-10T09:41:00Z';
const person = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Hello', created_at: at, turn: 'turn-1' };
const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Hi, Omar.', created_at: at, turn: 'turn-1' };
const card = { id: 3, author: 'agent' as const, author_name: 'Mona', body: '', created_at: '2026-06-10T09:40:00Z', turn: 'turn-1', kind: 'asked' as const };
const found = (messages: Messages, hasMore = false): EngineRead => ({ state: 'found', messages, nextOffset: messages.length, hasMore });
const keeping = () => { const keep = { remember: vi.fn(), forget: vi.fn() } satisfies Keep; return keep; };
const store = () => createConversationStore(null, keeping());
const words = (chat: ReturnType<typeof store>) => chat.view().page?.messages.map(message => message.body || message.kind).join(' | ') ?? 'none';

test('an answer from an older read never replaces the rows a newer read drew', () => {
 const chat = store();
 const older = chat.read(); const newer = chat.read();
 expect(chat.newest(newer, found([person, reply]))).toEqual({ outcome: 'read' });
 // The older read, answered last, holds the person's message only: the reply stays. The page and the answer differ, so a
 // read is asked again to settle which is the session's now (below); the same answer as the page asks for nothing.
 expect(chat.newest(older, found([person]))).toEqual({ outcome: 'again', reconcile: true });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
 expect(chat.newest(chat.read(), found([person, reply]))).toEqual({ outcome: 'read' });
 const olderStill = chat.read(); const newest = chat.read();
 chat.newest(newest, found([person, reply]));
 expect(chat.newest(olderStill, found([person, reply]))).toEqual({ outcome: 'read' });
});

test('an older read that holds what the page lacks is the newer snapshot: it asks for a read again, and the page is not changed by it', () => {
 const chat = store();
 const earlier = chat.read(); const later = chat.read();
 chat.newest(later, found([person]));
 expect(chat.newest(earlier, found([person, reply]))).toEqual({ outcome: 'again', reconcile: true });
 expect(words(chat)).toBe('Hello');
 // The read that asked again lands: the reply is drawn.
 chat.newest(chat.read(), found([person, reply]));
 expect(words(chat)).toBe('Hello | Hi, Omar.');
});

test('a failed older read says nothing of the session: it asks again and replaces nothing', () => {
 const chat = store();
 const earlier = chat.read(); const later = chat.read();
 chat.newest(later, found([person, reply]));
 expect(chat.newest(earlier, { state: 'unread' })).toEqual({ outcome: 'again' });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
 expect(chat.view().failed).toBe(false);
});

test('a newest page after an older page keeps the older rows, and a question a person scrolled back to stays (#2211)', () => {
 const chat = store();
 chat.newest(chat.read(), found([person, reply], true));
 expect(chat.olderBegin()).toBe(true);
 expect(chat.cursor()).toBe(2);
 expect(chat.olderLanded(chat.read(), { state: 'found', messages: [card], nextOffset: 3, hasMore: false })).toBe('drew');
 chat.olderEnd();
 expect(words(chat)).toBe('asked | Hello | Hi, Omar.');
 // A newest page that holds the same Run's reply but not the row that asked the question lands after.
 chat.newest(chat.read(), found([person, reply], true));
 expect(chat.view().page?.messages.map(message => message.kind ?? 'msg')).toEqual(['asked', 'msg', 'msg']);
 expect(chat.view().page?.nextOffset).toBe(3);
});

test('a newest catch-up read during a scroll back does not take the window (#2208)', () => {
 const chat = store();
 chat.newest(chat.read(), found([person, reply], true));
 expect(chat.olderBegin()).toBe(true);
 // The scroll's own read is out. The catch-up read shares nothing with the window drawn: it must not replace it.
 const newest = { ...person, id: 7, body: 'Newer', turn: 'turn-9' };
 expect(chat.newest(chat.read(), found([newest]))).toEqual({ outcome: 'again' });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
 expect(chat.view().older).toBe(true);
 // The scroll's read lands, then the catch-up read asked again draws the newest page.
 chat.olderLanded(chat.read(), { state: 'found', messages: [card], nextOffset: 3, hasMore: false });
 chat.olderEnd();
 chat.newest(chat.read(), found([newest]));
 expect(words(chat)).toBe('Newer');
});

test('a cut drops every read asked before it, whichever lands, and its own read is the whole history', () => {
 const keep = keeping();
 const chat = createConversationStore(null, keep);
 chat.newest(chat.read(), found([person, reply]));
 const before = chat.read();
 const cut = chat.cut();
 expect(keep.forget).toHaveBeenCalledOnce();
 expect(chat.owed()).toBe(true);
 // A read asked before the cut may still hold the rows /undo took: dropped.
 expect(chat.newest(before, found([person, reply]))).toEqual({ outcome: 'stale' });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
 expect(chat.newest(cut, found([person]))).toEqual({ outcome: 'read' });
 expect(words(chat)).toBe('Hello');
 expect(chat.owed()).toBe(false);
 expect(keep.remember).toHaveBeenCalledWith({ messages: [person], nextOffset: 1, hasMore: false });
});

test('an older page asked before a cut is dropped, and the cut\'s page is kept', () => {
 const chat = store();
 chat.newest(chat.read(), found([person, reply], true));
 chat.olderBegin();
 const asked = chat.read();
 const cut = chat.cut();
 expect(chat.olderLanded(asked, { state: 'found', messages: [card], nextOffset: 3, hasMore: false })).toBe('stale');
 chat.newest(cut, found([person]));
 expect(words(chat)).toBe('Hello');
});

test('a read that fails first is unread; after a good one the third in a row is told, the good rows stay, and one that lands begins the count again (#5826)', () => {
 const chat = store();
 expect(chat.newest(chat.read(), { state: 'unread' })).toEqual({ outcome: 'again' });
 expect(chat.view()).toMatchObject({ mode: 'unread', unreadAgain: true, page: null });
 chat.newest(chat.read(), found([person]));
 const misses = (...states: ('unread' | 'unreachable')[]) => states.map(state => { expect(chat.newest(chat.read(), { state })).toEqual({ outcome: 'again' }); return chat.view().failed; });
 expect(misses('unreachable', 'unread', 'unreachable', 'unread')).toEqual([false, false, true, true]);
 expect(chat.view().mode).toBe('engine');
 expect(words(chat)).toBe('Hello');
 chat.newest(chat.read(), found([person]));
 expect(chat.view().failed).toBe(false);
 expect(misses('unread', 'unread')).toEqual([false, false]);
 chat.newest(chat.read(), found([person]));
 expect(misses('unread', 'unread', 'unread')).toEqual([false, false, true]);
});

test('an answer that will not change by asking again, one from older Agents and a press that failed are each told at once (#5826)', () => {
 const told = (read: EngineRead, pressed = false) => { const chat = store(); chat.newest(chat.read(), found([person])); chat.newest(chat.read(), read, pressed); return chat.view(); };
 expect(told({ state: 'refused' })).toMatchObject({ failed: true, needsNewer: false });
 expect(told({ state: 'notSeen' })).toMatchObject({ failed: true, needsNewer: false });
 expect(told({ state: 'older' })).toMatchObject({ failed: true, needsNewer: true });
 expect(told({ state: 'unread' }, true)).toMatchObject({ failed: true, needsNewer: false });
 expect(told({ state: 'unreachable' }, false).failed).toBe(false);
});

test('reads out together that all fail are one miss, not three in a row (#5826)', () => {
 const chat = store(); chat.newest(chat.read(), found([person, reply]));
 const together = [chat.read(), chat.read(), chat.read()];
 for (const read of together) chat.newest(read, { state: 'unreachable' });
 expect(chat.view().failed).toBe(false);
 chat.newest(chat.read(), { state: 'unreachable' }); expect(chat.view().failed).toBe(false);
 chat.newest(chat.read(), { state: 'unreachable' }); expect(chat.view().failed).toBe(true);
});

test('a missed read leaves the line of older Agents as it stands, until the count says otherwise (#5826)', () => {
 const chat = store();
 chat.newest(chat.read(), found([person]));
 chat.newest(chat.read(), { state: 'older' });
 chat.newest(chat.read(), { state: 'unread' });
 expect(chat.view()).toMatchObject({ failed: true, needsNewer: true });
 chat.newest(chat.read(), { state: 'unread' });
 chat.newest(chat.read(), { state: 'unread' });
 expect(chat.view()).toMatchObject({ failed: true, needsNewer: false });
});

test('a read asked before one that landed, or before a cut, is not counted when it fails (#5826)', () => {
 const chat = store();
 const outdated = [chat.read(), chat.read(), chat.read()];
 chat.newest(chat.read(), found([person]));
 for (const read of outdated) expect(chat.newest(read, { state: 'unread' })).toEqual({ outcome: 'again' });
 const before = [chat.read(), chat.read(), chat.read()];
 const cut = chat.cut();
 for (const read of before) expect(chat.newest(read, { state: 'unread' })).toEqual({ outcome: 'stale' });
 chat.newest(cut, { state: 'unread' }); chat.newest(chat.read(), { state: 'unread' });
 expect(chat.view().failed).toBe(false);
 chat.newest(chat.read(), { state: 'unread' });
 expect(chat.view().failed).toBe(true);
});

test('a Conversation whose session is not made holds no message, and a refused read ends', () => {
 const chat = store();
 expect(chat.newest(chat.read(), { state: 'none' })).toEqual({ outcome: 'read' });
 expect(chat.view()).toMatchObject({ mode: 'engine', page: { messages: [] } });
 expect(chat.newest(chat.read(), { state: 'refused' })).toEqual({ outcome: 'stop' });
 expect(chat.newest(chat.read(), { state: 'agentMissing' })).toEqual({ outcome: 'stop' });
 expect(chat.view().mode).toBe('missing');
});

test('a title a read held is kept when the list answered before it holds the session, and an older title never replaces a newer (#1228)', () => {
 const chat = store();
 const first = chat.read(); const second = chat.read(); const third = chat.read();
 expect(chat.view().title).toBeNull();
 chat.titled(second, 'Launch plan');
 // The sidebar's list, read later, does not hold the session yet (a chat just started): the title stays.
 chat.titled(third, null);
 expect(chat.view().title).toBe('Launch plan');
 // A list read before the title answers last: it does not take the title back.
 chat.titled(first, 'Mona');
 expect(chat.view().title).toBe('Launch plan');
 chat.titled(chat.read(), 'Launch plan, v2');
 expect(chat.view().title).toBe('Launch plan, v2');
});

test('the view changes only when something it holds changed, and tells each listener once', () => {
 const chat = store();
 const heard = vi.fn(); const stop = chat.subscribe(heard);
 const view = chat.view();
 chat.titled(chat.read(), null);
 expect(chat.view()).toBe(view);
 expect(heard).not.toHaveBeenCalled();
 chat.newest(chat.read(), found([person]));
 expect(heard).toHaveBeenCalledTimes(1);
 expect(chat.view()).not.toBe(view);
 stop();
 chat.titled(chat.read(), 'Named');
 expect(heard).toHaveBeenCalledTimes(1);
});

test('the page the browser kept is drawn at once, and a later seed never replaces a page read', () => {
 const chat = store();
 chat.seed({ messages: [person], nextOffset: 1, hasMore: false });
 expect(chat.view()).toMatchObject({ mode: 'engine' });
 chat.newest(chat.read(), found([person, reply]));
 chat.seed({ messages: [person], nextOffset: 1, hasMore: false });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
});

// A send's Turn, filed by the send's key (#2755): the server puts the key on every line of the Turn, so the store joins the
// Turn's Steps, its end and its row to the send whatever order they and the send's answer arrive in.
test('a Turn\'s end that arrives before its send is answered draws the finished Turn when the answer comes (#1759, #1795)', () => {
 const { filing } = store();
 filing.sent('k-1');
 filing.frame('k-1', { kind: 'end', turn: 't-1', outcome: 'done' });
 expect(filing.turn('k-1')).toMatchObject({ phase: 'ended', turn: 't-1', outcome: 'done' });
 // The answer names the Turn after its end: the message is the finished Turn's, not one that thinks for ever.
 expect(filing.answered('k-1', { turn: 't-1', row: 4 })).toEqual({ phase: 'ended', turn: 't-1', row: 4, steps: 0, outcome: 'done' });
});

test('a stop that arrives before the row of the message is known draws the stopped Turn, and the row joins it later', () => {
 const { filing } = store();
 filing.sent('k-2');
 filing.frame('k-2', { kind: 'end', turn: 't-2', outcome: 'stopped' });
 expect(filing.answered('k-2', { turn: 't-2' })).toMatchObject({ phase: 'ended', outcome: 'stopped' });
 expect(filing.turn('k-2')?.row).toBeUndefined();
 filing.frame('k-2', { kind: 'row', turn: 't-2', row: 9 });
 expect(filing.turn('k-2')).toMatchObject({ phase: 'ended', outcome: 'stopped', row: 9 });
});

test('Steps that arrive before the send is answered are the Turn\'s, and its end after them finishes it', () => {
 const { filing } = store();
 filing.sent('k-3');
 filing.frame('k-3', { kind: 'steps', turn: 't-3', steps: 2 });
 filing.frame('k-3', { kind: 'steps', turn: 't-3', steps: 1 });
 expect(filing.turn('k-3')).toMatchObject({ phase: 'running', steps: 2 });
 expect(filing.answered('k-3', { turn: 't-3' })).toMatchObject({ phase: 'running', steps: 2, turn: 't-3' });
 filing.frame('k-3', { kind: 'end', turn: 't-3', outcome: 'done' });
 // A Step a replay tells after the end does not bring the Turn back to work.
 filing.frame('k-3', { kind: 'steps', turn: 't-3', steps: 3 });
 expect(filing.turn('k-3')).toMatchObject({ phase: 'ended', steps: 3, outcome: 'done' });
});

test('a frame that carries no key is filed under its Turn\'s name and joins the send once the answer names the Turn; a lost Turn says so', () => {
 const { filing } = store();
 filing.sent('k-4');
 filing.frame(undefined, { kind: 'end', turn: 't-4', outcome: 'failed', lost: true });
 expect(filing.turn('k-4')).toMatchObject({ phase: 'sent' });
 expect(filing.answered('k-4', { turn: 't-4' })).toMatchObject({ phase: 'ended', outcome: 'failed', lost: true });
 // Frames that name only the Turn find the send's entry from then on.
 filing.frame(undefined, { kind: 'row', turn: 't-4', row: 12 });
 expect(filing.turn('k-4')?.row).toBe(12);
});

test('a key is let go with the message it names, and a Turn another page sent is filed by the key its frames carry', () => {
 const { filing } = store();
 filing.frame('other-page', { kind: 'steps', turn: 't-5', steps: 1 });
 expect(filing.turn('other-page')).toMatchObject({ phase: 'running', turn: 't-5' });
 filing.release('other-page');
 expect(filing.turn('other-page')).toBeUndefined();
});

// #2857: a Turn's end reads the session to let its live turn go; the disorderly Engine answered that read late, after a later
// read (the sidebar's catch-up) had drawn the reply, and the live turn stayed beside it. The end waits for the first read asked
// after it that lands, its own or a later one; a read asked before it, or one that failed, never answers it.
test('a Turn\'s end is answered by the first read asked after it that lands with the session, whichever lands first (#2857)', () => {
 const chat = store();
 const before = chat.read();
 const end = chat.read();
 expect(chat.drawnSince(end)).toBe(false);
 // A read asked before the end lands now: it says nothing of what the Turn stored.
 chat.newest(before, found([person]));
 expect(chat.drawnSince(end)).toBe(false);
 // A later read fails, then another lands with the reply before the end's own read is answered.
 const failed = chat.read(); const later = chat.read();
 chat.newest(failed, { state: 'unreachable' });
 expect(chat.drawnSince(end)).toBe(false);
 expect(chat.newest(later, found([person, reply]))).toEqual({ outcome: 'read' });
 expect(chat.drawnSince(end)).toBe(true);
 expect(words(chat)).toBe('Hello | Hi, Omar.');
 // The end's own read, answered last with the same rows, changes nothing.
 expect(chat.newest(end, found([person, reply]))).toEqual({ outcome: 'read' });
 expect(words(chat)).toBe('Hello | Hi, Omar.');
});

// #2857 (review): a later read that lands with nothing new (an empty page, which keeps the rows drawn) changes no view, so no
// view's listener hears it; the end's wait is told of every draw all the same.
test('a read asked after a Turn\'s end that lands with nothing new tells the end\'s wait, though no view changed (#2857)', () => {
 const chat = store();
 expect(chat.newest(chat.read(), found([person, reply]))).toEqual({ outcome: 'read' });
 const end = chat.read(); const later = chat.read();
 let views = 0; let draws = 0;
 chat.subscribe(() => { views += 1; });
 chat.onDrawn(() => { if (chat.drawnSince(end)) draws += 1; });
 expect(chat.newest(later, found([]))).toEqual({ outcome: 'read' });
 expect(views).toBe(0);
 expect(draws).toBe(1);
});
