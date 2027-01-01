import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { keepReads, keptAt } from '@/device/kept';
import { cutOffSince } from '@/lib/install-reach';
import { deviceCookie } from '@/lib/device-screens.mjs';
import { forgetDeviceApp, forgetReads, onForgotten, readsOfPerson } from '@/lib/kept-reads';
import { linesType } from '@/lib/page-read.mjs';

// #5796: what the Device app keeps of its last reads, and when and to whom it gives them. Real storage and a real cookie, and an install
// of the test's own behind `fetch`. tests/device-app-offline.spec.ts proves it whole, with the service worker.
const ana = '20000000-0000-4000-8000-00000000000a', ben = '20000000-0000-4000-8000-00000000000b';
const library = '/api/screens/library?slug=saltmarsh', chat = '/api/screens/conversation?slug=saltmarsh&id=c1', messages = '/api/conversations?company=co&conversation=c1&intent=read&offset=0&limit=50';
let install: (address: string) => Response | Promise<Response>, asked: string[], fetched: typeof fetch;
const token = (sub: string) => `h.${btoa(JSON.stringify({ sub }))}.s`;
/** Signs a person in as the browser's session cookie has it, in two parts. */
function signIn(person: string | null) {
 const packed = person ? `base64-${btoa(JSON.stringify({ access_token: token(person), user: 'Ana Ribeiro' }))}` : '', half = Math.ceil(packed.length / 2);
 for (const part of [0, 1]) document.cookie = `sb-test-auth-token.${part}=${packed.slice(part * half, (part + 1) * half)}; path=/; max-age=${person ? 600 : 0}`;
}
const screen = (data: object, person = ana) => Response.json({ kind: 'screen', person, data });
const inLines = (...lines: object[]) => new Response(lines.map(line => `${JSON.stringify(line)}\n`).join(''), { headers: { 'Content-Type': linesType } });
const gone = () => { throw new TypeError('Failed to fetch'); };
const read = async (address: string, lines = false) => (await window.fetch(address, lines ? { headers: { accept: linesType } } : undefined)).text();
const kept = async (person = ana) => (await (await caches.open(readsOfPerson(person))).keys()).map(({ url }) => url.slice(location.origin.length));
/** The install is gone, and the page knows. */
const cut = async () => { install = gone; window.dispatchEvent(new Event('offline')); expect(cutOffSince()).not.toBeNull(); };
beforeEach(async () => {
 await forgetReads(); signIn(ana); document.cookie = `${deviceCookie}=on; path=/`; asked = []; fetched = window.fetch;
 window.fetch = async input => { const address = String(input); if (address === '/api/health') { await install(address); return new Response(null); } asked.push(address); return install(address); };
 keepReads();
});
afterEach(async () => { install = () => new Response(null); window.dispatchEvent(new Event('online')); await expect.poll(cutOffSince).toBeNull(); window.fetch = fetched; signIn(null); await forgetReads(); vi.restoreAllMocks(); });

test('a screen read before is given while the install does not answer, with the time it was read, and is the install\'s own again once it does', async () => {
 const at = Date.now(); install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]); expect(keptAt(library)).toBeNull();
 await cut(); asked = []; expect(JSON.parse(await read(library))).toEqual({ kind: 'screen', person: ana, data: { files: 3 } }); expect(asked, 'cut off, nothing is asked').toEqual([]);
 expect(keptAt(library)).toBeGreaterThanOrEqual(at); await expect(read('/api/screens/skills?slug=saltmarsh')).rejects.toThrow(TypeError);
 install = () => screen({ files: 4 }); window.dispatchEvent(new Event('online')); await expect.poll(cutOffSince).toBeNull();
 expect(JSON.parse(await read(library)).data).toEqual({ files: 4 }); expect(keptAt(library)).toBeNull();
});

test('an install that stops with no word of the browser\'s is found out by the read itself; one request lost is asked again and not answered from here', async () => {
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 let lost = 1; install = address => address !== '/api/health' && lost-- > 0 ? gone() : screen({ files: 5 }); expect(JSON.parse(await read(library)).data).toEqual({ files: 5 }); expect(keptAt(library)).toBeNull();
 await expect.poll(async () => JSON.parse(await (await caches.match(library))!.text()).data).toEqual({ files: 5 });
 install = address => address === '/api/health' ? gone() : new Response('<h1>502 Bad Gateway</h1>', { status: 502, headers: { 'Content-Type': 'text/html' } });
 expect(JSON.parse(await read(library)).data).toEqual({ files: 5 }); expect(keptAt(library)).not.toBeNull();
});

test('a read the install itself says failed is given as it is, and what was read before stays kept', async () => {
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 install = () => Response.json({ error: 'screenUnread' }, { status: 503 }); expect(await read(library)).toContain('screenUnread'); expect(await kept()).toEqual([library]);
});

test('a Conversation opens with the newest messages its transcript read, whole or in lines, and that read itself is never answered from here', async () => {
 install = address => address === messages ? Response.json({ state: 'found', messages: ['one', 'two'], nextOffset: 2, hasMore: false })
  : inLines({ kind: 'screen', person: ana, data: { title: 'Plan', details: null, messages: null }, coming: ['details', 'messages'] }, { part: 'messages', value: { state: 'found', messages: ['one'] } }, { part: 'details', value: { role: 'Lead' } });
 await read(chat, true); await read(messages); await expect.poll(async () => (await kept()).length).toBe(2);
 await cut(); const [head, ...pieces] = (await read(chat, true)).trimEnd().split('\n').map(line => JSON.parse(line));
 expect(head).toEqual({ kind: 'screen', person: ana, data: { title: 'Plan', details: null, messages: null }, coming: ['messages', 'details'] });
 expect(pieces).toEqual([{ part: 'messages', value: { state: 'found', messages: ['one', 'two'], nextOffset: 2, hasMore: false } }, { part: 'details', value: { role: 'Lead' } }]);
 expect(JSON.parse(await read(chat)).data).toEqual({ title: 'Plan', details: { role: 'Lead' }, messages: null });
 await expect(read(messages)).rejects.toThrow(TypeError);
});

test('a screen whose head comes first is whole again when it is read as one, one that stands alone still does, and one that sends on to a moved screen still sends; the Plan board\'s, a frame the install fills, is not kept', async () => {
 const numbers = '/api/screens/numbers?slug=saltmarsh', run = '/api/screens/plan-run?slug=saltmarsh&mention=m1', work = '/api/screens/section?slug=saltmarsh', plan = '/api/screens/plan?slug=saltmarsh';
 install = address => address === numbers ? inLines({ kind: 'screen', person: ana, data: { title: 'Numbers', rest: null }, coming: ['rest'] }, { part: 'rest', value: { sales: 4 } })
  : address === run ? Response.json({ kind: 'screen', person: ana, alone: true, data: { run: 1 } }) : address === work ? Response.json({ kind: 'go', to: '/c/saltmarsh/work/kanban?board=b1' }) : screen({ page: '/' });
 await read(numbers, true); await read(run); await read(work); await read(plan); await expect.poll(async () => (await kept()).sort()).toEqual([numbers, run, work].sort());
 await cut(); expect(JSON.parse(await read(numbers)).data).toEqual({ title: 'Numbers', sales: 4 });
 expect((await read(numbers, true)).trimEnd().split('\n').map(line => JSON.parse(line))).toEqual([{ kind: 'screen', person: ana, data: { title: 'Numbers', rest: null }, coming: ['rest'] }, { part: 'rest', value: { sales: 4 } }]);
 expect(JSON.parse(await read(run))).toEqual({ kind: 'screen', person: ana, alone: true, data: { run: 1 } }); expect(JSON.parse(await read(work))).toEqual({ kind: 'go', to: '/c/saltmarsh/work/kanban?board=b1' });
 await expect(read(plan)).rejects.toThrow(TypeError);
});

test('an answer cut short, or with a piece the server could not read, is not kept', async () => {
 const head = { kind: 'screen', person: ana, data: { title: 'Plan', details: null }, coming: ['details'] };
 install = () => inLines(head); await read(chat, true); install = () => inLines(head, { part: 'details' }); await read(chat, true);
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
});

test('what was read for one person is given to no other, and another\'s first read ends it', async () => {
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 signIn(ben); await cut(); await expect(read(library)).rejects.toThrow(TypeError);
 signIn(null); await expect(read(library)).rejects.toThrow(TypeError);
 signIn(ben); install = () => screen({ files: 1 }, ben); window.dispatchEvent(new Event('online')); await expect.poll(cutOffSince).toBeNull();
 await read(library); await expect.poll(() => kept(ben)).toEqual([library]); await expect.poll(async () => (await caches.keys()).includes(readsOfPerson(ana))).toBe(false);
});

test('messages asked for before another person signed in are kept for neither', async () => {
 let give = () => {}; install = () => new Promise(resolve => { give = () => resolve(Response.json({ state: 'found', messages: ['one'] })); });
 const asking = read(messages); signIn(ben); give(); await asking;
 install = () => screen({ files: 1 }, ben); await read(library); await expect.poll(() => kept(ben)).toEqual([library]); expect(await kept()).toEqual([]);
});

test('a read that sends the person to sign in forgets all of it, and so does one not theirs any more or of a Company they are out of; signing out forgets the messages of the tab too, and tells the other tabs', async () => {
 install = () => screen({ files: 3 }); await read(library); await read(chat); await expect.poll(async () => (await kept()).length).toBe(2);
 install = () => Response.json({ kind: 'missing' }); await read(chat); await expect.poll(() => kept()).toEqual([]);
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 install = () => Response.json({ kind: 'go', to: '/no-company?removed=Saltmarsh' }); await read(chat); await expect.poll(() => kept()).toEqual([]);
 install = () => screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 // A screen that is a page of the server's now sends the person there, and ends its own alone.
 install = () => Response.json({ kind: 'go', to: '/c/saltmarsh/channels' }); await read(chat); expect(await kept()).toEqual([library]);
 install = () => Response.json({ kind: 'go', to: '/sign-in?next=%2Fc' }); await read(chat); await expect.poll(async () => (await caches.keys()).includes(readsOfPerson(ana))).toBe(false);
 sessionStorage.setItem('gw-conversation:co:c1', '{}'); sessionStorage.setItem('gtmworks:other', '1'); const told = vi.fn(), end = onForgotten(told); await forgetReads(); expect([sessionStorage.getItem('gw-conversation:co:c1'), sessionStorage.getItem('gtmworks:other')]).toEqual([null, '1']); await expect.poll(() => told.mock.calls.length).toBe(1); end();
});

test('sixty reads are kept, the oldest let go first', async () => {
 install = () => screen({ files: 3 });
 for (let n = 0; n < 62; n++) { await read(`${library}&n=${n}`); await expect.poll(async () => (await kept()).at(-1)).toBe(`${library}&n=${n}`); }
 await expect.poll(async () => (await kept()).length).toBe(60); expect((await kept())[0]).toBe(`${library}&n=2`);
});

/** An answer whose body ends at `over`. */
function slow(data: object) { let over = () => {}; const body = new ReadableStream<Uint8Array>({ start(to) { over = () => { to.enqueue(new TextEncoder().encode(JSON.stringify(data))); to.close(); }; } }); return { answer: new Response(body, { headers: { 'Content-Type': 'application/json' } }), over: () => over() }; }
const settled = () => new Promise(done => setTimeout(done, 150));

test('a read still on its way when what was read is forgotten, for a page that is gone or by another tab signing out, is not kept after it', async () => {
 const skills = '/api/screens/skills?slug=saltmarsh', removed = '/api/screens/agents?slug=elsewhere';
 for (const forget of [async () => { install = () => Response.json({ kind: 'missing' }); await read(removed); }, () => forgetReads()]) {
  const late = slow({ kind: 'screen', person: ana, data: { files: 3 } }); install = () => late.answer; const body = window.fetch(library).then(answer => answer.text()); await settled();
  await forget(); await settled(); late.over(); await body; await settled(); expect(await kept()).toEqual([]);
 }
 install = () => screen({ files: 3 }); await read(skills); await expect.poll(() => kept()).toEqual([skills]);
});

test('of two reads of a Conversation\'s messages that cross, the one asked last is the one kept', async () => {
 install = () => screen({ title: 'Plan' }); await read(chat);
 const first = slow({ state: 'found', messages: ['one'] }); install = () => first.answer; const older = window.fetch(messages).then(answer => answer.text()); await settled();
 install = () => Response.json({ state: 'found', messages: ['one', 'two'] }); await read(messages); await expect.poll(async () => (await kept()).length).toBe(2);
 first.over(); await older; await settled(); await cut();
 expect(JSON.parse((await read(chat, true)).trimEnd().split('\n')[1]).value.messages).toEqual(['one', 'two']);
});

test('once the Device app is turned off, in this tab or another, a page still open keeps no read', async () => {
 install = address => address === messages ? Response.json({ state: 'found', messages: ['one'] }) : screen({ files: 3 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 document.cookie = `${deviceCookie}=; path=/; max-age=0`; await forgetDeviceApp();
 expect(JSON.parse(await read(library)).data).toEqual({ files: 3 }); await read(messages); await settled(); expect(await kept()).toEqual([]);
});

test('what was read is forgotten also where the browser\'s storage takes no new mark of it', async () => {
 await forgetReads(); const late = slow({ kind: 'screen', person: ana, data: { files: 3 } }); install = () => late.answer; const body = window.fetch(library).then(answer => answer.text()); await settled();
 vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
 await forgetReads(); late.over(); await body; await settled(); expect(await kept()).toEqual([]);
});

test('a late read of one person\'s, put away as another has signed in, takes nothing of the other\'s with it', async () => {
 install = () => screen({ files: 1 }); await read(library); await expect.poll(() => kept()).toEqual([library]);
 // Ana's is stored, and held there while Ben signs in and asks for his own.
 let on = () => {}; const held = new Promise<void>(done => { on = done; }), all = Cache.prototype.keys; let holding = false;
 const keys = vi.spyOn(Cache.prototype, 'keys').mockImplementation(async function (this: Cache) { holding = true; await held; return all.call(this); });
 await read('/api/screens/skills?slug=saltmarsh'); await expect.poll(() => holding).toBe(true); keys.mockRestore();
 signIn(ben); const his = slow({ kind: 'screen', person: ben, data: { files: 2 } }); install = () => his.answer; const body = window.fetch(library).then(answer => answer.text()); await settled();
 on(); await settled(); his.over(); await body; await expect.poll(() => kept(ben)).toEqual([library]); expect(await kept()).toEqual([]);
});
