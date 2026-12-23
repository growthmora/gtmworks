import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mountScreenNotes } from '@/app/screen-notes-layer';

// What a person writes in Screen notes is theirs until they save, send or cancel it: nothing that happens beside the box
// (Back, a slow or lost answer, a second press, the list drawn again, the microphone going away) takes it.
type Note = { id: string; session: string; words: string; state: string; question?: string | null };
const person = 'p';
let layer: ReturnType<typeof mountScreenNotes>;
let notes: Note[], posts: { path: string; body: Record<string, unknown> }[], hold: Promise<void> | null, lost: boolean, heard: string;
const noteRow = (note: Note) => ({ company: 'c', person: { id: person, name: null }, picked: { kind: 'page', name: 'x', role: null, markup: null, box: null }, pagePath: '/', viewport: null, version: 't', errors: [], picture: null, hasPicture: false, pictureFailed: false, pictureDeletedAt: null, voiceError: null, link: null, question: null, answer: null, reason: null, approvedBy: null, madeAt: new Date().toISOString(), sentAt: null, ...note });

beforeEach(() => {
 notes = []; posts = []; hold = null; lost = false; heard = 'spoken words';
 document.body.innerHTML = '<main style="padding:90px 16px 0"><h2 id="one" style="height:40px">First part</h2><h2 id="two" style="height:40px">Second part</h2></main>';
 const real = window.fetch;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const path = String(url).split('?')[0];
  if (!path.startsWith('/api/')) return real(url, init);
  const method = init?.method ?? 'GET';
  if (path === '/api/dictation') return Response.json(method === 'POST' ? { text: heard } : { state: 'available' });
  if (method === 'GET') return Response.json({ notes: notes.map(noteRow) });
  if (lost) throw new TypeError('Failed to fetch');
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  posts.push({ path, body });
  if (hold) await hold;
  if (path === '/api/screen-notes') { const note = { id: `n${posts.length}`, session: String(body.session), words: String(body.words), state: 'saved' }; notes.push(note); return Response.json({ note: noteRow(note) }); }
  return Response.json({});
 });
 layer = mountScreenNotes({ slug: 'a', company: 'c', person, admin: false, agent: 'g', version: 'test' });
 layer.open();
});
afterEach(() => { layer.unmount(); document.body.replaceChildren(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); history.replaceState(null, '', '/'); });

const box = () => document.querySelector<HTMLTextAreaElement>('.sn-box textarea');
const button = (name: string) => document.querySelector<HTMLButtonElement>(`.sn-layer [data-sn="${name}"]`)!;
const type = (area: HTMLTextAreaElement, words: string) => { area.focus(); area.value = words; area.dispatchEvent(new Event('input', { bubbles: true })); };
const press = (key: string) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
async function pick(id: string, words = '') {
 const at = document.getElementById(id)!.getBoundingClientRect();
 const point = { bubbles: true, cancelable: true, clientX: at.left + 5, clientY: at.top + 5 };
 const target = document.getElementById(id)!;
 for (const kind of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(kind, point));
 target.dispatchEvent(new MouseEvent('click', point));
 await expect.poll(box).not.toBeNull();
 if (words) type(box()!, words);
}
const saved = () => posts.filter(post => post.path === '/api/screen-notes').map(post => post.body.words);
/** The page is looked at again, as a tab a person comes back to: the open list is read and drawn anew. */
const comeBack = async () => { const old = document.querySelector('.sn-items'); document.dispatchEvent(new Event('visibilitychange')); await expect.poll(() => old?.isConnected).toBe(false); await expect.poll(() => document.querySelector('.sn-items')).not.toBeNull(); };
const microphone = (after = 0) => {
 const tracks: MediaStreamTrack[] = [];
 vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockImplementation(async () => {
  await new Promise(resolve => setTimeout(resolve, after));
  const audio = new AudioContext(), tone = audio.createOscillator(), out = audio.createMediaStreamDestination();
  tone.connect(out); tone.start(); tracks.push(...out.stream.getTracks());
  return out.stream;
 });
 return tracks;
};

test('Save pressed twice saves one note', async () => {
 await pick('one', 'The title is cut');
 const save = button('save'); save.click(); save.click(); press('Enter');
 await expect.poll(box, { timeout: 10000 }).toBeNull();
 expect(saved()).toEqual(['The title is cut']);
});

test('the late answer of one note\'s save leaves the next note\'s box and its words alone', async () => {
 let answer = () => {}; hold = new Promise(resolve => { answer = resolve; });
 await pick('one', 'First');
 button('save').click();
 await expect.poll(saved, { timeout: 10000 }).toEqual(['First']);
 press('Escape');
 await pick('two', 'Second');
 answer(); hold = null;
 await expect.poll(() => document.querySelector('[data-sn="send"]')?.textContent).toBe('Send 1');
 expect(box()?.value).toBe('Second');
});

test('a save that did not arrive gives the box back with its words, to save again', async () => {
 await pick('one', 'Kept');
 lost = true; button('save').click();
 await expect.poll(() => document.querySelector('.sn-box .sn-error'), { timeout: 10000 }).not.toBeNull();
 expect(box()!.value).toBe('Kept'); expect(box()!.readOnly).toBe(false);
 lost = false; button('save').click();
 await expect.poll(saved).toEqual(['Kept']);
});

test('Send waits while a note is being written', async () => {
 await pick('one', 'First'); button('save').click();
 await expect.poll(box, { timeout: 10000 }).toBeNull();
 await pick('two', 'Second');
 expect(button('send').disabled).toBe(true);
 button('send').click();
 expect(box()!.value).toBe('Second'); expect(posts.some(post => post.path.endsWith('/send'))).toBe(false);
});

test('Back to another page keeps the box, and the note is saved for the page it was picked on', async () => {
 history.replaceState(null, '', '/c/a/numbers');
 await pick('one', 'About Numbers');
 history.replaceState(null, '', '/c/a/home'); layer.pathChanged();
 expect(box()!.value).toBe('About Numbers');
 button('save').click();
 await expect.poll(() => posts[0]?.body.pagePath, { timeout: 10000 }).toBe('/numbers');
});

test('put away by a phone\'s Back or by Close, the words wait for the notes to open again', async () => {
 await pick('one', 'Written on a phone');
 window.dispatchEvent(new Event('gw:screen-notes-hidden'));
 expect(box()).toBeNull();
 layer.open();
 expect(box()!.value).toBe('Written on a phone');
 button('close').click();
 expect(box()).toBeNull();
 window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Period', key: '.', ctrlKey: true, bubbles: true, cancelable: true }));
 expect(box()!.value).toBe('Written on a phone');
 // A reload asks first; with nothing written it does not.
 const leave = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
 expect(leave()).toBe(true);
 press('Escape');
 expect(leave()).toBe(false);
});

test('spoken words are added to the typed ones, and two presses open the microphone once and let it go', async () => {
 const tracks = microphone(100);
 await pick('one', 'Typed first.');
 const record = button('rec'); record.click(); record.click();
 await expect.poll(() => button('recstop')).not.toBeNull();
 await new Promise(resolve => setTimeout(resolve, 300));
 button('recstop').click();
 await expect.poll(() => box()?.value).toBe('Typed first. spoken words');
 expect(tracks.map(track => track.readyState)).toEqual(['ended']);
});

test('a microphone unplugged in the middle of a recording still writes what it heard', async () => {
 const tracks = microphone();
 await pick('one');
 button('rec').click();
 await expect.poll(() => button('recstop')).not.toBeNull();
 await new Promise(resolve => setTimeout(resolve, 300));
 for (const track of tracks) track.stop();
 await expect.poll(() => box()?.value, { timeout: 5000 }).toBe('spoken words');
});

test('the list drawn again keeps what is being written in its boxes, and an answer that did not go keeps its words', async () => {
 notes = [{ id: 'a', session: 's', words: 'Old words', state: 'saved' }, { id: 'b', session: 's', words: 'Asked', state: 'needs_answer', question: 'Which?' }, { id: 'd', session: 's', words: 'Done?', state: 'live' }];
 button('list').click();
 await expect.poll(() => button('edit')).not.toBeNull();
 const area = (from: string) => document.querySelector<HTMLTextAreaElement>(`[data-sn-${from}]`)!;
 button('edit').click(); button('still').click();
 type(area('still'), 'It is still cut'); type(area('answer'), 'The second one'); type(area('edit'), 'New words');
 await comeBack();
 expect([area('edit').value, area('answer').value, area('still').value]).toEqual(['New words', 'The second one', 'It is still cut']);
 expect(document.activeElement).toBe(area('edit'));
 lost = true; button('answer').click(); button('sendback').click();
 await expect.poll(() => document.querySelector<HTMLElement>('.sn-toast')?.hidden).toBe(false);
 await comeBack();
 expect([area('answer').value, area('still').value]).toEqual(['The second one', 'It is still cut']);
 lost = false; button('answer').click();
 await expect.poll(() => area('answer').value).toBe('');
 expect(posts.map(post => post.body.answer)).toEqual(['The second one']);
});

test('the page is held back only while there are words to lose', async () => {
 layer.unmount();
 const held = new Set<unknown>(), { addEventListener: add, removeEventListener: remove } = window;
 vi.spyOn(window, 'addEventListener').mockImplementation((...asked: Parameters<typeof add>) => {
  if (asked[0] === 'beforeunload') { held.add(asked[1]); (asked[2] as AddEventListenerOptions | undefined)?.signal?.addEventListener('abort', () => held.delete(asked[1])); }
  add.apply(window, asked);
 });
 vi.spyOn(window, 'removeEventListener').mockImplementation((...asked: Parameters<typeof remove>) => { if (asked[0] === 'beforeunload') held.delete(asked[1]); remove.apply(window, asked); });
 notes = [{ id: 'a', session: 's', words: 'Old words', state: 'saved' }, { id: 'b', session: 's', words: 'Asked', state: 'needs_answer', question: 'Which?' }, { id: 'd', session: 's', words: 'Done?', state: 'live' }];
 layer = mountScreenNotes({ slug: 'a', company: 'c', person, admin: false, agent: 'g', version: 'test' });
 expect(held.size, 'mounted').toBe(0);
 layer.open();
 // A new note: its words, taken out again, a recording, and its save.
 await pick('one');
 expect(held.size, 'an empty box').toBe(0);
 type(box()!, 'Cut'); expect(held.size, 'typed').toBe(1);
 type(box()!, ' '); expect(held.size, 'taken out').toBe(0);
 microphone();
 const record = async () => {
  button('rec').click();
  await expect.poll(() => button('recstop')).not.toBeNull();
  expect(held.size, 'recording').toBe(1);
  await new Promise(resolve => setTimeout(resolve, 300));
  button('recstop').click();
 };
 heard = ''; await record();
 await expect.poll(() => document.querySelector('.sn-box .sn-voice-error')).not.toBeNull();
 expect(held.size, 'nothing heard').toBe(0);
 heard = 'spoken words'; await record();
 await expect.poll(() => box()?.value).toBe('spoken words');
 expect(held.size, 'spoken').toBe(1);
 button('save').click();
 await expect.poll(box, { timeout: 10000 }).toBeNull();
 expect(held.size, 'saved').toBe(0);
 await pick('two', 'Second'); expect(held.size, 'a second note').toBe(1);
 press('Escape'); expect(held.size, 'cancelled').toBe(0);
 // The list's boxes: opened, written in, kept, cancelled and sent.
 button('list').click();
 const area = (from: string) => document.querySelector<HTMLTextAreaElement>(`[data-note="${from === 'edit' ? 'a' : from === 'answer' ? 'b' : 'd'}"] [data-sn-${from}]`)!;
 await expect.poll(() => area('answer')).not.toBeNull();
 document.querySelector<HTMLButtonElement>('[data-sn="edit"][data-id="a"]')!.click(); button('still').click();
 expect(held.size, 'opened to edit, unchanged').toBe(0);
 type(area('edit'), 'New words'); expect(held.size, 'edited').toBe(1);
 button('keep').click();
 await expect.poll(() => held.size, { message: 'kept' }).toBe(0);
 type(area('still'), 'It is still cut'); expect(held.size, 'still not fixed').toBe(1);
 button('unstill').click(); expect(held.size, 'not sent back').toBe(0);
 type(area('answer'), 'The second one'); expect(held.size, 'answering').toBe(1);
 button('answer').click();
 await expect.poll(() => held.size, { message: 'answered' }).toBe(0);
 // Taken away with words in it, as another Company's page does.
 type(area('answer'), 'Half'); expect(held.size).toBe(1);
 layer.unmount();
 expect(held.size, 'unmounted').toBe(0);
});
