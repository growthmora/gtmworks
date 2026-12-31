import { afterEach, expect, test, vi } from 'vitest';
import { allSaved, countWrites } from '@/device/leaving';

// The Device app leaves for a page of the server's, which loads in its place, once nothing here is unsaved (#5792).
const asks = (event: Event) => event.preventDefault();
const fetched = window.fetch;
afterEach(() => { window.removeEventListener('beforeunload', asks); window.fetch = fetched; vi.unstubAllGlobals(); });
/** Whether it is all saved by now, some time after it was asked. */
const soon = async (saved: Promise<void>) => Promise.race([saved.then(() => true), new Promise(done => setTimeout(done, 200, false))]);

test('with nothing unsaved it leaves at once, and the page stays until the next one is there', async () => {
 const gone = vi.fn();
 expect(await soon(allSaved(gone, () => {}))).toBe(true);
 expect(gone).not.toHaveBeenCalled();
});

test('unsaved work takes the page away, so it hands over what it holds, and is waited for', async () => {
 window.addEventListener('beforeunload', asks);
 const gone = vi.fn(), saved = allSaved(gone, () => {});
 expect(await soon(saved)).toBe(false);
 expect(gone).toHaveBeenCalledTimes(1);
 window.removeEventListener('beforeunload', asks);
 expect(await soon(saved)).toBe(true);
});

test('unsaved work in a frame of gtmworks\'s own counts as the page\'s', async () => {
 const frame = document.body.appendChild(document.createElement('iframe'));
 try {
  await new Promise(done => { frame.onload = done; frame.srcdoc = '<p>A board</p>'; });
  frame.contentWindow!.addEventListener('beforeunload', asks);
  const saved = allSaved(() => frame.remove(), () => {});
  expect(await soon(saved)).toBe(true);
 } finally { frame.remove(); }
});

test('a write on its way is answered first; a read is not waited for', async () => {
 let answer: (given: Response) => void = () => {};
 vi.stubGlobal('fetch', () => new Promise<Response>(done => { answer = done; }));
 countWrites();
 void fetch('/api/screens/log');
 expect(await soon(allSaved(() => {}, () => {}))).toBe(true);
 void fetch('/api/board/cards', { method: 'POST' });
 const saved = allSaved(() => {}, () => {});
 expect(await soon(saved)).toBe(false);
 answer(new Response());
 expect(await soon(saved)).toBe(true);
});

test('with no network the person is told, and it leaves once the network is back', async () => {
 const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false), unreached = vi.fn();
 try {
  const saved = allSaved(() => {}, unreached);
  expect(await soon(saved)).toBe(false);
  expect(unreached).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event('online'));
  expect(await soon(saved)).toBe(true);
 } finally { network.mockRestore(); }
});
