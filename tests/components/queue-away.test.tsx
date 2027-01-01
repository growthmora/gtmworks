import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { QueueAway } from '@/app/conversation/queue-away';
import { changeQueue, holdsQueue, queueActs, readQueue } from '@/app/conversation/queue-store';
import { cutOffSince } from '@/lib/install-reach';

// #5796: a message sent while the page was cut off goes once the install answers again, its chat open or not. Real storage and the
// browser's own locks, and an install of the test's own behind `fetch`.
const ana = 'ana', company = 'saltmarsh';
type Asked = { conversation: string, message: string, sendKey: string, company: string, idle?: true, again?: true };
let asked: Asked[], answers: (sent: Asked) => Response | Promise<Response>, there: boolean;
const queued = (conversation: string, text: string, cut?: string) => changeQueue(ana, conversation, queue => queueActs.add(queue, text, text, `key-${text}`, undefined, [], cut));
const waiting = (conversation: string) => readQueue(ana, conversation).entries.map(({ text, cut, doubt, unsure }) => [text, !!cut, !!doubt, !!unsure]);
const refused = (error: string, status = 409) => Response.json({ error }, { status });
beforeEach(() => {
 localStorage.clear(); asked = []; there = true; answers = () => Response.json({ run: 'r1' });
 vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
  if (!there) throw new TypeError('Failed to fetch');
  if (address !== '/api/conversations') return new Response(null);
  const sent = JSON.parse(String(init!.body)) as Asked; asked.push(sent); return answers(sent);
 });
});
afterEach(async () => { there = true; window.dispatchEvent(new Event('online')); await expect.poll(cutOffSince).toBeNull(); vi.unstubAllGlobals(); localStorage.clear(); });

test('what was sent cut off waits for the install, then goes once under its key, in order; what waits behind a Turn stays for its chat', async () => {
 window.dispatchEvent(new Event('offline')); there = false; queued('c1', 'First', company); queued('c1', 'Second', company); queued('c2', 'Behind a Turn');
 await render(<QueueAway person={ana}/>); expect(asked).toEqual([]);
 there = true; window.dispatchEvent(new Event('online')); await expect.poll(() => asked.length, { timeout: 8000 }).toBe(2);
 expect(asked).toEqual(['First', 'Second'].map(message => ({ company, conversation: 'c1', message, sendKey: `key-${message}`, idle: true }))); await expect.poll(() => waiting('c1')).toEqual([]);
 expect(waiting('c2')).toEqual([['Behind a Turn', false, false, false]]);
});

test('a chat that is open hands on its own, and one left before it did is handed on from here', async () => {
 const left = holdsQueue('c1'); queued('c1', 'First', company); await render(<QueueAway person={ana}/>);
 // One in a chat nobody has open, sent from here, is the sign the other was passed over.
 queued('c2', 'Other', company); await render(<QueueAway person={ana}/>); await expect.poll(() => asked.map(({ message }) => message)).toEqual(['Other']);
 left(); await expect.poll(() => asked.map(({ message }) => message), { timeout: 8000 }).toEqual(['Other', 'First']);
});

test('one whose answer was lost is asked again as such and never sent twice; one refused for a running Turn is tried again', async () => {
 let n = 0; answers = () => { n += 1; if (n === 1) return refused('queueBusy'); if (n === 2) throw new TypeError('cut'); return Response.json({ run: 'r1', again: true }); };
 queued('c1', 'First', company); await render(<QueueAway person={ana}/>); await expect.poll(() => waiting('c1'), { timeout: 20000 }).toEqual([]);
 expect(asked.map(({ sendKey, again }) => [sendKey, !!again])).toEqual([['key-First', false], ['key-First', false], ['key-First', true]]);
}, 30000);

test('one the server will not take, or cannot tell was taken, waits for its chat to be opened', async () => {
 answers = ({ conversation }) => refused(conversation === 'c1' ? 'conversationForbidden' : 'queueUnknown'); queued('c1', 'First', company); queued('c2', 'Other', company);
 await render(<QueueAway person={ana}/>); await expect.poll(() => [waiting('c1'), waiting('c2')]).toEqual([[['First', false, false, false]], [['Other', true, true, false]]]); expect(asked.length).toBe(2);
});

test('another person\'s messages are not handed on', async () => {
 queued('c1', 'First', company); await render(<QueueAway person="ben"/>); changeQueue('ben', 'c9', queue => queueActs.add(queue, 'Mine', 'Mine', 'key-Mine', undefined, [], company)); await render(<QueueAway person="ben"/>);
 await expect.poll(() => asked.map(({ message }) => message)).toEqual(['Mine']);
});

/** What another tab writes, as the browser tells this one. */
const fromAnotherTab = (write: () => void) => { write(); window.dispatchEvent(new StorageEvent('storage', { key: 'gtmworks:queued' })); };

test('a message another tab queued while it was cut off, and was closed with, is handed on by a page that never was', async () => {
 await render(<QueueAway person={ana}/>); fromAnotherTab(() => queued('c1', 'First', company)); await expect.poll(() => asked.map(({ message }) => message)).toEqual(['First']);
 // The part that hands on is here by now, and hears of the next as well.
 await expect.poll(() => waiting('c1')).toEqual([]); fromAnotherTab(() => queued('c2', 'Second', company)); await expect.poll(() => asked.map(({ message }) => message)).toEqual(['First', 'Second']);
});

test('an answer that comes once another person has signed in and written leaves their queue as it is', async () => {
 for (const answer of [() => Response.json({ run: 'r1' }), () => refused('queueBusy'), () => refused('conversationForbidden'), () => { throw new TypeError('cut'); }]) {
  localStorage.clear(); asked = []; let over = () => {}; answers = () => new Promise<Response>((done, fail) => { over = () => { try { done(answer()); } catch (error) { fail(error); } }; });
  queued('c1', 'First', company); const page = await render(<QueueAway person={ana}/>); await expect.poll(() => asked.length).toBe(1);
  changeQueue('ben', 'c9', queue => queueActs.add(queue, 'Mine', 'Mine', 'key-Mine')); over(); await new Promise(done => setTimeout(done, 100));
  expect(readQueue('ben', 'c9').entries.map(({ text }) => text)).toEqual(['Mine']); await page.unmount();
 }
});
