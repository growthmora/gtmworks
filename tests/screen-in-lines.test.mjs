import './screen-asked.mjs'; // what lets a test load the app's own modules
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';

// A screen's read as it goes to the Device app (#5791): the screen first and each of its parts as it lands, over the route's own answer
// (lib/screen-answer.ts) and the app's own reading of it (device/reads.ts).
const { screenAnswer } = await import('../lib/screen-answer.ts');
const { readsOf } = await import('../device/reads.ts');
const { linesType } = await import('../lib/page-read.mjs');

const place = /** @type {any} */ ({ ask: '/api/screens/chat?slug=saltmarsh', frame: '/api/screens/frame?slug=saltmarsh', around: null, pathname: '/c/saltmarsh/chat', href: '/c/saltmarsh/chat' });
const frame = { kind: 'screen', person: 'nour', data: {} };
const fetched = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetched; });
/** What the app draws from when the screen's route answers `read`. @param {() => Promise<any>} read @param {object} [how] */
const opened = (read, how) => {
 globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ address, /** @type {RequestInit} */ init) => screenAnswer(address === place.ask ? read : async () => /** @type {any} */ (frame), new Request(`http://install.test${address}`, init)));
 return readsOf(place, { ...how }).screen;
};
/** A read of a chat whose parts the test lands. */
const chat = () => { const details = Promise.withResolvers(), messages = Promise.withResolvers(); return { details, messages, read: async () => ({ kind: 'screen', person: 'nour', data: { title: 'Plan' }, parts: { details: details.promise, messages: messages.promise, none: null } }) }; };

test('a page being opened has its screen before any of its parts, and each part as it lands, in any order', async () => {
 const { details, messages, read } = chat();
 const screen = /** @type {any} */ (await opened(read));
 assert.equal(screen.data.title, 'Plan'); assert.equal(screen.data.none, null);
 messages.resolve(['Good morning.\nA second line, café']);
 assert.deepEqual(await screen.data.messages, ['Good morning.\nA second line, café']);
 assert.equal(await Promise.race([screen.data.details, new Promise(after => setTimeout(after, 20, 'on its way'))]), 'on its way');
 details.resolve({ status: 'idle' });
 assert.deepEqual(await screen.data.details, { status: 'idle' });
});

test('a part that failed fails alone, whichever way round they come', async context => {
 context.mock.method(console, 'error', () => {});
 const { details, messages, read } = chat();
 const screen = /** @type {any} */ (await opened(read));
 details.reject(new Error('unread'));
 await assert.rejects(screen.data.details);
 messages.resolve(['Good morning.']); assert.deepEqual(await screen.data.messages, ['Good morning.']);
});

test('an answer cut short fails the parts that did not come, and no other', async () => {
 globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ address) => address === place.ask
  ? new Response(`${JSON.stringify({ kind: 'screen', person: 'nour', data: {}, coming: ['details', 'messages'] })}\n${JSON.stringify({ part: 'messages', value: [] })}\n{"part":"det`, { headers: { 'Content-Type': linesType } })
  : Response.json(frame));
 const screen = /** @type {any} */ (await readsOf(place, {}).screen);
 assert.deepEqual(await screen.data.messages, []);
 await assert.rejects(screen.data.details);
});

test('a page read again has its parts in place, and a read that sends elsewhere, finds nothing or fails is answered as ever', async context => {
 context.mock.method(console, 'error', () => {});
 const { details, messages, read } = chat(); details.resolve({ status: 'idle' }); messages.resolve([]);
 assert.deepEqual((/** @type {any} */ (await opened(read, { whole: true }))).data, { title: 'Plan', details: { status: 'idle' }, messages: [], none: null });
 assert.equal(await opened(async () => ({ kind: 'missing' })), null);
 await assert.rejects(opened(async () => { throw new Error('unread'); }), /503/);
});
