import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import PageOpen from '@/app/page-open';
import { FailureNotice } from '@/lib/failure-notice';
import { keepDraft, keepDraftFiles } from '@/lib/unsent-draft';
import { seedDraft, setDraftValue } from '@/app/settings-draft';
import { stagePart } from '@/app/conversation/staged-parts';
import { useKeptText } from '@/app/kept-text';
import { goesOver, keptWordsHold, useKeepsPage } from '@/lib/quiet-moment';
import { bringsReleases } from '@/lib/new-release';

// #5814: a page told that a newer build serves loads itself at its first quiet moment, once for that build. The server's half (when a
// page is told) is tests/page-open.test.mjs; what is there after the load is tests/page-loads-itself.spec.ts.
class Socket extends EventTarget {
 static all: Socket[] = [];
 constructor(public url: string) { super(); Socket.all.push(this); }
 close() { this.dispatchEvent(new Event('close')); }
 says(build: string) { this.dispatchEvent(new MessageEvent('message', { data: build })); }
}
const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1000);
const load = vi.fn<() => void>();
/** Whether the page is out of sight. */
let hidden = false;
beforeEach(() => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); vi.stubGlobal('WebSocket', Socket); vi.spyOn(Math, 'random').mockReturnValue(0.5);
 Socket.all = []; load.mockReset(); hidden = false; vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const draw = (part?: React.ReactNode) => render(<><PageOpen build="gA" load={load}/>{part}<button type="button">Elsewhere</button></>);
const told = () => Socket.all.at(-1)!.says('gB');
const touch = () => document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
/** As a person types: the value, then the browser's word of it. */
const type = (field: HTMLInputElement | HTMLTextAreaElement, words: string) => { field.focus(); field.value = words; field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true })); };
/** What is kept in the tab for the page that comes. */
const kept = () => JSON.parse(sessionStorage.getItem('gtmworks:over-load')!).over;
const field = (name: string) => document.querySelector<HTMLTextAreaElement>(`[aria-label="${name}"]`)!;

test('an idle page in sight loads itself within three minutes of being told, and one that is touched waits for its minute', async () => {
 await draw(); touch(); await seconds(50); told();
 // Told, it waits its part of a minute, half of one here, and by then nobody touched it for a minute.
 await seconds(28); expect(load).not.toHaveBeenCalled(); await seconds(5); expect(load).toHaveBeenCalledOnce();
});

test('a page in use is left alone until nobody touched it for a minute', async () => {
 await draw(); told(); for (let at = 0; at < 20; at++) { touch(); await seconds(20); } expect(load).not.toHaveBeenCalled();
 await seconds(38); expect(load).not.toHaveBeenCalled(); await seconds(5); expect(load).toHaveBeenCalledOnce();
});

test('a page out of sight loads without being shown, however lately it was touched', async () => {
 await draw(); touch(); hidden = true; told(); await seconds(29); expect(load).not.toHaveBeenCalled(); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('pages told in the same second load spread over a minute', async () => {
 hidden = true; const at: number[] = [];
 for (const part of [0, 0.4, 0.99]) {
  sessionStorage.clear(); vi.mocked(Math.random).mockReturnValue(part); const from = Date.now(); load.mockImplementation(() => { at.push(Math.round((Date.now() - from) / 1000)); });
  const page = await draw(); told(); await seconds(70); await page.unmount();
 }
 expect(at.map(one => Math.round(one / 10))).toEqual([0, 3, 6]);
});

test('a page loads itself once for a version: back on the old build it stays, until a newer one still', async () => {
 hidden = true; const first = await draw(); told(); await seconds(60); expect(load).toHaveBeenCalledOnce(); await first.unmount();
 await draw(); told(); await seconds(90); expect(load).toHaveBeenCalledOnce();
 // Its own build named is no newer one.
 Socket.all.at(-1)!.says('gA'); await seconds(90); expect(load).toHaveBeenCalledOnce();
 Socket.all.at(-1)!.says('gC'); await seconds(60); expect(load).toHaveBeenCalledTimes(2);
});

test('a page whose browser keeps nothing cannot tell a second load from the first, so it stays', async () => {
 hidden = true; vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
 await draw(); told(); await seconds(90); expect(load).not.toHaveBeenCalled();
});

test('a page off its network waits: a computer that slept is told as its socket opens again, and loads then', async () => {
 await draw(); told(); Socket.all[0].close(); await seconds(1); await seconds(90); expect(load).not.toHaveBeenCalled();
 expect(Socket.all.length).toBeGreaterThan(1); told(); await seconds(60); expect(load).toHaveBeenCalledOnce();
});

function Busy({ busy }: { busy: boolean }) { useKeepsPage(busy); return null; }
test('a part that is busy holds the page, and the page loads once it ends', async () => {
 hidden = true; const page = (busy: boolean) => <><PageOpen build="gA" load={load}/><Busy busy={busy}/></>;
 const screen = await render(page(true)); told(); await seconds(90); expect(load).not.toHaveBeenCalled();
 await screen.rerender(page(false)); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a write on its way holds the page, answered or cut off; a read does not', async () => {
 hidden = true; const answers: ((way: 'answered' | 'cut') => void)[] = [];
 vi.stubGlobal('fetch', () => new Promise((resolve, reject) => { answers.push(way => way === 'answered' ? resolve(new Response('{}')) : reject(new TypeError('cut'))); }));
 await draw(<FailureNotice/>); void window.fetch('/api/read'); told();
 const sent = [window.fetch('/api/message', { method: 'POST' }), window.fetch(new Request('/api/file', { method: 'PUT' }))].map(one => one.catch(() => null));
 await seconds(90); answers[1]('answered'); await sent[0]; await seconds(90); expect(load).not.toHaveBeenCalled();
 answers[2]('cut'); await sent[1]; await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('an export holds the page until its file is in, not only until its answer begins', async () => {
 hidden = true; let end = () => {}; vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ start(body) { end = () => { body.enqueue(new Uint8Array(3)); body.close(); }; } })));
 await draw(<FailureNotice/>); const file = window.fetch('/api/export', { method: 'POST' }).then(answer => answer.blob()); told();
 await seconds(70); expect(load).not.toHaveBeenCalled(); end(); expect((await file).size).toBe(3); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('what the browser would ask about holds the page: a Settings field, and the Plan board\'s own write not saved yet', async () => {
 hidden = true; await draw(); told();
 // As each part asks: the Settings form with its event's default prevented, an older page with words in its answer.
 for (const ask of [(event: Event) => event.preventDefault(), (event: BeforeUnloadEvent) => { event.returnValue = 'Leave?'; }]) {
  window.addEventListener('beforeunload', ask as EventListener); await seconds(70); expect(load).not.toHaveBeenCalled(); window.removeEventListener('beforeunload', ask as EventListener);
 }
 await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('words typed in an open window hold the page, kept in the browser or not, until the window closes or they are gone', async () => {
 hidden = true; const page = (open: boolean) => <><PageOpen build="gA" load={load}/>{open && <div role="dialog" aria-label="New Task"><textarea aria-label="Details"/><input type="checkbox" aria-label="Urgent"/></div>}</>;
 const screen = await render(page(true)); type(field('Details'), 'Call the printer'); keepDraft('p', 'new-card', 'Call the printer', []);
 told(); await seconds(90); expect(load).not.toHaveBeenCalled();
 await screen.rerender(page(false)); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a file chosen in an open window holds the page, though its field was emptied once the file was taken in', async () => {
 hidden = true; const page = (open: boolean) => <><PageOpen build="gA" load={load}/><input type="file" aria-label="Attach"/>{open && <div role="dialog" aria-label="Import"><input type="file" aria-label="File"/></div>}</>;
 const screen = await render(page(true)); for (const name of ['Attach', 'File']) document.querySelector(`[aria-label="${name}"]`)!.dispatchEvent(new Event('input', { bubbles: true }));
 told(); await seconds(90); expect(load).not.toHaveBeenCalled();
 await screen.rerender(page(false)); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a video that plays holds the page, muted or not, and so does the keyboard in a frame it cannot read', async () => {
 await draw(<><video aria-label="Reel"/><iframe title="A page an Agent made" sandbox="allow-scripts" srcDoc="<button>Play</button>"/></>); told();
 const video = document.querySelector('video')!; video.muted = true; let paused = false; Object.defineProperty(video, 'paused', { get: () => paused });
 await seconds(150); expect(load).not.toHaveBeenCalled(); paused = true;
 vi.spyOn(document, 'hasFocus').mockReturnValue(true); document.querySelector('iframe')!.focus(); await seconds(90); expect(load).not.toHaveBeenCalled();
 document.querySelector('iframe')!.blur(); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a window nobody typed in holds nothing, nor does a box emptied again or a search over a list', async () => {
 hidden = true; await draw(<><div role="dialog" aria-label="Updates"><input aria-label="Name" defaultValue="Nile"/><input type="checkbox" aria-label="Urgent"/></div><textarea aria-label="Note"/><input type="search" aria-label="Search"/></>);
 (field('Urgent') as unknown as HTMLInputElement).click();
 type(field('Note'), 'a'); type(field('Note'), ''); type(field('Search'), 'launch'); told(); await seconds(40); expect(load).toHaveBeenCalledOnce();
});

/** A box whose words the browser keeps, as a comment's is. */
function Kept({ name }: { name: string }) { const kept = useKeptText('p', name); return <textarea aria-label={name} value={kept.text} onChange={event => kept.write(event.target.value)}/>; }
/** Typed as React hears it. */
const typeKept = (name: string, words: string) => { const at = field(name); at.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(at, words); at.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true })); };

test('words on the page itself hold it, unless the browser keeps them or leaving asks', async () => {
 hidden = true; await draw(<><Kept name="Message"/><textarea aria-label="Loose"/><textarea aria-label="Instructions"/></>);
 type(field('Loose'), 'nowhere else'); told();
 typeKept('Message', 'Good morning');
 seedDraft('agent', { soul: '' }); type(field('Instructions'), 'Be brief'); setDraftValue('agent', 'soul', 'Be brief');
 // A draft kept late for another place, in the very same words, is not this field's.
 field('Loose').focus(); keepDraft('p', 'other', 'nowhere else', []);
 await seconds(70); expect(load).not.toHaveBeenCalled();
 type(field('Loose'), ''); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

// #5796: what the Device app adds to it (device/main.tsx, device/release.ts).
test('in the Device app kept words and a card being answered hold the page for an hour after the last of them, and words sent do not', async () => {
 hidden = true; keptWordsHold(3_600_000); const minutesOn = (count: number) => { vi.setSystemTime(Date.now() + count * 60_000); return seconds(5); };
 try {
  await draw(<><Kept name="Message"/><textarea aria-label="Instructions"/></>); typeKept('Message', 'Good'); told(); await minutesOn(30); typeKept('Message', 'Good morning'); await minutesOn(58); expect(load).not.toHaveBeenCalled();
  await minutesOn(2); expect(load).toHaveBeenCalledOnce();
  load.mockReset(); Socket.all.at(-1)!.says('gC'); typeKept('Message', 'Again'); await seconds(90); expect(load).not.toHaveBeenCalled(); typeKept('Message', ''); await seconds(3); expect(load).toHaveBeenCalledOnce();
  // A setting asks before it is lost while it is not saved, and holds nothing once it is.
  load.mockReset(); Socket.all.at(-1)!.says('gS'); seedDraft('agent', { soul: '' }); type(field('Instructions'), 'Be brief'); setDraftValue('agent', 'soul', 'Be brief'); await seconds(70); expect(load).toHaveBeenCalledOnce();
  load.mockReset(); Socket.all.at(-1)!.says('gD'); stagePart('q-held', 0, now => ({ ...now, picks: [1] })); await minutesOn(58); expect(load).not.toHaveBeenCalled(); await minutesOn(2); expect(load).toHaveBeenCalledOnce();
 } finally { keptWordsHold(0); }
});

test('a page that brings the release to the device first looks for its quiet moment only once it is there, or did not come', async () => {
 hidden = true; let come = () => {}; const asked: string[] = [];
 const undo = bringsReleases(build => { asked.push(build); return new Promise((resolve, reject) => { come = asked.length === 1 ? () => resolve(null) : () => reject(new Error('gone')); }); });
 try {
  await draw(); told(); await seconds(300); expect(asked).toEqual(['gB']); expect(load).not.toHaveBeenCalled(); come(); await seconds(3); expect(load).toHaveBeenCalledOnce();
  Socket.all.at(-1)!.says('gC'); await seconds(90); expect(load).toHaveBeenCalledOnce(); come(); await seconds(3); expect(load).toHaveBeenCalledTimes(2);
 } finally { undo(); }
});

test('a message the browser refused to keep holds the page, its words and its files alike', async () => {
 hidden = true; await draw(<Kept name="Message"/>); told();
 const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
 await keepDraftFiles('p', 'chat', [new File(['a'], 'a.txt')]); await seconds(70); expect(load).not.toHaveBeenCalled(); full.mockRestore();
 await keepDraftFiles('p', 'chat', []);
 const { setItem } = Storage.prototype; vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) { if (key === 'gtmworks:unsent') throw new Error('full'); setItem.call(this, key, value); });
 typeKept('Message', 'Good'); await seconds(70); expect(load).not.toHaveBeenCalled();
 typeKept('Message', ''); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a file added while the one before it is still being kept holds the page until its own write is done', async () => {
 hidden = true; await draw(); told(); const file = (name: string) => new File(['a'], name);
 const { put } = IDBObjectStore.prototype; let asked = 0;
 vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...given) { if (++asked === 2) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, given); });
 await Promise.all([keepDraftFiles('p', 'chat', [file('a')]), keepDraftFiles('p', 'chat', [file('a'), file('b')])]); expect(asked).toBe(2);
 await seconds(70); expect(load).not.toHaveBeenCalled();
 await keepDraftFiles('p', 'chat', []); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('a page in a frame is asked too: what is typed, touched, recorded or unsaved there holds the page around it', async () => {
 await draw(<iframe title="Plan board" srcDoc="<div role=dialog><textarea></textarea></div>"/>);
 const inside = document.querySelector('iframe')!; await vi.waitFor(() => expect(inside.contentDocument?.querySelector('textarea')).toBeTruthy());
 const page = inside.contentWindow as Window & typeof globalThis; const box = page.document.querySelector('textarea')!; told();
 for (let at = 0; at < 10; at++) { page.document.body.dispatchEvent(new page.PointerEvent('pointerdown', { bubbles: true })); await seconds(30); } expect(load).not.toHaveBeenCalled();
 hidden = true; box.value = 'A comment'; box.dispatchEvent(new page.InputEvent('input', { bubbles: true })); await seconds(70); expect(load).not.toHaveBeenCalled();
 box.value = ''; const records = (event: Event) => event.preventDefault(); page.addEventListener('gtmworks:may-load', records); await seconds(70); expect(load).not.toHaveBeenCalled();
 page.removeEventListener('gtmworks:may-load', records); await seconds(3); expect(load).toHaveBeenCalledOnce();
});

test('what only the page\'s memory holds is asked for as it loads, and waits in the tab for the page that comes', async () => {
 hidden = true; await draw(); const end = goesOver(over => { over['left:chat-1'] = { message: 7 }; }); told(); await seconds(60); end();
 expect(kept()).toMatchObject({ [`${window.name}|left:chat-1`]: { message: 7 } });
});

test('Lead\'s dock showing the same chat takes nothing from the page\'s own place in it', async () => {
 hidden = true; await draw(<iframe title="Dock" name="gw-dock" srcDoc="<p>The same chat</p>"/>); const dock = document.querySelector('iframe')!; await vi.waitFor(() => expect(dock.contentDocument?.querySelector('p')).toBeTruthy());
 const end = goesOver(over => { over['left:team'] = { message: 7 }; }); dock.contentWindow!.addEventListener('gtmworks:loads', event => { (event as CustomEvent).detail['left:team'] = undefined; });
 told(); await seconds(60); end(); expect(kept()).toMatchObject({ [`${window.name}|left:team`]: { message: 7 } });
});

test('answers chosen and written on a question\'s card, not confirmed yet, go over the load', async () => {
 hidden = true; await draw(<textarea aria-label="Answer"/>); type(field('Answer'), 'Friday'); stagePart('q-1', 0, now => ({ ...now, picks: [1] })); stagePart('q-1', 1, now => ({ ...now, words: 'Friday' }));
 told(); await seconds(60); expect(load).toHaveBeenCalledOnce();
 expect(kept()).toMatchObject({ [`${window.name}|staged:q-1`]: [{ picks: [1] }, { words: 'Friday' }] });
});

test('a page whose browser refuses what is to go over stays as it is', async () => {
 hidden = true; const { setItem } = Storage.prototype; vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) { if (key === 'gtmworks:over-load') throw new Error('full'); setItem.call(this, key, value); });
 await draw(); told(); await seconds(90); expect(load).not.toHaveBeenCalled();
});
