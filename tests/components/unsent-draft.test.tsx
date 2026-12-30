import { afterEach, expect, test, vi } from 'vitest';
import { act, useRef, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { userEvent } from 'vitest/browser';
import { MessageBox, type MessageBoxHandle } from '@/app/conversation-composer';
import { useSaidCommand } from '@/app/said-command';
import { ComposerPlaceProvider } from '@/app/composer-place';
import { keepDraft, keepDraftFiles, pageDrafts, readDraft } from '@/lib/unsent-draft';
import '@/app/tokens.css';
import '@/app/shell.css';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// A test may hold the read of the kept files, to see the box while it is on its way.
const gate = vi.hoisted(() => ({ held: null as Promise<void> | null }));
vi.mock('@/lib/unsent-draft', async original => {
 const real = await original<typeof import('@/lib/unsent-draft')>();
 return { ...real, readDraftFiles: async (...args: Parameters<typeof real.readDraftFiles>) => { await gate.held; return real.readDraftFiles(...args); } };
});

// #1478: what a person wrote and did not send is kept in their own browser for each Conversation and each Team chat, and
// comes back with "Restored your unsent message" and Undo (design-reference-conversation: 1-box-draft-attachments).
// A box drawn again for the same place is a reload, a second tab or coming back from another Conversation: each reads
// the same browser.
type Send = (text: string, sendKey: string, files: File[]) => Promise<string | null>;
const drawn: { unmount: () => void }[] = [];
afterEach(async () => {
 gate.held = null;
 localStorage.removeItem('gtmworks:unsent');
 drawn.splice(0).forEach(screen => screen.unmount());
 vi.restoreAllMocks();
 await new Promise(done => { const gone = indexedDB.deleteDatabase('gtmworks-unsent'); gone.onsuccess = gone.onerror = gone.onblocked = () => done(null); });
});
const box = async ({ place, person = 'p1', send = async () => null, attach = true, draws = false }: { place?: string, person?: string, send?: Send, attach?: boolean, draws?: boolean }) => {
 const screen = await render(<div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person }}>
  <MessageBox placeholder="Write" draft={place} attach={attach} drawn={draws} send={send}/>
 </ComposerPlaceProvider></></div>);
 drawn.push(screen);
 return screen;
};
const leave = async () => { for (const screen of drawn.splice(0)) await screen.unmount(); };
const image = (name: string) => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], name, { type: 'image/png' });
const picked = async (files: File[]) => {
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 const carried = new DataTransfer();
 files.forEach(file => carried.items.add(file));
 await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
};
// What the lines at the top of the box say.
const lines = (screen: { container: HTMLElement }) => screen.container.querySelector('[role=status]')?.textContent ?? '';
const kept = () => localStorage.getItem('gtmworks:unsent');
// The drafts kept, by place; the entry itself stays, naming whose they are.
const drafts = () => JSON.parse(kept() ?? '{}').drafts ?? {};

test('text written in one Conversation is there after leaving for another and coming back, with the notice and Undo', async () => {
 let screen = await box({ place: 'c1' });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Start with the three posts');
 await leave();
 // Another Conversation opens on its own, empty box.
 screen = await box({ place: 'c2' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByText('Restored your unsent message')).not.toBeInTheDocument();
 await leave();
 screen = await box({ place: 'c1' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Start with the three posts');
 await expect.poll(() => lines(screen)).toContain('Restored your unsent message');
 await expect.element(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
 expect(screen.container.querySelectorAll('.composer__ctx')).toHaveLength(1);
});

test('the notice goes at the next change and does not come back; the change is kept', async () => {
 keepDraft('p1', 'c1', 'Hello', []);
 const screen = await box({ place: 'c1' });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(screen.getByText('Restored your unsent message')).toBeVisible();
 await userEvent.type(field, ' there');
 await expect.element(screen.getByText('Restored your unsent message')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
 await expect.poll(() => JSON.parse(kept()!).drafts.c1.text).toBe('Hello there');
});

test('Undo empties the box, says "Draft cleared", and nothing is kept', async () => {
 keepDraft('p1', 'c1', 'Hello', []);
 const screen = await box({ place: 'c1' });
 await screen.getByRole('button', { name: 'Undo' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await expect.poll(() => lines(screen)).toContain('Draft cleared');
 await expect.element(screen.getByText('Restored your unsent message')).not.toBeInTheDocument();
 await expect.poll(drafts).toEqual({});
 await leave();
 const again = await box({ place: 'c1' });
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(again.getByText('Restored your unsent message')).not.toBeInTheDocument();
});

test('an attached image comes back with the text', async () => {
 let screen = await box({ place: 'c1' });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'The new can shot');
 await picked([image('can-shot.png')]);
 await expect.element(screen.getByText('can-shot.png')).toBeVisible();
 // The file is in the browser's database once its name is kept beside the words.
 await expect.poll(kept).toContain('can-shot.png');
 await expect.poll(async () => (await import('@/lib/unsent-draft')).readDraftFiles('p1', 'c1').then(files => files.map(file => file.name))).toEqual(['can-shot.png']);
 await leave();
 screen = await box({ place: 'c1' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('The new can shot');
 await expect.element(screen.getByText('can-shot.png')).toBeVisible();
 await expect.element(screen.getByText('Restored your unsent message')).toBeVisible();
 await expect.element(screen.getByText(/not restored/)).not.toBeInTheDocument();
});

test('a draft never sent, its image back, goes unchanged with a send key of its own (Codex on #1575)', async () => {
 const send = vi.fn<Send>(async () => null);
 let screen = await box({ place: 'c1' });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'The new can shot');
 await picked([image('can-shot.png')]);
 await expect.poll(async () => (await import('@/lib/unsent-draft')).readDraftFiles('p1', 'c1').then(files => files.length)).toBe(1);
 await leave();
 screen = await box({ place: 'c1', send });
 await expect.element(screen.getByText('can-shot.png')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
 await userEvent.click(screen.getByRole('button', { name: 'Send' }));
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('attachments the browser no longer holds are named, the text is kept, and Attach a file opens the picker', async () => {
 keepDraft('p1', 'c1', 'Everything for week 2', ['brief.png', 'stockist-map.png', 'can-shot-02.png']);
 await keepDraftFiles('p1', 'c1', [image('brief.png')]);
 const screen = await box({ place: 'c1' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Everything for week 2');
 await expect.element(screen.getByText('brief.png')).toBeVisible();
 await expect.poll(() => lines(screen)).toContain('2 attachments were not restored: stockist-map.png and can-shot-02.png. Attach them again.');
 const opening = vi.spyOn(HTMLInputElement.prototype, 'click');
 await screen.getByRole('button', { name: 'Attach a file' }).click();
 expect(opening).toHaveBeenCalledTimes(1);
});

test('a lost attachment is still named after leaving and coming back untouched, and goes at the next change', async () => {
 keepDraft('p1', 'c1', 'Week 2', ['brief.png', 'map.png']);
 await keepDraftFiles('p1', 'c1', [image('brief.png')]);
 let screen = await box({ place: 'c1' });
 await expect.poll(() => lines(screen)).toContain('1 attachment was not restored: map.png.');
 await expect.poll(kept).toContain('map.png');
 await leave();
 screen = await box({ place: 'c1' });
 await expect.poll(() => lines(screen)).toContain('1 attachment was not restored: map.png.');
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), '!');
 await expect.poll(kept).not.toContain('map.png');
 await expect.poll(kept).toContain('brief.png');
});

test('Send waits, unavailable, while the kept files are read', async () => {
 keepDraft('p1', 'c1', 'Week 2', ['brief.png']);
 await keepDraftFiles('p1', 'c1', [image('brief.png')]);
 let release = () => {};
 gate.held = new Promise<void>(done => { release = done; });
 const screen = await box({ place: 'c1' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Week 2');
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
 release();
 await expect.element(screen.getByText('brief.png')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
});

test('one attachment lost is named alone, and an Arabic draft comes back as written', async () => {
 keepDraft('p1', 'c1', 'النص', ['brief.png']);
 const screen = await box({ place: 'c1' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('النص');
 await expect.poll(() => lines(screen)).toContain('Restored your unsent message');
 await expect.poll(() => lines(screen)).toContain('1 attachment was not restored: brief.png. Attach it again.');
 await expect.element(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('sending clears the draft', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Go{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await expect.poll(drafts).toEqual({});
 await leave();
 const again = await box({ place: 'c1' });
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue('');
});

test('a refused send keeps its draft', async () => {
 const send = vi.fn<Send>(async () => 'conversationFailed');
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Go{Enter}');
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.poll(() => JSON.parse(kept() ?? '{}').drafts?.c1?.text).toBe('Go');
});

test('a message on its way is no draft: leaving mid-send brings none of it back, and a refused send keeps it again', async () => {
 let refuse: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { refuse = done; }));
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'On its way{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await expect.poll(drafts).toEqual({});
 refuse('conversationFailed');
 await expect.poll(() => JSON.parse(kept() ?? '{}').drafts?.c1?.text).toBe('On its way');
});

// #3028: the page's first messages come with its HTML, so a message can be sent before the transcript is drawn: the box keeps
// it while it goes, and the transcript drawn meanwhile makes the box one that draws its message. A refusal then changes
// nothing the box shows, and its key is still kept with the draft, so the message sent again after a reload replays its Run.
test('a send refused after the box began drawing its message keeps its key with the draft', async () => {
 let refuse: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { refuse = done; }));
 const tree = (draws: boolean) => <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}>
  <MessageBox placeholder="Write" draft="c1" drawn={draws} send={send}/>
 </ComposerPlaceProvider></></div>;
 const screen = await render(tree(false));
 drawn.push(screen);
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Draft the Friday post{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await screen.rerender(tree(true));
 await expect.poll(() => drafts().c1?.text).toBe('Draft the Friday post');
 refuse('conversationFailed');
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await expect.poll(() => drafts().c1?.key).toBe(send.mock.calls[0][1]);
});

test('a refused message sent again from its restored draft keeps its send key until it is changed', async () => {
 const send = vi.fn<Send>(async () => 'conversationHermesFailed');
 let screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Post the launch{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 const first = send.mock.calls[0][1];
 await expect.poll(kept).toContain('Post the launch');
 await leave();
 // The Engine may have started that Run though its answer was lost: sent again unchanged, it is the same message.
 screen = await box({ place: 'c1', send });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Post the launch');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).toBe(first);
 // Changed, it is a new message with its own key, after a reload too.
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), ' today');
 await leave();
 screen = await box({ place: 'c1', send });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Post the launch today');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(3);
 expect(send.mock.calls[2][1]).not.toBe(first);
});

test('a refused message with an attachment added, taken off or not restored is a new message with its own key', async () => {
 const send = vi.fn<Send>(async () => 'conversationHermesFailed');
 let screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'The shots');
 await picked([image('one.png')]);
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 // Another file added: a new key.
 await picked([image('two.png')]);
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).not.toBe(send.mock.calls[0][1]);
 // One taken off: a new key again.
 await screen.getByRole('button', { name: 'Remove two.png' }).click();
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(3);
 expect(send.mock.calls[2][1]).not.toBe(send.mock.calls[1][1]);
 // Its file not restored: what goes is not what was sent, so a new key.
 await expect.poll(kept).toContain('one.png');
 await expect.poll(() => (async () => (await import('@/lib/unsent-draft')).readDraftFiles('p1', 'c1'))().then(files => files.length)).toBe(1);
 await leave();
 await new Promise(done => { const gone = indexedDB.deleteDatabase('gtmworks-unsent'); gone.onsuccess = gone.onerror = gone.onblocked = () => done(null); });
 screen = await box({ place: 'c1', send });
 await expect.poll(() => lines(screen)).toContain('1 attachment was not restored: one.png.');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(4);
 expect(send.mock.calls[3][1]).not.toBe(send.mock.calls[2][1]);
});

// #1417: words typed before the code arrived are this person's draft, even with another person's drafts in the browser.
test('words typed before the page hydrates are kept for the person signed in, not refused as another person’s', async () => {
 keepDraft('p1', 'c1', 'Private words', []);
 const page = <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p2' }}>
  <MessageBox placeholder="Write" draft="c1" send={async () => null}/>
 </ComposerPlaceProvider></></div>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 host.querySelector('textarea')!.value = 'Typed early';
 const root = await act(async () => hydrateRoot(host, page));
 try {
  await expect.poll(() => drafts().c1?.text).toBe('Typed early');
  expect(JSON.parse(kept() ?? '{}').person).toBe('p2');
  expect(kept()).not.toContain('Private words');
 } finally { act(() => root.unmount()); host.remove(); }
});

// #5205: a person quick to the box, as Ask Lead's cursor makes them, loses nothing they had left in it.
test('words typed before the page hydrates follow the draft left there, and Undo takes the draft and leaves them', async () => {
 keepDraft('p1', 'c1', 'Left from yesterday', ['one.png']);
 await keepDraftFiles('p1', 'c1', [image('one.png')]);
 const page = <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}>
  <MessageBox placeholder="Write" draft="c1" attach send={async () => null}/>
 </ComposerPlaceProvider></></div>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 field.value = 'Typed early';
 const root = await act(async () => hydrateRoot(host, page));
 try {
  await expect.poll(() => field.value).toBe('Left from yesterday\nTyped early');
  await expect.poll(() => host.querySelectorAll('.file-chip').length).toBe(1);
  expect(drafts().c1).toMatchObject({ text: 'Left from yesterday\nTyped early', files: ['one.png'] });
  expect(lines({ container: host })).toContain('Restored your unsent message');
  await userEvent.click([...host.querySelectorAll('button')].find(button => button.textContent === 'Undo')!);
  await expect.poll(() => field.value).toBe('Typed early');
  expect(host.querySelectorAll('.file-chip').length).toBe(0);
  await expect.poll(() => drafts().c1).toMatchObject({ text: 'Typed early', files: [] });
 } finally { act(() => root.unmount()); host.remove(); }
});

test('an Enter pressed before the page hydrates, with a draft left there, sends nothing: both are in the box', async () => {
 keepDraft('p1', 'c1', 'Left from yesterday', []);
 const send = vi.fn<Send>(async () => null);
 const page = <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}>
  <MessageBox placeholder="Write" draft="c1" send={send}/>
 </ComposerPlaceProvider></></div>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 field.value = 'Typed early'; field.setAttribute('data-early-send', 'Typed early');
 const root = await act(async () => hydrateRoot(host, page));
 try {
  await expect.poll(() => field.value).toBe('Left from yesterday\nTyped early');
  expect(lines({ container: host })).toContain('Restored your unsent message');
  expect(send).not.toHaveBeenCalled();
  field.focus(); await userEvent.keyboard('{Enter}');
  await expect.poll(() => send.mock.calls.map(call => call[0])).toEqual(['Left from yesterday\nTyped early']);
 } finally { act(() => root.unmount()); host.remove(); }
});

// #1417: the words typed after an early Enter are a message of their own, so they are kept with their own send key.
test('words typed after an early Enter in a box that draws its message are kept with a key of their own', async () => {
 let answer: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { answer = done; }));
 const page = <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}>
  <MessageBox placeholder="Write" draft="c1" drawn send={send}/>
 </ComposerPlaceProvider></></div>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 field.value = 'First and then the second'; field.setAttribute('data-early-send', 'First');
 const root = await act(async () => hydrateRoot(host, page));
 await expect.poll(() => send.mock.calls.length).toBe(1);
 const first = send.mock.calls[0][1];
 await expect.poll(() => drafts().c1?.text).toBe(' and then the second');
 expect(drafts().c1?.key).not.toBe(first);
 // The first message goes; the box is left before its answer comes.
 act(() => root.unmount()); host.remove();
 answer(null);
 const again = await box({ place: 'c1', send });
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue(' and then the second');
 await again.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).not.toBe(first);
});

test('an early message refused with words typed after it keeps both: the message with its key, the words for after it', async () => {
 const send = vi.fn<Send>(async () => 'conversationHermesFailed');
 const page = <div className="gw"><><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}>
  <MessageBox placeholder="Write" draft="c1" drawn send={send}/>
 </ComposerPlaceProvider></></div>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 field.value = 'First and then the second'; field.setAttribute('data-early-send', 'First');
 const root = await act(async () => hydrateRoot(host, page));
 await expect.poll(() => send.mock.calls.length).toBe(1);
 const first = send.mock.calls[0][1];
 await expect.poll(() => drafts().c1).toMatchObject({ text: 'First', key: first, after: ' and then the second' });
 act(() => root.unmount()); host.remove();
 // Back again: the refused message with its key; once it goes, the words typed after it are in the box.
 send.mockImplementation(async () => null);
 const again = await box({ place: 'c1', send, draws: true });
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue('First');
 await again.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).toBe(first);
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue(' and then the second');
 await expect.poll(() => drafts().c1).toMatchObject({ text: ' and then the second' });
 expect(drafts().c1?.key).not.toBe(first);
});

test('the words waiting after a refused message are kept once, as the box’s words, while that message is sent again', async () => {
 keepDraft('p1', 'c1', 'First', [], 'k-first', ' and then the second');
 const send = vi.fn<Send>(() => new Promise(() => {}));
 const screen = await box({ place: 'c1', send, draws: true });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('First');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][1]).toBe('k-first');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(' and then the second');
 await expect.poll(() => drafts().c1?.text).toBe(' and then the second');
 expect(drafts().c1?.after).toBeUndefined();
});

test('a send refused after its box was left keeps its words and files for the next open', async () => {
 let refuse: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { refuse = done; }));
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Left mid-send');
 await picked([image('cover.png')]);
 await expect.poll(kept).toContain('cover.png');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await expect.poll(drafts).toEqual({});
 await leave();
 refuse('conversationFailed');
 await expect.poll(() => JSON.parse(kept() ?? '{}').drafts?.c1).toMatchObject({ text: 'Left mid-send', files: ['cover.png'] });
 const again = await box({ place: 'c1', send });
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue('Left mid-send');
 await expect.element(again.getByText('cover.png')).toBeVisible();
 // Sent again unchanged, it goes with the key it was first sent with.
 await again.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).toBe(send.mock.calls[0][1]);
});

test('a box still open for the person who signed out writes nothing over the next person’s draft', async () => {
 const stale = await box({ place: 'c1', person: 'p1' });
 const next = await box({ place: 'c2', person: 'p2' });
 // Both boxes are on one page: each is found inside its own drawing.
 await userEvent.type(next.container.querySelector('textarea')!, 'Theirs');
 await expect.poll(kept).toContain('Theirs');
 await userEvent.type(stale.container.querySelector('textarea')!, 'Mine');
 // The first picker on the page is the stale box's.
 await picked([image('stale.png')]);
 await expect.poll(() => stale.container.textContent).toContain('stale.png');
 await expect.poll(kept).toContain('Theirs');
 expect(kept()).not.toContain('Mine');
 expect(JSON.parse(kept() ?? '{}').person).toBe('p2');
 await leave();
});

test('a page left open for one person reads and empties none of the drafts of whoever signed in since', async () => {
 pageDrafts('p1');
 keepDraft('p1', 'c1', 'Mine', []);
 // Another tab, where the next person signed in and wrote: the browser's drafts are theirs.
 const theirs = JSON.stringify({ person: 'p2', drafts: { c1: { text: 'Theirs', files: [] } } });
 localStorage.setItem('gtmworks:unsent', theirs);
 expect(readDraft('p1', 'c1')).toBeNull();
 keepDraft('p1', 'c1', '', []);
 expect(kept()).toBe(theirs);
 // The next person's own page reads them, and a page that opens for the first again claims the browser as it did.
 pageDrafts('p2');
 expect(readDraft('p2', 'c1')?.text).toBe('Theirs');
 pageDrafts('p1');
 expect(JSON.parse(kept() ?? '{}')).toEqual({ person: 'p1', drafts: {} });
});

test('a send refused after another person signed in writes nothing over their draft', async () => {
 let refuse: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { refuse = done; }));
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Mine{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await leave();
 // The next person's box opens, and the browser's drafts are theirs.
 readDraft('p2', 'c9');
 keepDraft('p2', 'c9', 'Theirs', []);
 // The refusal and what it writes settle inside act, before the store is read.
 await act(async () => { refuse('conversationFailed'); await Promise.resolve(); });
 await expect.poll(kept).toContain('Theirs');
 expect(kept()).not.toContain('Mine');
});

test('a send refused after another person opened an empty box writes nothing, and their words are kept', async () => {
 let refuse: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(done => { refuse = done; }));
 const screen = await box({ place: 'c1', send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Mine{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await leave();
 // The next person opens a box with nothing kept yet: the browser's drafts are theirs from now on.
 const next = await box({ place: 'c2', person: 'p2' });
 await act(async () => { refuse('conversationFailed'); await Promise.resolve(); });
 expect(kept() ?? '').not.toContain('Mine');
 await userEvent.type(next.getByRole('textbox', { name: 'Message' }), 'Theirs');
 await expect.poll(kept).toContain('Theirs');
 expect(JSON.parse(kept() ?? '{}').person).toBe('p2');
});

test('another person on the same browser sees none of it, and the first person’s draft is gone', async () => {
 keepDraft('p1', 'c1', 'Private words', ['brief.png']);
 await keepDraftFiles('p1', 'c1', [image('brief.png')]);
 const screen = await box({ place: 'c1', person: 'p2' });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByText('Restored your unsent message')).not.toBeInTheDocument();
 expect(kept() ?? '').not.toContain('Private words');
 await leave();
 const first = await box({ place: 'c1', person: 'p1' });
 await expect.element(first.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(await (await import('@/lib/unsent-draft')).readDraftFiles('p1', 'c1')).toEqual([]);
});

test('a box with no place keeps nothing', async () => {
 const screen = await box({});
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello');
 expect(kept()).toBeNull();
});

test('with browser storage blocked nothing is kept and the box still writes and sends', async () => {
 const blocked = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
 const local = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
 const database = Object.getOwnPropertyDescriptor(window, 'indexedDB')!;
 Object.defineProperty(window, 'localStorage', { configurable: true, get: blocked });
 Object.defineProperty(window, 'indexedDB', { configurable: true, get: blocked });
 try {
  const send = vi.fn<Send>(async () => null);
  let screen = await box({ place: 'c1', send });
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello');
  await picked([image('cover.png')]);
  await expect.element(screen.getByText('cover.png')).toBeVisible();
  await leave();
  screen = await box({ place: 'c1', send });
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
  await expect.element(screen.getByText('Restored your unsent message')).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Sent anyway{Enter}');
  await expect.poll(() => send.mock.calls.length).toBe(1);
 } finally {
  Object.defineProperty(window, 'localStorage', local);
  Object.defineProperty(window, 'indexedDB', database);
 }
});

test('a Team chat box keeps its words the same way, by its own place', async () => {
 let screen = await box({ place: 'team-chat:co-1:a1', attach: false });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'For the whole team');
 await leave();
 screen = await box({ place: 'team-chat:co-1:a2', attach: false });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await leave();
 screen = await box({ place: 'team-chat:co-1:a1', attach: false });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('For the whole team');
 await expect.element(screen.getByText('Restored your unsent message')).toBeVisible();
});

// #4176: the page closes or reloads while the message is on its way, before any answer: the request is cut off, so the
// message may never have reached the server. It comes back in the box, whole, under the key it went with.
test('a message on its way as the page closes comes back with its file and key, saying it may have gone; an answered one does not', async () => {
 const sent: { text: string, key: string, files: string[] }[] = [];
 let answer = (failure: string | null) => { void failure; };
 const send: Send = (text, key, files) => { sent.push({ text, key, files: files.map(file => file.name) }); return new Promise(done => { answer = done; }); };
 let screen = await box({ place: 'c1', send, draws: true });
 await picked([image('résumé.png')]);
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Read this one');
 // Nothing on its way: leaving asks nothing.
 expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => sent.length).toBe(1);
 expect(drafts()).toEqual({});
 // The files are still going out: the browser asks before it leaves.
 expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
 window.dispatchEvent(new Event('pagehide'));
 await leave();
 screen = await box({ place: 'c1', send, draws: true });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Read this one');
 await expect.poll(() => lines(screen)).toContain('Maybe sent as the page closed.');
 expect(lines(screen)).not.toContain('Restored your unsent message');
 await expect.poll(() => screen.container.querySelector('.file-chip')?.textContent).toContain('résumé.png');
 await userEvent.click(screen.getByRole('textbox', { name: 'Message' }));
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1]).toEqual({ text: 'Read this one', key: sent[0].key, files: ['résumé.png'] });
 // Answered, it is gone for good: the page closing after keeps nothing.
 await act(async () => { answer(null); });
 expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
 window.dispatchEvent(new Event('pagehide'));
 expect(drafts()).toEqual({});
 await leave();
 screen = await box({ place: 'c1', send, draws: true });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(lines(screen)).toBe('');
});

test('a command a chat is opened with waits for the unsent message, sets it aside, and gives it back once sent or with Undo', async () => {
 const said: string[] = []; const send: Send = async text => { said.push(text); return null; };
 const opened = async (say: string) => {
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?say=${say}`);
  const Chat = () => { const handle = useRef<MessageBoxHandle>(null); useSaidCommand(command => handle.current?.start(command)); return <MessageBox ref={handle} placeholder="Write" draft="c1" send={send}/>; };
  const screen = await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p1' }}><Chat/></ComposerPlaceProvider></div>); drawn.push(screen);
  return screen;
 };
 const plain = await box({ place: 'c1' });
 await userEvent.type(plain.getByRole('textbox', { name: 'Message' }), 'A long message for the Agent');
 await leave();
 let screen = await opened('refine'); const field = () => screen.getByRole('textbox', { name: 'Message' });
 await expect.element(field()).toHaveValue('/refine');
 await expect.poll(() => lines(screen)).toContain('Your unsent message comes back once this is sent.');
 await screen.getByRole('button', { name: 'Undo' }).click();
 await expect.element(field()).toHaveValue('A long message for the Agent');
 await leave();
 screen = await opened('refine');
 await expect.element(field()).toHaveValue('/refine');
 // Left or reloaded before it is sent: both are still there.
 await leave(); screen = await box({ place: 'c1', send });
 await expect.element(field()).toHaveValue('/refine');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(field()).toHaveValue('A long message for the Agent');
 expect(said).toEqual(['/refine']);
 expect(lines(screen)).toBe('');
});

// #1490: a command the Role may not run comes back as it was typed; one the Engine answers with words puts them in the box.
for (const [what, answer, left] of [['the Role may not run', { blocked: 'Managers and Administrators can run it.', name: '/refine' }, '/refine'], ['answers with words for the box', { fill: 'Words from the command' }, 'Words from the command']] as const) {
 test(`the unsent message waits on behind a command that ${what}, also after the chat is left`, async () => {
  keepDraft('p1', 'c1', '/refine', [], undefined, 'A long message for the Agent');
  const answers: unknown[] = [answer, null];
  const send = (async () => answers.shift() ?? null) as unknown as Send;
  let screen = await box({ place: 'c1', send }); const field = () => screen.getByRole('textbox', { name: 'Message' });
  await expect.element(field()).toHaveValue('/refine');
  await screen.getByRole('button', { name: 'Send' }).click();
  await expect.element(field()).toHaveValue(left);
  await expect.poll(() => lines(screen)).toContain('Your unsent message comes back once this is sent.');
  await leave(); screen = await box({ place: 'c1', send });
  await expect.element(field()).toHaveValue(left);
  await screen.getByRole('button', { name: 'Send' }).click();
  await expect.element(field()).toHaveValue('A long message for the Agent');
 });
}
