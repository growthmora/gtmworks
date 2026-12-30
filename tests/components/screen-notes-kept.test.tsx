import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mountScreenNotes } from '@/app/screen-notes-layer';

// What a person writes in Screen notes is theirs until they save, send or cancel it: nothing that happens beside the box
// (Back, a slow or lost answer, a second press, the list drawn again, the microphone going away) takes it.
type Note = { id: string; session: string; words: string; state: string; question?: string | null; answer?: string | null };
const person = 'p';
let layer: ReturnType<typeof mountScreenNotes>;
let notes: Note[], posts: { path: string; body: Record<string, unknown> }[], hold: Promise<void> | null, holdSession: Promise<void> | null, lost: boolean, checked: () => Response;
const noteRow = (note: Note) => ({ company: 'c', person: { id: person, name: null }, picked: { kind: 'page', name: 'x', role: null, markup: null, box: null }, pagePath: '/', viewport: null, version: 't', errors: [], picture: null, hasPicture: false, pictureFailed: false, pictureDeletedAt: null, voiceError: null, link: null, question: null, answer: null, reason: null, approvedBy: null, madeAt: new Date().toISOString(), sentAt: null, ...note });

beforeEach(() => {
 notes = []; posts = []; hold = null; holdSession = null; lost = false; checked = () => Response.json({ language: null, limit: 120 });
 document.body.innerHTML = '<main style="padding:90px 16px 0"><h2 id="one" style="height:40px">First part</h2><h2 id="two" style="height:40px">Second part</h2></main>';
 const real = window.fetch;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const path = String(url).split('?')[0];
  if (!path.startsWith('/api/')) return real(url, init);
  const method = init?.method ?? 'GET';
  if (path === '/api/dictation') return method === 'POST' ? Response.json({ text: 'spoken words' }) : checked();
  if (method === 'GET') {
   const session = new URLSearchParams(String(url).split('?')[1]).get('session');
   if (session && holdSession) await holdSession;
   return Response.json({ notes: notes.filter(note => !session || note.session === session).map(noteRow) });
  }
  if (lost) throw new TypeError('Failed to fetch');
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  posts.push({ path, body });
  if (hold) await hold;
  if (method === 'PATCH' && notes.some(note => path.endsWith(note.id) && note.state !== 'saved')) return Response.json({ error: 'screenNoteNotAllowed' }, { status: 403 });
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
/** Whether a reload or a closed tab asks first. */
const leave = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
const area = (from: string) => document.querySelector<HTMLTextAreaElement>(`[data-sn-${from}]`)!;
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

test('a browser without `AbortSignal.any`, as the oldest the app is built for, takes a note, and the page and its frames have their presses back once the layer is off', async () => {
 vi.spyOn(AbortSignal, 'any').mockImplementation(() => { throw new TypeError('AbortSignal.any is not a function'); });
 const [stays, goes] = ['stays', 'goes'].map(id => { const frame = document.createElement('iframe'); frame.id = id; document.querySelector('main')!.append(frame); return frame; });
 const pages = [window, stays.contentWindow!, goes.contentWindow!];
 /** Which of the page and its two frames have a press taken from them by the layer. */
 const taken = () => pages.map(page => !page.dispatchEvent(new Event('mousedown', { cancelable: true })));
 layer = mountScreenNotes({ slug: 'a', company: 'c', person, admin: false, agent: 'g', version: 'test' });
 layer.open();
 expect(taken()).toEqual([true, true, true]);
 await pick('one', 'Written in an old browser');
 button('save').click();
 await expect.poll(saved, { timeout: 10000 }).toEqual(['Written in an old browser']);
 // A frame that left the page is let go at once, the others when the layer is taken off.
 goes.remove();
 await expect.poll(taken).toEqual([true, true, false]);
 layer.unmount();
 expect(taken()).toEqual([false, false, false]);
});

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

test('gtmworks\'s page listens for its own end only while words are not saved', async () => {
 const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener');
 const listening = () => add.mock.calls.filter(([name]) => String(name) === 'beforeunload').length - remove.mock.calls.filter(([name]) => String(name) === 'beforeunload').length;
 await pick('one');
 expect(listening()).toBe(0);
 type(box()!, 'Half a note');
 expect(listening()).toBe(1);
 type(box()!, '');
 expect(listening()).toBe(0);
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

const answers = { 'was lost': () => { throw new TypeError('Failed to fetch'); }, 'failed on the server': () => Response.json({ error: 'dictationFailed' }, { status: 502 }) };
for (const [how, answer] of Object.entries(answers)) test(`a check of the microphone that ${how} never says it is off, and the note can still be spoken`, async () => {
 checked = answer; microphone();
 await pick('one', 'Typed first.');
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(document.querySelector('.sn-mic-off')).toBeNull();
 button('rec').click();
 await expect.poll(() => button('recstop')).not.toBeNull();
 await new Promise(resolve => setTimeout(resolve, 300));
 button('recstop').click();
 await expect.poll(() => box()?.value).toBe('Typed first. spoken words');
});

test('a check of the microphone that was refused says it is off', async () => {
 checked = () => Response.json({ error: 'dictationNotFound' }, { status: 404 });
 await pick('one');
 await expect.poll(() => document.querySelector('.sn-mic-off')).not.toBeNull();
 expect(button('rec').disabled).toBe(true);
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

/** A note saved in this session, with its Edit open in the list. */
async function editing(words: string) {
 await pick('one', 'First'); button('save').click();
 await expect.poll(box, { timeout: 10000 }).toBeNull();
 button('list').click();
 await expect.poll(() => button('edit')).not.toBeNull();
 button('edit').click();
 type(area('edit'), words);
}

test('Send waits while a saved note\'s edit holds changed words, and works again after Save or Cancel', async () => {
 await editing('First, changed');
 expect(button('send').disabled).toBe(true);
 button('send').click();
 expect(posts.some(post => post.path.endsWith('/send'))).toBe(false);
 type(area('edit'), 'First');
 expect(button('send').disabled).toBe(false);
 type(area('edit'), 'First, changed');
 button('unediting').click();
 expect(button('send').disabled).toBe(false);
 button('edit').click(); type(area('edit'), 'First, changed again');
 expect(button('send').disabled).toBe(true);
 button('keep').click();
 await expect.poll(() => button('send').disabled).toBe(false);
 expect(posts.at(-1)?.body.words).toBe('First, changed again');
 button('send').click();
 await expect.poll(() => posts.at(-1)?.path).toBe('/api/screen-notes/send');
});

const sent = () => posts.filter(post => post.path.endsWith('/send')).length;
const held = () => document.querySelector<HTMLElement>('.sn-held');

test('Send, held by an edit that is off the screen, opens the list at that edit and says why, and sends once it is saved or undone', async () => {
 await editing('First, changed');
 button('closelist').click();
 expect(area('edit')).toBeNull();
 button('send').click();
 await expect.poll(() => document.activeElement?.hasAttribute('data-sn-edit')).toBe(true);
 expect(area('edit').value).toBe('First, changed');
 expect(held()?.textContent).toBe('Save or undo this edit to send.');
 // On the screen now, the edit holds Send as before; undone by hand, Send goes and the line with it.
 expect(button('send').disabled).toBe(true);
 type(area('edit'), 'First');
 expect([button('send').disabled, held()?.hidden]).toEqual([false, true]);
 type(area('edit'), 'First, changed');
 expect([button('send').disabled, held()?.hidden]).toEqual([true, false]);
 // The same after the notes were put away and opened again, when the list has yet to be read.
 const settled = () => new Promise(resolve => setTimeout(resolve, 100));
 await settled(); button('close').click(); layer.open(); await settled();
 expect(button('send').disabled).toBe(false);
 button('send').click();
 await expect.poll(() => document.querySelector('.sn-items')).not.toBeNull();
 expect(document.activeElement).toBe(area('edit'));
 expect(held()?.hidden).toBe(false);
 expect(sent()).toBe(0);
 button('keep').click();
 await expect.poll(() => area('edit')).toBeNull();
 expect(posts.at(-1)?.body.words).toBe('First, changed');
 button('send').click();
 await expect.poll(sent).toBe(1);
});

test('the line that says why Send waits is only on an edit that Send opened, and Cancel lets Send go', async () => {
 await editing('First, changed');
 expect(held()).toBeNull();
 button('closelist').click(); button('send').click();
 await expect.poll(held).not.toBeNull();
 // The list closed from the bar and opened there again was not opened by Send.
 button('list').click(); button('list').click();
 await expect.poll(() => area('edit')).not.toBeNull();
 expect(held()).toBeNull();
 button('unediting').click();
 button('edit').click(); type(area('edit'), 'First, changed again');
 expect(held()).toBeNull();
 button('unediting').click(); button('closelist').click(); button('send').click();
 await expect.poll(sent).toBe(1);
});

test('an edit scrolled out of the open list is off the screen too: Send can be pressed, and brings it back', async () => {
 await editing('First, changed');
 const list = document.querySelector<HTMLElement>('.sn-list')!;
 Object.assign(list.style, { height: '150px', overflow: 'auto' });
 list.querySelector<HTMLElement>('.sn-items')!.style.paddingBottom = '1000px';
 area('edit').blur();
 list.scrollTop = 900;
 await expect.poll(() => button('send').disabled).toBe(false);
 button('send').click();
 await expect.poll(() => document.activeElement).toBe(area('edit'));
 await expect.poll(() => button('send').disabled).toBe(true);
 expect([held()?.hidden, sent()]).toEqual([false, 0]);
});

test('a note sent on its own while its edit is open still shows the changed words, to copy or drop', async () => {
 await editing('First, changed');
 notes[0].state = 'sent';
 await comeBack();
 await expect.poll(() => button('keep')).toBeNull();
 expect(area('edit').value).toBe('First, changed'); expect(area('edit').readOnly).toBe(true);
 expect(leave()).toBe(true);
 button('unediting').click();
 expect(area('edit')).toBeNull();
 expect(leave()).toBe(false);
});

test('changed words of a note deleted in another tab stay at the top of the list, to copy or drop', async () => {
 await editing('First, changed');
 // Its only note is gone: the words are all the list has.
 notes = [];
 await comeBack();
 await expect.poll(() => document.querySelector('.sn-item')).toBeNull();
 expect(button('keep')).toBeNull();
 expect(area('edit')?.value).toBe('First, changed'); expect(area('edit').readOnly).toBe(true);
 expect(leave()).toBe(true);
 // Another note in the list stands under them.
 notes = [{ id: 'z', session: 's', words: 'Another', state: 'sent' }];
 await comeBack();
 await expect.poll(() => document.querySelector('.sn-item')).not.toBeNull();
 expect(area('edit').compareDocumentPosition(document.querySelector('.sn-item')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 button('unediting').click();
 expect(area('edit')).toBeNull();
 expect(leave()).toBe(false);
});

test('an edit with nothing changed goes with its note when it is deleted in another tab', async () => {
 await editing('First');
 const [note] = notes, other = { id: 'z', session: 's', words: 'Another', state: 'sent' }; notes = [other];
 await comeBack();
 await expect.poll(() => document.querySelector('[data-note="z"]')).not.toBeNull();
 expect(area('edit')).toBeNull();
 // Back in the list, the note opens with no box.
 notes = [note, other];
 await comeBack();
 await expect.poll(() => button('edit')).not.toBeNull();
 expect(area('edit')).toBeNull();
});

test('the late answer of this session\'s notes leaves the whole list and the words in it alone', async () => {
 await editing('First, changed');
 notes = [{ id: 'z', session: 'another', words: 'Another', state: 'live' }];
 button('close').click();
 let answer = () => {}; holdSession = new Promise(resolve => { answer = resolve; });
 layer.open(); button('list').click();
 await expect.poll(() => button('still')).not.toBeNull();
 expect(area('edit').value).toBe('First, changed');
 answer(); holdSession = null;
 await new Promise(resolve => setTimeout(resolve, 100));
 button('still').click();
 expect(area('edit')?.value).toBe('First, changed'); expect(area('still')).not.toBeNull();
});

test('an edit with nothing changed goes with its note when it is sent', async () => {
 await editing('First');
 button('send').click();
 await expect.poll(() => button('send')).toBeNull();
 notes[0].state = 'sent';
 // The next session knows none of the last one's notes until the list is opened.
 const sent = notes; notes = [];
 layer.open();
 await expect.poll(() => document.querySelector('[data-sn="list"] .num')?.textContent).toBe('0');
 await pick('two'); press('Escape');
 expect(leave()).toBe(false);
 notes = sent; button('list').click();
 await expect.poll(() => document.querySelector('.sn-item')).not.toBeNull();
 expect(area('edit')).toBeNull();
});

test('Save on an edit whose note was sent meanwhile is refused, and leaves the words to copy or drop', async () => {
 await editing('First, changed');
 notes[0].state = 'sent';
 button('keep').click();
 await expect.poll(() => button('keep')).toBeNull();
 expect(area('edit').value).toBe('First, changed'); expect(area('edit').readOnly).toBe(true);
});

/** The list, open on a note with a question and a live one, with words in the Answer and the "Still not fixed" box. */
async function answering() {
 notes = [{ id: 'b', session: 's', words: 'Asked', state: 'needs_answer', question: 'Which?' }, { id: 'd', session: 's', words: 'Done?', state: 'live' }];
 button('list').click();
 await expect.poll(() => button('still')).not.toBeNull();
 button('still').click();
 type(area('still'), 'It is still cut'); type(area('answer'), 'The second one');
}

test('words in the Answer and "Still not fixed" boxes stay under a note that moved on, to copy or drop', async () => {
 await answering();
 for (const note of notes) note.state = 'closed';
 await comeBack();
 await expect.poll(() => button('sendback')).toBeNull();
 expect(button('answer')).toBeNull();
 expect([area('answer').value, area('still').value]).toEqual(['The second one', 'It is still cut']);
 expect([area('answer').readOnly, area('still').readOnly]).toEqual([true, true]);
 expect(leave()).toBe(true);
 button('unanswer').click(); button('unstill').click();
 expect([area('answer'), area('still')]).toEqual([null, null]);
 expect(leave()).toBe(false);
});

test('an empty box goes with its note when it moves on, and so do words the note already holds', async () => {
 await answering();
 type(area('still'), ''); type(area('answer'), 'The second one\n');
 // The answer arrived, and what came back of it was lost. The database keeps the line's end.
 lost = true; button('answer').click();
 await expect.poll(() => button('answer').disabled).toBe(false);
 Object.assign(notes[0], { state: 'sent', answer: 'The second one\n' }); notes[1].state = 'closed';
 await comeBack();
 await expect.poll(() => button('unstill')).toBeNull();
 expect([area('answer'), area('still')]).toEqual([null, null]);
 expect(leave()).toBe(false);
 // It is ready again: the box does not open by itself.
 notes[1].state = 'ready';
 await comeBack();
 await expect.poll(() => button('still')).not.toBeNull();
 expect(area('still')).toBeNull();
});

test('an edit that was never sent stays, also when the note already ends with its words', async () => {
 await editing('and the footer');
 Object.assign(notes[0], { state: 'sent', words: 'The title is cut\nand the footer' });
 await comeBack();
 await expect.poll(() => button('keep')).toBeNull();
 expect(area('edit').value).toBe('and the footer');
});

test('a box of the list takes no more words from its Save until the answer, and opens again with them after a lost one', async () => {
 await answering();
 notes.push({ id: 'a', session: 's', words: 'Old words', state: 'saved' });
 await comeBack();
 await expect.poll(() => button('edit')).not.toBeNull();
 button('edit').click(); type(area('edit'), 'New words');
 const boxes = [['edit', 'keep', 'New words'], ['answer', 'answer', 'The second one'], ['still', 'sendback', 'It is still cut']] as const;
 for (const [from, save, words] of boxes) {
  let drop = () => {}; hold = new Promise((_, reject) => { drop = () => reject(new TypeError('Failed to fetch')); });
  const before = posts.length;
  button(save).focus(); button(save).click(); button(save).click();
  await expect.poll(() => posts.length).toBe(before + 1);
  expect([area(from).value, area(from).readOnly, button(save).disabled]).toEqual([words, true, true]);
  await comeBack();
  expect([area(from).value, area(from).readOnly, button(save).disabled]).toEqual([words, true, true]);
  drop(); hold = null;
  await expect.poll(() => area(from).readOnly).toBe(false);
  expect(document.activeElement).toBe(area(from));
  expect([area(from).value, button(save).disabled]).toEqual([words, false]);
  expect(posts.length).toBe(before + 1);
 }
 type(area('edit'), 'New words and more'); button('keep').click();
 await expect.poll(() => area('edit')).toBeNull();
 expect(posts.at(-1)?.body.words).toBe('New words and more');
});
