import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { act, createRef, StrictMode, useState, type ComponentProps, type Ref } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent, type Locator } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { MessageBox, postMessage, type MessageBoxHandle } from '@/app/conversation-composer';
import { CallableAgentsProvider, ComposerPlaceProvider, type CallableAgent } from '@/app/composer-place';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { askComposerFocus } from '@/lib/composer-focus';
import { agentRenamed, agentsRead } from '@/app/agent-renames';
import { keepDraft, readDraft } from '@/lib/unsent-draft';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); agentsRead(['a1','a2','a3']); });
type Send = (text: string, sendKey: string, files: File[]) => Promise<string | null>;
// What the Engine's profile list holds as each Agent's description, the About the list shows under a name (#2104).
const engineAbouts = { a1: 'General', a2: 'Runs Meta ads', a3: 'الكتابة' };
// `administrator`: the composer is in a Company whose Administrator writes, the only one offered Commands (#1202).
const box = ({ administrator, ...props }: { send: Send, attach?: boolean, anyFile?: boolean, stop?: { label: string, run: () => Promise<string | null> }, ref?: Ref<MessageBoxHandle>, seen?: CallableAgent[], administrator?: boolean, mention?: ComponentProps<typeof MessageBox>['mention'] }) =>
 render(<><AgentAboutsValue abouts={engineAbouts}><CallableAgentsProvider agents={props.seen ?? []}><ComposerPlaceProvider place={administrator === undefined ? null : { company: 'co-1', owner: administrator }}><MessageBox placeholder="Write" {...props}/></ComposerPlaceProvider></CallableAgentsProvider></AgentAboutsValue></>);

// #154, the "@" and "/" suggestion list (design-reference: tokenAtCaret, updatePop, mentionMenu, the composer's keys).
const agents: CallableAgent[] = [{ id: 'a1', connection_id: 'c1', name: 'Lead' }, { id: 'a2', connection_id: 'c2', name: 'Reach', status: 'working' }];
const list = (screen: Awaited<ReturnType<typeof box>>) => screen.getByRole('listbox', { name: 'Suggestions' });
const marked = (field: HTMLTextAreaElement) => document.getElementById(field.getAttribute('aria-activedescendant') ?? '')?.textContent;

test('Enter sends the typed text once and empties the box; Shift+Enter adds a line', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'first line{Shift>}{Enter}{/Shift}second line');
 expect(send).not.toHaveBeenCalled();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toBe('first line\nsecond line');
 await expect.element(message).toHaveValue('');
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('a failed send keeps the text, shows why, and a retry reuses the same send key', async () => {
 const send = vi.fn<Send>().mockResolvedValueOnce('conversationFailed').mockResolvedValueOnce(null);
 const screen = await box({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});

// The search box's Ask (#1476) puts its words only in an empty box: a message that failed stays, and Try again still
// sends it under its first send key.
test('words asked for while a failed message waits leave it and its send key as they were', async () => {
 const send = vi.fn<Send>().mockResolvedValueOnce('conversationFailed').mockResolvedValueOnce(null);
 const screen = await box({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 act(() => askComposerFocus('', 'plan the launch'));
 await expect.element(message).toHaveFocus();
 await expect.element(message).toHaveValue('hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});

// #5155: what is brought to the box (a Routine's result) goes in as a paste of it would: words in an empty box, else a file.
test('words brought to be pasted go in an empty box as words, and beside words or when long as a file', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send, attach: true, anyFile: true });
 const message = screen.getByRole('textbox', { name: 'Message' });
 act(() => askComposerFocus('', '', null, 'From your Routine:\n\n> 22 leads\n\n'));
 await expect.element(message).toHaveValue('From your Routine:\n\n> 22 leads\n\n');
 await expect.element(message).toHaveFocus();
 await userEvent.keyboard('Why?{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toBe('From your Routine:\n\n> 22 leads\n\nWhy?');
 await expect.element(message).toHaveValue('');
 await userEvent.type(message, 'my own words');
 act(() => askComposerFocus('', '', null, '> 23 leads'));
 await expect.element(screen.getByRole('button', { name: /^Preview .*Pasted content/ })).toBeVisible();
 await expect.element(message).toHaveValue('my own words');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(await send.mock.calls[1][2][0].text()).toBe('> 23 leads');
 await expect.element(message).toHaveValue('');
 act(() => askComposerFocus('', '', null, 'x'.repeat(3001)));
 await expect.element(screen.getByRole('button', { name: /^Preview .*Pasted content/ })).toBeVisible();
 await expect.element(message).toHaveValue('');
});

test('a new text gets a new send key', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'one{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await userEvent.type(message, 'one{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][1]).not.toBe(send.mock.calls[0][1]);
});

test('a double click while sending runs one send', async () => {
 let finish: (failure: string | null) => void = () => {};
 const send = vi.fn<Send>(() => new Promise(resolve => { finish = resolve; }));
 const screen = await box({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'once');
 await screen.getByRole('button', { name: 'Send' }).dblClick();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('aria-busy', 'true');
 finish(null);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(send).toHaveBeenCalledTimes(1);
});

test('while the Agent works an empty box offers stop, and typed text still sends', async () => {
 const send = vi.fn<Send>(async () => null);
 const run = vi.fn(async () => null);
 const screen = await box({ send, stop: { label: 'Stop', run } });
 await screen.getByRole('button', { name: 'Stop' }).click();
 expect(run).toHaveBeenCalledTimes(1);
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'next');
 await expect.element(screen.getByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(1);
});

test('a sentence put in the box shows there, focused; dictation says Soon', async () => {
 const handle = createRef<MessageBoxHandle>();
 const screen = await box({ send: async () => null, ref: handle });
 await act(() => handle.current?.insert('Make an Agent'));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Make an Agent');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await expect.element(screen.getByRole('button', { name: 'Voice dictation · Soon' })).toHaveAttribute('aria-disabled', 'true');
});

test('text typed into the server-drawn box before the page hydrates is kept, and Send sends it', async () => {
 const send = vi.fn<Send>(async () => null);
 const page = <><MessageBox placeholder="Write" send={send}/></>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 host.querySelector('textarea')!.value = 'typed early';
 const root = await act(async () => hydrateRoot(host, page));
 try {
  const sendButton = host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
  await expect.poll(() => sendButton.disabled).toBe(false);
  expect(host.querySelector('textarea')!.value).toBe('typed early');
  await act(async () => sendButton.click());
  await expect.poll(() => send.mock.calls.length).toBe(1);
  expect(send.mock.calls[0][0]).toBe('typed early');
 } finally { act(() => root.unmount()); host.remove(); }
});

// #1417: an Enter pressed before the page hydrates on text too large to send is refused as a press after it is, and the
// box keeps every word; the line names the words' own limit (#1585, lib/message-length.mjs), which such text is past long
// before the request's. The host is not drawn, so the browser lays out no 10 MB line.
test('an early Enter on text too large to send says why and keeps the text in the box', async () => {
 const send = vi.fn<Send>(async () => null);
 const page = <><MessageBox placeholder="Write" send={send}/></>;
 const host = document.body.appendChild(document.createElement('div'));
 host.style.display = 'none';
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 const typed = 'a'.repeat(10_000_001);
 field.value = typed; field.setAttribute('data-early-send', typed);
 const root = await act(async () => hydrateRoot(host, page));
 try {
  await expect.poll(() => host.querySelector('[role="alert"]')?.textContent).toContain('Over 20,000 characters.');
  expect(host.querySelector('textarea')!.value.length).toBe(typed.length);
  expect(send).not.toHaveBeenCalled();
 } finally { act(() => root.unmount()); host.remove(); }
});

// #1417: words changed after an early Enter leave it nothing to send; the box keeps what it holds, and nothing is sent.
test('an early Enter whose words were changed before the page hydrates sends nothing and keeps the box', async () => {
 const send = vi.fn<Send>(async () => null);
 const page = <><MessageBox placeholder="Write" send={send}/></>;
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const field = host.querySelector('textarea')!;
 field.value = 'Book the hall'; field.setAttribute('data-early-send', 'Book the venue');
 const root = await act(async () => hydrateRoot(host, page));
 try {
  const sendButton = host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
  await expect.poll(() => sendButton.disabled).toBe(false);
  expect(host.querySelector('textarea')!.value).toBe('Book the hall');
  expect(send).not.toHaveBeenCalled();
 } finally { act(() => root.unmount()); host.remove(); }
});

test('when the server cannot reach the agent engine the box keeps the text and says the message was not sent', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'conversationHermesFailed' }, { status: 502 })));
 const screen = await box({ send: (message, sendKey) => postMessage({ company: 'co-1', conversation: 'cv-1', message, sendKey }) });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Are you there?');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Not sent: the agent engine didn’t answer. Your message is still in the box. The install owner can start it from the server. Try again');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Are you there?');
});

// #877: a message the Engine could not take stays in the box, says why, and Try again sends it once more under the same
// send key, so a Run the Engine did start is replayed rather than started twice; a refusal of gtmworks's own offers none.
test('a send the Engine had no room for stays in the box, not sent, and Try again sends it once with the same key', async () => {
 const sent: string[] = [];
 let answer = (): Response => Response.json({ error: 'conversationEngineBusy' }, { status: 503 });
 vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)).sendKey); return answer(); }));
 const screen = await box({ send: (message, sendKey) => postMessage({ company: 'co-1', conversation: 'cv-1', message, sendKey }) });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hold on');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Not sent: the agent engine is at its limit of replies. Your message is still in the box. Try again');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Hold on');
 answer = () => Response.json({ conversation: 'cv-1', run: 'run-1', engine: true });
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
 expect(sent).toHaveLength(2);
 expect(sent[1]).toBe(sent[0]);
});

test('a refusal of gtmworks\'s own leaves the text in the box with no Try again', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'conversationNotAllowed' }, { status: 403 })));
 const screen = await box({ send: (message, sendKey) => postMessage({ company: 'co-1', conversation: 'cv-1', message, sendKey }) });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Your role cannot start or write in a conversation.');
 await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Hello');
});

test('a double press sends one message', async () => {
 let calls = 0;
 const screen = await box({ send: async () => { calls++; await new Promise(resolve => setTimeout(resolve, 200)); return null; } });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Once');
 await screen.getByRole('button', { name: 'Send' }).dblClick();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(calls).toBe(1);
});

test('on a phone the send arrow is the reference\'s 28px circle, and a tap anywhere in the 44px square around it lands on it', async () => {
 await page.viewport(390, 900);
 const screen = await render(<div className="gw"><div className="composer-area"><><MessageBox placeholder="Write" send={async () => null}/></></div></div>);
 const arrow = screen.getByRole('button', { name: 'Send' }).element();
 const circle = arrow.getBoundingClientRect();
 expect([circle.width, circle.height]).toEqual([28, 28]);
 const [x, y] = [circle.left + circle.width / 2, circle.top + circle.height / 2];
 const misses = [[-21, -21], [0, -21], [21, -21], [-21, 0], [21, 0], [-21, 21], [0, 21], [21, 21]].filter(([dx, dy]) => !document.elementFromPoint(x + dx, y + dy)?.closest('button')?.isSameNode(arrow));
 expect(misses, 'taps inside the 44px square that miss the send arrow').toEqual([]);
});

// The button's transform while a person holds it down: the mouse pressed at its centre, its transitions run to their end.
const held = async (button: Element) => {
 const box = button.getBoundingClientRect();
 const at = { x: box.left + box.width / 2, y: box.top + box.height / 2, button: 'left', clickCount: 1 } as const;
 await cdp().send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
 try {
  button.getAnimations().forEach(animation => animation.finish());
  return getComputedStyle(button).transform;
 } finally { await cdp().send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at }); }
};
const fades = 'background-color 0.12s cubic-bezier(0.16, 1, 0.3, 1), transform 0.12s cubic-bezier(0.16, 1, 0.3, 1)';
const gwBox = (props: Parameters<typeof box>[0]) => render(<div className="gw"><div className="composer-area"><><MessageBox placeholder="Write" {...props}/></></div></div>);

test('the send arrow fades its colour and size over 120ms and gives to 94% while held, but not while the box is empty', async () => {
 const screen = await gwBox({ send: vi.fn<Send>(async () => null) });
 const arrow = screen.getByRole('button', { name: 'Send' });
 expect(getComputedStyle(arrow.element()).transition).toBe(fades);
 expect(await held(arrow.element())).toBe('none');
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello');
 await expect.element(arrow).toBeEnabled();
 expect(getComputedStyle(arrow.element()).transition).toBe(fades);
 expect(await held(arrow.element())).toBe('matrix(0.94, 0, 0, 0.94, 0, 0)');
});

// #129: the composer's border darkens over 120ms on ease-out as its field takes the focus (design-reference: .composer).
test('the composer fades its border over 120ms on ease-out, and darkens it while its field has the focus', async () => {
 const screen = await gwBox({ send: vi.fn<Send>(async () => null) });
 const composer = document.querySelector('.gw .composer')!;
 expect(getComputedStyle(composer).transition).toBe('border-color 0.12s cubic-bezier(0.16, 1, 0.3, 1)');
 const resting = getComputedStyle(composer).borderTopColor;
 await screen.getByRole('textbox', { name: 'Message' }).click();
 composer.getAnimations().forEach(animation => animation.finish());
 expect(getComputedStyle(composer).borderTopColor).not.toBe(resting);
});

test('the stop square fades and gives to 94% while held, as the send arrow does', async () => {
 const screen = await gwBox({ send: async () => null, stop: { label: 'Stop', run: vi.fn(async () => null) } });
 const stop = screen.getByRole('button', { name: 'Stop' }).element();
 expect(getComputedStyle(stop).transition).toBe(fades);
 expect(await held(stop)).toBe('matrix(0.94, 0, 0, 0.94, 0, 0)');
});

// #155: images go with a message. The "+" menu's "Attach a file" opens the picker; each chosen image is a chip above
// the field with a cross that takes it off and gives the focus back; Send is on with a file and no text; and a file the
// Agent cannot read is refused with one line under the box and never becomes a chip.
const image = (name: string) => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], name, { type: 'image/png' });
const picked = async (files: File[]) => {
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 const carried = new DataTransfer();
 files.forEach(file => carried.items.add(file));
 await act(async () => { input.files = carried.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
};
const menu = async (screen: Awaited<ReturnType<typeof box>>) => {
 await screen.getByRole('button', { name: /^More:/ }).click();
 return screen.getByRole('menuitem', { name: 'Attach a file' });
};

test('the "+" menu attaches a file: two images become chips, one cross takes one off, and Send is on with no text', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 const attach = await menu(screen);
 await expect.element(attach).toBeVisible();
 // The picker is the reference's one hidden input (#file-input), for image kinds only.
 const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
 expect(input.accept).toBe('image/png,image/jpeg,image/gif,image/webp');
 expect(input.multiple).toBe(true);
 const opening = vi.spyOn(HTMLInputElement.prototype, 'click');
 await attach.click();
 expect(opening).toHaveBeenCalledTimes(1);
 opening.mockRestore();
 await picked([image('cover.png'), image('logo.png')]);
 await expect.element(screen.getByText('cover.png')).toBeVisible();
 await expect.element(screen.getByText('logo.png')).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
 await screen.getByRole('button', { name: 'Remove logo.png' }).click();
 await expect.element(screen.getByText('logo.png')).not.toBeInTheDocument();
 await expect.element(screen.getByText('cover.png')).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toBe('');
 expect(send.mock.calls[0][2].map(file => file.name)).toEqual(['cover.png']);
 await expect.element(screen.getByText('cover.png')).not.toBeInTheDocument();
});

// #1327: each attached image is a small thumbnail of itself, read in the browser from the picked file, and pressing it
// opens the image large in the preview dialog before sending; closing gives the keyboard back to the thumbnail and leaves
// the text and the other images as they were. Nothing is sent or uploaded on the way.
test('an attached image is a thumbnail of itself that opens large, and closing it gives the composer back untouched', async () => {
 const fetching = vi.fn(); vi.stubGlobal('fetch', fetching);
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'which one?');
 await picked([image('cover.png'), image('logo.png')]);
 const thumb = screen.getByRole('button', { name: 'Preview cover.png' });
 await expect.element(thumb).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Preview logo.png' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Remove cover.png' })).toBeVisible();
 expect(thumb.element().querySelector('img')?.src).toMatch(/^blob:/);
 await thumb.click();
 const dialog = screen.getByRole('dialog', { name: 'cover.png' });
 await expect.element(dialog).toBeVisible();
 expect(dialog.element().querySelector('img')?.src).toMatch(/^blob:/);
 await dialog.getByRole('button', { name: 'Close' }).click();
 await expect.element(dialog).not.toBeInTheDocument();
 await expect.element(thumb).toHaveFocus();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('which one?');
 await expect.element(screen.getByRole('button', { name: 'Preview logo.png' })).toBeVisible();
 // Escape closes it too, with the keyboard back on the thumbnail it opened from.
 await screen.getByRole('button', { name: 'Preview logo.png' }).click();
 await expect.element(screen.getByRole('dialog', { name: 'logo.png' })).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Preview logo.png' })).toHaveFocus();
 expect(send).not.toHaveBeenCalled();
 expect(fetching).not.toHaveBeenCalled();
 // The image read for the thumbnail is let go once it is taken off.
 const revoking = vi.spyOn(URL, 'revokeObjectURL');
 await screen.getByRole('button', { name: 'Remove cover.png' }).click();
 await expect.element(screen.getByRole('button', { name: 'Preview cover.png' })).not.toBeInTheDocument();
 expect(revoking).toHaveBeenCalled();
});

test('a file the Agent cannot read is refused before anything is added, and the line says why', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send });
 await picked([new File(['a page'], 'brief.pdf', { type: 'application/pdf' })]);
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The agent can’t read that file. Attach a PNG, JPEG, GIF or WebP image.');
 await expect.element(screen.getByText('brief.pdf')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
});

// #1586: a 0-byte image (a photo still downloading from a phone's cloud library, or a cut download) is empty, not large.
test('an empty image is refused as empty, not as too large: no chip is added and the typed words stay', async () => {
 const screen = await box({ send: async () => null });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'This is a photo of the bookings');
 await picked([new File([], 'empty.png', { type: 'image/png' })]);
 await expect.element(screen.getByRole('alert')).toHaveTextContent('A file is empty. If it is still downloading, wait, then pick it again.');
 await expect.element(screen.getByText('empty.png')).not.toBeInTheDocument();
 await expect.element(field).toHaveValue('This is a photo of the bookings');
});

test('"@" at the start or after a space offers the Agents this Member sees, with each face, name and the line under it, and narrows with every letter', async () => {
 const screen = await box({ send: async () => null, seen: agents });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(field).toHaveAttribute('aria-expanded', 'false');
 await expect.element(field).not.toHaveAttribute('aria-activedescendant');
 await userEvent.type(field, '@');
 await expect.element(list(screen)).toBeVisible();
 await expect.element(field).toHaveAttribute('aria-expanded', 'true');
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['LeadGeneral', 'ReachWorking · Runs Meta ads']);
 const markedOption = field.element().getAttribute('aria-activedescendant');
 expect(document.getElementById(markedOption!)?.getAttribute('aria-selected')).toBe('true');
 expect(document.getElementById(markedOption!)?.textContent).toBe('LeadGeneral');
 await userEvent.type(field, 're');
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['ReachWorking · Runs Meta ads']);
 await userEvent.type(field, ' ');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await expect.element(field).toHaveAttribute('aria-expanded', 'false');
});

// #3173: a name saved at Settings' own address shows in the "@" list at once.
test('a name saved in this tab shows in the "@" list at once', async () => {
 const screen = await box({ send: async () => null, seen: agents });
 const field = screen.getByRole('textbox', { name: 'Message' });
 agentRenamed('a2', 'Docs Desk');
 await userEvent.type(field, '@Docs');
 await expect.element(list(screen)).toBeVisible();
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['Docs DeskWorking · Runs Meta ads']);
 await userEvent.clear(field);
 await userEvent.type(field, '@Reach');
 await expect.element(list(screen)).not.toBeInTheDocument();
});

test('"@" inside a word opens nothing, and an Arabic name narrows the list', async () => {
 const screen = await box({ send: async () => null, seen: [...agents, { id: 'a3', connection_id: 'c3', name: 'محتوى' }] });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'omar@example');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await userEvent.clear(field);
 await userEvent.type(field, '@م');
 await expect.element(list(screen)).toBeVisible();
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['محتوىالكتابة']);
 // The same name typed with another last letter, as people write it.
 await userEvent.clear(field);
 await userEvent.type(field, '@محتوي');
 await expect.element(list(screen)).toBeVisible();
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['محتوىالكتابة']);
});

test('"/" offers an Administrator the Commands, narrowed by what follows it', async () => {
 const screen = await box({ send: async () => null, seen: agents, administrator: true });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '/a');
 await expect.element(list(screen)).toBeVisible();
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['Make a new agent/agent']);
 await userEvent.type(field, 'zz');
 await expect.element(list(screen)).not.toBeInTheDocument();
});

// #159, the Commands (design-reference: CMDS): "/agent" alone since #1097, whose job commands named an Agent made from a
// ready-made role, which no Agent has now.
const commandsOf = (screen: Awaited<ReturnType<typeof box>>) => screen.getByRole('option').elements().map(option => option.textContent);

test('"/" offers an Administrator /agent alone, whatever Agents they see, and picks it with one space after', async () => {
 const screen = await box({ send: async () => null, seen: [{ id: 'r1', connection_id: 'd1', name: 'Reach' }, { id: 'r5', connection_id: 'd5', name: 'Lead' }], administrator: true });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '/');
 await expect.element(list(screen)).toBeVisible();
 expect(commandsOf(screen)).toEqual(['Make a new agent/agent']);
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('/agent ');
});

// Only an Administrator adds an Agent (decision 0074, point 8): Lead makes none for a Manager or a Contributor and keeps
// no request, so "/" offers them nothing, and nothing where the composer knows no Company (#1202).
for (const administrator of [false, undefined]) test(`"/" opens nothing ${administrator === false ? 'for a Member who is not an Administrator' : 'outside a Company'}`, async () => {
 const screen = await box({ send: async () => null, seen: agents, administrator });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '/');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await userEvent.type(field, 'agent');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await expect.element(field).toHaveAttribute('aria-expanded', 'false');
});

test('Arrow Down and Up move the marked entry and wrap, Enter picks it with one space after, and Enter does not send while the list is open', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await box({ send, seen: agents });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'hello @');
 const area = field.element() as HTMLTextAreaElement;
 expect(marked(area)).toBe('LeadGeneral');
 await userEvent.keyboard('{ArrowDown}'); await expect.poll(() => marked(area)).toBe('ReachWorking · Runs Meta ads');
 await userEvent.keyboard('{ArrowDown}'); await expect.poll(() => marked(area)).toBe('LeadGeneral');
 await userEvent.keyboard('{ArrowUp}'); await expect.poll(() => marked(area)).toBe('ReachWorking · Runs Meta ads');
 await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('hello @Reach ');
 expect(send).not.toHaveBeenCalled();
 await expect.element(list(screen)).not.toBeInTheDocument();
 await expect.element(field).toHaveAttribute('aria-expanded', 'false');
 await expect.element(field).toHaveFocus();
 expect([area.selectionStart, area.selectionEnd]).toEqual([13, 13]);
});

test('Tab picks the marked entry too, Escape closes the list and keeps the text', async () => {
 const screen = await box({ send: async () => null, seen: agents, administrator: true });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '/a');
 await userEvent.keyboard('{Tab}');
 await expect.element(field).toHaveValue('/agent ');
 await userEvent.type(field, 'hi @Re');
 await expect.element(list(screen)).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.element(field).toHaveValue('/agent hi @Re');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await expect.element(field).toHaveFocus();
});

test('opening the list closes the "+" menu, and opening the "+" menu closes the list', async () => {
 const screen = await box({ send: async () => null, seen: agents });
 const field = screen.getByRole('textbox', { name: 'Message' });
 const plus = screen.getByRole('button', { name: 'More: attach, call someone' });
 await userEvent.type(field, '@');
 await expect.element(list(screen)).toBeVisible();
 await plus.click();
 await expect.element(list(screen)).not.toBeInTheDocument();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'true');
 await expect.element(screen.getByRole('menu', { name: 'More' })).toBeVisible();
 await plus.click();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');
 await field.click();
 await userEvent.keyboard(' @');
 await expect.element(list(screen)).toBeVisible();
 await expect.element(plus).toHaveAttribute('aria-expanded', 'false');
});

// #3238: a new chat's "@" says the word names no Agent, and a word a ready-made role answers to offers that role's card
// in the gallery's own words (`@meta`, `@ads` for "Meta ads manager"), which a pick opens.
test('"@" that names no Agent says so, and a ready-made role it names is offered and opens its card', async () => {
 const send = vi.fn<Send>(async () => null);
 const open = vi.fn();
 const screen = await box({ send, seen: agents, mention: { ready: [{ id: 'meta', name: 'Meta ads manager', words: 'Meta ads manager Reach' }, { id: 'hook', name: 'Ad critic', words: 'Ad critic Hook' }], open } });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '@zzz');
 await expect.element(list(screen)).toBeVisible();
 await expect.element(list(screen).getByText('No agent named “zzz”')).toBeVisible();
 expect(screen.getByRole('option').elements()).toEqual([]);
 await userEvent.keyboard('{Escape}');
 await expect.element(list(screen)).not.toBeInTheDocument();
 await userEvent.clear(field);
 await userEvent.type(field, '@ads');
 await expect.element(list(screen).getByText('No agent named “ads”')).toBeVisible();
 expect(screen.getByRole('option').elements().map(option => option.textContent)).toEqual(['Meta ads manager']);
 expect(screen.getByRole('listbox').element().querySelector('.menu__label')?.textContent).toBe('Add a ready-made one');
 await userEvent.keyboard('{Enter}');
 expect(open).toHaveBeenCalledWith('meta');
 await expect.element(field).toHaveValue('@ads');
});

// #160: voice dictation. The browser records, the Engine turns one recording into text for the Agent's own profile, and
// the words go in where the caret was (design-reference: the mic press and click, Escape, the cross, 60 seconds, send,
// the waveform, the dot and clock, insertAtCaret). A fake microphone and a fake recorder stand in for the device, and the
// clock is fake, so a 400 ms hold and a 60 second recording are instant.
type DataEvent = { data?: Blob };
class FakeRecorder {
 static made: FakeRecorder[] = [];
 static held: FakeRecorder[] = [];
 static deferStop = false;
 state = 'inactive'; mimeType: string; ondataavailable: (event: DataEvent) => void = () => {}; onstop: () => void = () => {};
 constructor(public stream: unknown, options?: { mimeType?: string }) { this.mimeType = options?.mimeType ?? 'audio/webm'; FakeRecorder.made.push(this); }
 start() { this.state = 'recording'; }
 stop() {
  if (this.state === 'inactive') return;
  this.state = 'inactive';
  this.ondataavailable({ data: new Blob(['voice sample'], { type: this.mimeType }) });
  if (FakeRecorder.deferStop) FakeRecorder.held.push(this); else this.onstop();
 }
 release() { this.onstop(); }
}
const mic = (deny = false) => {
 FakeRecorder.made = []; FakeRecorder.held = []; FakeRecorder.deferStop = false;
 const track = { stop: vi.fn() };
 const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
 const getUserMedia = vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockImplementation(deny ? async () => { throw new Error('denied'); } : async () => stream as unknown as MediaStream);
 vi.stubGlobal('MediaRecorder', FakeRecorder);
 return { getUserMedia, track };
};
type DictationReply = { text?: string, state?: string, language?: string | null, limit?: number, deferred?: boolean, owner?: boolean, slug?: string };
const dictate = (reply: DictationReply = {}) => {
 const calls: { url: string, body: Record<string, unknown> }[] = [];
 let finish: (value: Response) => void = () => {};
 const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (init?.method !== 'POST') return Response.json({ ...(reply.language === null ? {} : { language: reply.language ?? 'en' }), ...(reply.limit === undefined ? {} : { limit: reply.limit }) });
  calls.push({ url, body: JSON.parse(String(init.body)) });
  if (reply.deferred) return new Promise<Response>(resolve => { finish = resolve; });
  return Response.json(reply.state ? { state: reply.state, ...(reply.owner === undefined ? {} : { owner: reply.owner, slug: reply.slug }) } : { text: reply.text ?? '' });
 });
 vi.stubGlobal('fetch', fetchMock);
 return { calls, finish: (value: Response) => finish(value), fetchMock };
};
const voice = { company: 'co-1', agent: 'ag-1' };
// The browser reads a recording into a data URL in its own time, outside the fake clock (blob.arrayBuffer). A held read
// waits until the test lets it go, as a read on a loaded machine can still be going when "Writing" shows: a test that
// answers the Engine before it was asked then fails every time instead of now and then (#528).
const heldRead = () => {
 const read = Blob.prototype.arrayBuffer; let unblock: () => void = () => {};
 const held = new Promise<void>(resolve => { unblock = resolve; });
 vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(async function (this: Blob) { await held; return read.call(this); });
 return { release: () => act(async () => { unblock(); }) };
};
const voiced = (props: Parameters<typeof box>[0]) => render(<><MessageBox placeholder="Write" voice={voice} {...props} /></>);
const pointer = (element: Element, type: string) => act(async () => { element.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1 })); });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
// A hold: pressed, longer than 400 ms, then released, which finishes the recording and keeps its words.
const hold = async (element: Element) => {
 await pointer(element, 'pointerdown'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await pointer(element, 'pointerup'); await flush();
};
const field = (screen: { container: HTMLElement }) => screen.container.querySelector('textarea')!;
const boxOf = (screen: Awaited<ReturnType<typeof voiced>>) => screen.container.querySelector<HTMLButtonElement>('.composer__mic')!;

// #3985: the mic and the cross never take the focus from the field, and the field keeps it, out of sight, while it
// records, so a phone's keyboard does not close and open again; what is typed meanwhile is not kept.
test('pressing the mic leaves the focus in the field through the recording, and typing meanwhile is not kept (#3985)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'kept words' });
 const screen = await render(<div className="gw"><MessageBox placeholder="Write" voice={voice} send={async () => null} /></div>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'Plan');
 const button = screen.container.querySelector<HTMLButtonElement>('.composer__mic')!;
 const pressed = (type: string) => { const event = new (type === 'mousedown' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, button: 0 }); button.dispatchEvent(event); return event.defaultPrevented; };
 let down = false;
 await act(async () => { down = pressed('pointerdown'); });
 expect(down, 'the mic\'s pointerdown keeps the focus where it was').toBe(true);
 expect(pressed('mousedown'), 'the mic\'s mousedown keeps the focus where it was').toBe(true);
 await flush(); await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 expect(FakeRecorder.made[0].state).toBe('recording');
 expect(document.activeElement, 'the field keeps the focus while the waveform shows').toBe(field(screen));
 expect(getComputedStyle(field(screen)).display).not.toBe('none');
 const cross = screen.getByRole('button', { name: 'Cancel recording' }).element();
 const crossDown = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }); cross.dispatchEvent(crossDown);
 expect(crossDown.defaultPrevented, 'the cross keeps the focus where it was').toBe(true);
 // A key typed into the hidden field while it records is not kept.
 await act(async () => { field(screen).setRangeText('x', 4, 4, 'end'); field(screen).dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' })); });
 await pointer(button, 'pointerup'); await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 await expect.element(message).toHaveValue('Plan kept words');
 expect(document.activeElement).toBe(field(screen));
});

// #3985: a press from outside the box never gives the field the focus, so a phone's closed keyboard stays closed.
test('a mic press with the focus outside the box leaves the field unfocused when the words land (#3985)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'quiet words' });
 const screen = await voiced({ send: async () => null });
 const message = screen.getByRole('textbox', { name: 'Message' });
 (document.activeElement as HTMLElement | null)?.blur?.();
 expect(document.activeElement).toBe(document.body);
 await hold(boxOf(screen));
 await expect.poll(() => engine.calls.length).toBe(1);
 await expect.element(message).toHaveValue('quiet words');
 await act(async () => { await vi.advanceTimersByTimeAsync(10); });
 expect(document.activeElement).toBe(document.body);
});

test('holding the microphone longer than 400 ms records until release and keeps the words at the caret', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'hello from the Engine' });
 const send = vi.fn<Send>(async () => null); const screen = await voiced({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'Plan the launch');
 const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush();
 expect(FakeRecorder.made[0].state).toBe('recording');
 await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await expect.element(screen.getByText('Listening · English · release when done')).toBeVisible();
 const bars = () => Array.from(screen.container.querySelectorAll<HTMLElement>('.wave__bar')).map(bar => bar.style.transform);
 expect(bars()).toHaveLength(28);
 const moving = bars();
 await act(async () => { await vi.advanceTimersByTimeAsync(140); });
 expect(bars()).not.toEqual(moving);
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toHaveAttribute('aria-pressed', 'true');
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toHaveAttribute('title', 'Finish recording · Ctrl+Shift+Space');
 await expect.element(screen.getByRole('button', { name: 'Cancel recording' })).toBeVisible();
 expect(screen.container.querySelector('.rec-dot')).not.toBeNull();
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:00');
 // The recording came from the microphone and went to the Engine as one audio data URL.
 await pointer(button, 'pointerup'); await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 expect(engine.calls[0].url).toBe('/api/dictation');
 expect(engine.calls[0].body).toMatchObject({ company: 'co-1', agent: 'ag-1', mimeType: 'audio/webm' });
 expect(String(engine.calls[0].body.dataUrl)).toMatch(/^data:audio\/webm;base64,/);
 await expect.element(message).toHaveValue('Plan the launch hello from the Engine');
 await expect.element(message).toHaveFocus();
 expect(send).not.toHaveBeenCalled();
});

test('a quick click starts and a second click finishes; Escape and the cross cancel and insert nothing', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'never used' });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 // A click is a short press: it records in click mode, with its own hint.
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await expect.element(screen.getByText('Listening · English · click when done, Esc to cancel')).toBeVisible();
 expect(screen.container.querySelector('.rec-dot')).not.toBeNull();
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:01');
 await pointer(button, 'pointerdown'); await pointer(button, 'pointerup'); await flush();
 // Escape cancels: the recording is dropped, the field comes back and nothing is sent.
 await pointer(button, 'pointerdown'); await flush();
 act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await flush();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(engine.calls).toEqual([]);
 // The cross cancels the same way. A person reaches it with the microphone released, so the recording is a click's; and
 // however long the real click on the cross takes (it once took 523 ms on a loaded runner, past the 400 ms hold), its own
 // release ends no hold and sends nothing.
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await expect.element(screen.getByRole('button', { name: 'Cancel recording' })).toBeVisible();
 vi.setSystemTime(Date.now() + 500);
 await screen.getByRole('button', { name: 'Cancel recording' }).click(); await flush();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(engine.calls).toEqual([]);
});

test('a permission that resolves after its session was cancelled starts no recorder and leaves the session that replaced it alone', async () => {
 vi.useFakeTimers();
 FakeRecorder.made = [];
 const lateTrack = { stop: vi.fn() }; const nextTrack = { stop: vi.fn() };
 const lateStream = { getTracks: () => [lateTrack], getAudioTracks: () => [lateTrack] };
 const nextStream = { getTracks: () => [nextTrack], getAudioTracks: () => [nextTrack] };
 let allow: (stream: MediaStream) => void = () => {};
 vi.spyOn(navigator.mediaDevices, 'getUserMedia')
  .mockImplementationOnce(() => new Promise<MediaStream>(resolve => { allow = resolve; }))
  .mockImplementationOnce(async () => nextStream as unknown as MediaStream);
 vi.stubGlobal('MediaRecorder', FakeRecorder);
 const engine = dictate({ text: 'the second session' });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 // A asks for the microphone and is cancelled while the browser still asks.
 await pointer(button, 'pointerdown'); await flush();
 act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await flush();
 // B starts and gets its stream.
 await pointer(button, 'pointerdown'); await flush();
 expect(FakeRecorder.made).toHaveLength(1);
 // A's permission resolves late: its tracks are let go and B keeps recording.
 await act(async () => { allow(lateStream as unknown as MediaStream); await Promise.resolve(); await Promise.resolve(); });
 expect(lateTrack.stop).toHaveBeenCalled();
 expect(FakeRecorder.made).toHaveLength(1);
 await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await pointer(button, 'pointerup'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 expect(nextTrack.stop, 'the recording that ended is the one that stops its microphone').toHaveBeenCalled();
 // The recording is read into a data URL by the browser before it is sent, which the fake clock does not drive (#414).
 await expect.poll(() => engine.calls.length).toBe(1);
 expect(engine.calls[0].body).toMatchObject({ company: 'co-1', agent: 'ag-1', mimeType: 'audio/webm' });
});

test('a recording is sent for the Agent it started on, and an answer that arrives after the Agent changed inserts nothing', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true }); const reading = heldRead();
 let switchTarget: () => void = () => {};
 function Switcher() {
  const [target, setTarget] = useState(voice);
  switchTarget = () => setTarget({ company: 'co-1', agent: 'ag-2' });
  return <><MessageBox placeholder="Write" voice={target} send={async () => null}/></>;
 }
 const screen = await render(<Switcher/>);
 await hold(boxOf(screen));
 expect(engine.calls, 'the Engine is asked only once the browser has read the recording').toHaveLength(0);
 await reading.release();
 await expect.poll(() => engine.calls.length).toBe(1);
 expect(engine.calls[0].body).toMatchObject({ company: 'co-1', agent: 'ag-1' });
 await act(async () => { switchTarget(); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Writing what you said…');
 await act(async () => { engine.finish(Response.json({ text: 'words for the other agent' })); });
 // Nothing went in once the answer was read: "Writing" ends only after it (#528).
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
});

test('an answer that arrives after the Agent changed and changed back inserts nothing', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true }); const reading = heldRead();
 let switchTarget: (agent: string) => void = () => {};
 function Switcher() {
  const [target, setTarget] = useState(voice);
  switchTarget = (agent: string) => setTarget({ company: 'co-1', agent });
  return <><MessageBox placeholder="Write" voice={target} send={async () => null}/></>;
 }
 const screen = await render(<Switcher/>);
 await hold(boxOf(screen));
 expect(engine.calls, 'the Engine is asked only once the browser has read the recording').toHaveLength(0);
 await reading.release();
 await expect.poll(() => engine.calls.length).toBe(1);
 expect(engine.calls[0].body).toMatchObject({ company: 'co-1', agent: 'ag-1' });
 // A → B → A: the box is back on A, but A's first recording was already replaced.
 await act(async () => { switchTarget('ag-2'); });
 await act(async () => { switchTarget('ag-1'); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Writing what you said…');
 await act(async () => { engine.finish(Response.json({ text: 'words from before the switch' })); });
 // Nothing went in once the answer was read: "Writing" ends only after it (#528).
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
});

test('a recording started before the old recorder stops stops only its own microphone', async () => {
 vi.useFakeTimers();
 FakeRecorder.made = []; FakeRecorder.held = []; FakeRecorder.deferStop = true;
 const firstTrack = { stop: vi.fn() }; const secondTrack = { stop: vi.fn() };
 const firstStream = { getTracks: () => [firstTrack], getAudioTracks: () => [firstTrack] };
 const secondStream = { getTracks: () => [secondTrack], getAudioTracks: () => [secondTrack] };
 let asked = 0;
 vi.spyOn(navigator.mediaDevices, 'getUserMedia')
  .mockImplementation(async () => (++asked === 1 ? firstStream : secondStream) as unknown as MediaStream);
 vi.stubGlobal('MediaRecorder', FakeRecorder);
 const engine = dictate({ text: 'the first recording' });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 // A records and is finished; its onstop waits.
 await pointer(button, 'pointerdown'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await pointer(button, 'pointerup'); await flush();
 expect(FakeRecorder.held).toHaveLength(1);
 expect(firstTrack.stop, 'the first recording still holds the microphone').not.toHaveBeenCalled();
 // B starts before A's onstop.
 await pointer(button, 'pointerdown'); await flush();
 expect(FakeRecorder.made).toHaveLength(2);
 // A's own onstop lets A's microphone go, and leaves B recording.
 await act(async () => { FakeRecorder.held[0].release(); await Promise.resolve(); await Promise.resolve(); });
 expect(firstTrack.stop, 'the old session stops its own microphone').toHaveBeenCalled();
 expect(secondTrack.stop, 'the new session keeps recording').not.toHaveBeenCalled();
 expect(engine.calls, 'the old recording is not sent').toEqual([]);
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toHaveAttribute('aria-pressed', 'true');
});

test('changing the Agent while recording cancels it, sending nothing and inserting nothing', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'never inserted' });
 let switchTarget: () => void = () => {};
 function Switcher() {
  const [target, setTarget] = useState(voice);
  switchTarget = () => setTarget({ company: 'co-1', agent: 'ag-2' });
  return <><MessageBox placeholder="Write" voice={target} send={async () => null}/></>;
 }
 const screen = await render(<Switcher/>); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await act(async () => { switchTarget(); }); await flush();
 await expect.element(screen.getByRole('button', { name: 'Voice dictation' })).toBeVisible();
 await pointer(button, 'pointerup'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 expect(engine.calls).toEqual([]);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
});

test('under React Strict Mode the microphone still records and puts its words in, after the effect runs twice', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'strict mode words' });
 const screen = await render(<StrictMode><><MessageBox placeholder="Write" voice={voice} send={async () => null}/></></StrictMode>);
 await hold(boxOf(screen));
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('strict mode words');
});

test('with no listening language read the dictation hint leaves it and its separator out (#160)', async () => {
 vi.useFakeTimers(); mic(); dictate({ language: null });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await expect.element(screen.getByText('Listening · click when done, Esc to cancel')).toBeVisible();
 expect(screen.container.querySelector('.wave__hint')?.textContent).not.toContain('· ·');
});

test('recording stops by itself at the Engine\'s 120 seconds when the profile names no limit, and keeps the words', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'the long thought' });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(119_000); });
 expect(engine.calls).toHaveLength(0);
 await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('the long thought');
 await expect.element(screen.getByRole('button', { name: 'Voice dictation' })).toBeVisible();
});

// #1481: the longest recording is the Agent profile's own `voice.max_recording_seconds`, read with the language.
test('recording stops by itself at the profile\'s own longest recording (#1481)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'a short thought', limit: 30 });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(29_000); });
 expect(engine.calls).toHaveLength(0);
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:29');
 await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('a short thought');
});

// #1481: Ctrl+Shift+Space starts dictation in the box that holds the focus and stops it, keeping the words.
const shortcut = (target: EventTarget = document.activeElement ?? document.body, init: KeyboardEventInit = {}) => act(async () => {
 target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...init }));
});
test('the shortcut starts dictation in the focused box and stops it; the words land at the caret as with the mic (#1481)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'said by the shortcut' });
 const send = vi.fn<Send>(async () => null); const screen = await voiced({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'Plan the launch'); field(screen).setSelectionRange(4, 4);
 await shortcut(field(screen)); await flush();
 expect(FakeRecorder.made[0].state).toBe('recording');
 await expect.element(screen.getByText('Listening · English · Ctrl+Shift+Space to finish')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toHaveAttribute('aria-pressed', 'true');
 // A key held down repeats: the repeats neither stop nor start anything.
 await shortcut(document.body, { repeat: true }); await flush();
 expect(FakeRecorder.made[0].state).toBe('recording');
 // The field is hidden while it records, so the second press comes from wherever the focus is now.
 await shortcut(document.body); await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 expect(engine.calls[0].body).toMatchObject({ company: 'co-1', agent: 'ag-1' });
 await expect.element(message).toHaveValue('Plan said by the shortcut the launch');
 await expect.element(message).toHaveFocus();
 expect(send).not.toHaveBeenCalled();
});

test('the shortcut leaves a box without the focus alone, and Escape cancels what it started (#1481)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'never used' });
 const screen = await render(<><MessageBox placeholder="Write" voice={voice} send={async () => null} /><MessageBox placeholder="Other" voice={voice} send={async () => null} /><input aria-label="Elsewhere" /></>);
 const [first, second] = Array.from(screen.container.querySelectorAll('textarea'));
 // Focus on something that is no box: two boxes are on the page, so neither is picked.
 screen.container.querySelector<HTMLInputElement>('input[aria-label="Elsewhere"]')!.focus();
 await shortcut(); await flush();
 expect(FakeRecorder.made).toHaveLength(0);
 second.focus(); await shortcut(second); await flush();
 expect(FakeRecorder.made).toHaveLength(1);
 expect(screen.container.querySelectorAll('.composer.is-rec')).toHaveLength(1);
 expect(screen.container.querySelectorAll('.composer')[1].classList.contains('is-rec')).toBe(true);
 await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); }); await flush();
 expect(screen.container.querySelectorAll('.composer.is-rec')).toHaveLength(0);
 expect(engine.calls).toHaveLength(0);
 expect(first.value).toBe('');
});

test('the last ten seconds count down in amber and are spoken once (#1481)', async () => {
 vi.useFakeTimers(); mic(); dictate({ text: 'nearly done', limit: 30 });
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush(); await pointer(button, 'pointerup'); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(19_000); });
 expect(screen.container.querySelector('.composer__rec')?.classList.contains('is-near')).toBe(false);
 expect(screen.container.querySelector('[role="status"]')).toBeNull();
 await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
 expect(screen.container.querySelector('.composer__rec')?.classList.contains('is-near')).toBe(true);
 expect(screen.container.querySelector('.wave__hint')?.textContent).toBe('Listening · English · 9s left · stops at 0:30');
 expect(screen.container.querySelector('[role="status"]')?.textContent).toBe('10 seconds left');
});

test('the shortcut pressed outside the one box starts it, and pressed in another box while one records only finishes that one (#1481)', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'from the thread' });
 const alone = await render(<><button type="button">In the thread</button><MessageBox placeholder="Write" voice={voice} send={async () => null} /></>);
 alone.container.querySelector<HTMLButtonElement>('button')!.focus();
 await shortcut(); await flush();
 expect(alone.container.querySelector('.composer.is-rec')).not.toBeNull();
 const title = alone.container.querySelector('.composer__mic')!.getAttribute('title');
 expect(title).toBe('Finish recording · Ctrl+Shift+Space');
 await shortcut(); await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => engine.calls.length).toBe(1);
 await alone.unmount();
 const two = await render(<><MessageBox placeholder="Write" voice={voice} send={async () => null} /><MessageBox placeholder="Other" voice={voice} send={async () => null} /></>);
 const [first, second] = Array.from(two.container.querySelectorAll('textarea'));
 second.focus(); await shortcut(second); await flush();
 expect(two.container.querySelectorAll('.composer')[1].classList.contains('is-rec')).toBe(true);
 first.focus(); await shortcut(first); await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 expect(two.container.querySelectorAll('.composer.is-rec')).toHaveLength(0);
 await expect.poll(() => engine.calls.length).toBe(2);
 expect(FakeRecorder.made).toHaveLength(2);
});

// #1481 (review): Settings drawn over the Conversation marks it inert; its box is then no box the shortcut starts from outside.
test('the shortcut pressed in a dialog never starts the box the dialog covers (#1481)', async () => {
 vi.useFakeTimers(); mic(); dictate({ text: 'never inserted' });
 const screen = await render(<><div data-workspace="" inert><MessageBox placeholder="Write" voice={voice} send={async () => null} /></div><div role="dialog"><button type="button">In Settings</button></div></>);
 screen.container.querySelector<HTMLButtonElement>('[role="dialog"] button')!.focus();
 await shortcut(); await flush();
 expect(FakeRecorder.made, 'the box behind the dialog does not record').toHaveLength(0);
 expect(screen.container.querySelector('.composer.is-rec')).toBeNull();
 // The dialog closed: the Conversation is no longer inert, and the one box starts again.
 screen.container.querySelector('[data-workspace]')!.removeAttribute('inert');
 await shortcut(); await flush();
 expect(FakeRecorder.made).toHaveLength(1);
});

// #1481 (review): each recording keeps the longest its own read answered; an older read that answers late changes nothing.
test('an older read that answers late never shortens a newer recording (#1481)', async () => {
 vi.useFakeTimers(); mic();
 const reads: ((answer: Response) => void)[] = [];
 vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => init?.method === 'POST' ? Promise.resolve(Response.json({ text: '' })) : new Promise<Response>(resolve => { reads.push(resolve); })));
 const screen = await voiced({ send: async () => null });
 await shortcut(field(screen)); await flush();
 await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); }); await flush();
 await shortcut(document.body); await flush();
 expect(reads).toHaveLength(2);
 await act(async () => { reads[1](Response.json({ language: 'en', limit: 600 })); }); await flush();
 await act(async () => { reads[0](Response.json({ language: 'en', limit: 15 })); }); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
 expect(FakeRecorder.made[1].state).toBe('recording');
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:20');
});

test('a mic that cannot be used draws no shortcut tip (#1481)', async () => {
 vi.useFakeTimers(); mic(); dictate({ state: 'unavailable' });
 const screen = await voiced({ send: async () => null });
 expect(screen.container.querySelector('.mtip')).not.toBeNull();
 await hold(boxOf(screen));
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.poll(() => boxOf(screen).getAttribute('aria-disabled')).toBe('true');
 expect(screen.container.querySelector('.mtip')).toBeNull();
 expect(boxOf(screen).hasAttribute('aria-describedby')).toBe(false);
});

test('the mic\'s tip shows while it is pointed at, and never on a phone, where there is no shortcut to name (#1481)', async () => {
 mic(); dictate();
 const screen = await voiced({ send: async () => null });
 const button = boxOf(screen);
 const tip = () => getComputedStyle(screen.container.querySelector('.mtip')!).display;
 // The composer's styles are the shell's, so they need its root around them.
 screen.container.classList.add('gw');
 onTestFinished(async () => { await userEvent.unhover(button); await page.viewport(1280, 720); });
 await page.viewport(1280, 720); await userEvent.unhover(button);
 await expect.poll(tip).toBe('none');
 await userEvent.hover(button);
 await expect.poll(tip).toBe('block');
 // A tap on a phone leaves the mic pointed at, as this does.
 await userEvent.unhover(button); await page.viewport(390, 844); await userEvent.hover(button);
 await expect.poll(() => button.matches(':hover')).toBe(true);
 expect(tip()).toBe('none');
});

test('the mic\'s tip names the shortcut, tied to the mic for a screen reader, in English and in Arabic (#1481)', async () => {
 for (const [words, keys] of [['Hold, or click once', '· Esc cancels']] as const) {
  mic(); dictate();
  const screen = await voiced({ send: async () => null });
  const button = boxOf(screen);
  const tip = screen.container.querySelector<HTMLElement>(`#${CSS.escape(button.getAttribute('aria-describedby')!)}`)!;
  expect(tip.getAttribute('role')).toBe('tooltip');
  expect(tip.querySelector('.mtip__d')?.textContent).toBe(words);
  expect(Array.from(tip.querySelectorAll('kbd')).map(key => key.textContent)).toEqual(['Ctrl', 'Shift', 'Space']);
  expect(tip.querySelector('.mtip__k > span:last-child')?.textContent).toBe(keys);
  expect(button.getAttribute('title')).toContain('Ctrl+Shift+Space');
  await screen.unmount();
 }
});

test('the waveform stands still with reduced motion', async () => {
 vi.useFakeTimers(); mic();
 vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await pointer(button, 'pointerdown'); await flush();
 const bars = () => Array.from(screen.container.querySelectorAll<HTMLElement>('.wave__bar')).map(bar => bar.style.transform);
 const still = bars();
 expect(still).toHaveLength(28);
 await act(async () => { await vi.advanceTimersByTimeAsync(700); });
 expect(bars()).toEqual(still);
});

test('a finished recording writes "Writing what you said…" then puts the words in at the caret, with a space before them, and focuses the field', async () => {
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true }); const reading = heldRead();
 const screen = await voiced({ send: async () => null });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'Plan the launch'); field(screen).setSelectionRange(4, 4);
 await hold(boxOf(screen));
 await expect.element(message).toHaveAttribute('placeholder', 'Writing what you said…');
 expect(engine.calls, 'the Engine is asked only once the browser has read the recording').toHaveLength(0);
 await reading.release();
 // "Writing" shows before the browser has read the recording; the Engine is answered only once it was asked (#414, #528).
 await expect.poll(() => engine.calls.length).toBe(1);
 await act(async () => { engine.finish(Response.json({ text: 'hello world' })); });
 await expect.element(message).toHaveValue('Plan hello world the launch');
 await expect.element(message).toHaveFocus();
 expect(field(screen).selectionStart).toBe(16);
});

// #3194: the clock and the wave start once the microphone is open, not at the press: until the browser hands it over the
// bar says it is opening the microphone, and a stop in that window says nothing was heard instead of dropping the words.
test('the clock waits for the microphone, and a stop before it opens says nothing was heard (#3194)', async () => {
 vi.useFakeTimers(); FakeRecorder.made = []; vi.stubGlobal('MediaRecorder', FakeRecorder);
 const track = { stop: vi.fn() };
 let allow: (stream: MediaStream) => void = () => {};
 vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockImplementation(() => new Promise<MediaStream>(resolve => { allow = resolve; }));
 const engine = dictate({ text: 'never asked' });
 const screen = await voiced({ send: async () => null });
 await userEvent.click(screen.getByRole('textbox', { name: 'Message' }));
 await shortcut(field(screen)); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
 expect(screen.container.querySelector('.composer__rec')?.textContent, 'no clock counts before the microphone is open').toBe('0:00');
 await expect.element(screen.getByText('Opening the microphone…')).toBeVisible();
 // Stopped before the browser answered: no words, and the person is told so.
 await shortcut(document.body); await flush();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Nothing was heard. Try again.');
 await act(async () => { allow({ getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream); await Promise.resolve(); await Promise.resolve(); });
 expect(track.stop).toHaveBeenCalled();
 expect(FakeRecorder.made).toHaveLength(0);
 expect(engine.calls).toEqual([]);
});

test('once the microphone opens the clock counts from 0:00 and the bar listens (#3194)', async () => {
 vi.useFakeTimers(); FakeRecorder.made = []; vi.stubGlobal('MediaRecorder', FakeRecorder);
 const track = { stop: vi.fn() };
 let allow: (stream: MediaStream) => void = () => {};
 vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockImplementation(() => new Promise<MediaStream>(resolve => { allow = resolve; }));
 dictate({ text: 'said once open' });
 const screen = await voiced({ send: async () => null });
 await userEvent.click(screen.getByRole('textbox', { name: 'Message' }));
 await shortcut(field(screen)); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
 await act(async () => { allow({ getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream); await Promise.resolve(); await Promise.resolve(); });
 expect(FakeRecorder.made[0].state).toBe('recording');
 await expect.element(screen.getByText('Listening · English · Ctrl+Shift+Space to finish')).toBeVisible();
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:00');
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(screen.container.querySelector('.composer__rec')?.textContent).toBe('0:01');
});

test('silence inserts nothing and restores the placeholder', async () => {
 vi.useFakeTimers(); mic(); dictate({ text: '   ' });
 const screen = await voiced({ send: async () => null });
 await hold(boxOf(screen));
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write');
});

test('a refused microphone leaves the typed text untouched and says so under the composer', async () => {
 vi.useFakeTimers(); mic(true); dictate();
 const screen = await voiced({ send: async () => null });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'still here');
 await pointer(boxOf(screen), 'pointerdown'); await flush();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Allow the microphone in the browser, then try again.');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('still here');
 expect(screen.container.querySelector('.composer')?.classList.contains('is-rec')).toBe(false);
});

test('an Engine with no speech-to-text provider leaves the text untouched, says which piece is missing and quiets the microphone', async () => {
 vi.useFakeTimers(); mic(); dictate({ state: 'unavailable' });
 const screen = await voiced({ send: async () => null });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'still here');
 await hold(boxOf(screen));
 await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Voice dictation is unavailable: the Engine has no speech-to-text provider. An Administrator can choose one in Settings.');
 await expect.element(screen.getByRole('button', { name: 'Voice dictation is unavailable: the Engine has no speech-to-text provider.' })).toHaveAttribute('aria-disabled', 'true');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('still here');
});

// #430: with no provider set, an Owner is linked to the Company's speech-to-text setting and anyone else is told the
// Owner chooses it.
for (const [owner, line, link] of [
 [true, 'Voice dictation is unavailable: the Engine has no speech-to-text provider. Choose a speech-to-text provider in Settings.', 'Choose a speech-to-text provider in Settings.'],
 [false, 'Voice dictation is unavailable: the Engine has no speech-to-text provider. An Administrator can choose one in Settings.', null],
] as const) {
 test(`with no provider the line ${link ? 'links an Owner to the setting' : 'tells a Member the Owner sets it'}`, async () => {
  vi.useFakeTimers(); mic(); dictate({ state: 'unavailable', owner, slug: 'acme' });
  const screen = await voiced({ send: async () => null });
  await hold(boxOf(screen));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); await Promise.resolve(); });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(line);
  const anchor = screen.container.querySelector('[role="alert"] a');
  if (link) {
   expect(anchor?.textContent).toBe(link);
   expect(anchor?.getAttribute('href')).toBe('/c/acme/settings?section=models#md-stt');
  } else expect(anchor).toBeNull();
 });
}

test('sending a message while recording ends the recording and sends the typed text with what was said', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Send this now');
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'please' });
 await pointer(boxOf(screen), 'pointerdown'); await flush();
 await screen.getByRole('button', { name: 'Stop and send' }).click(); await flush();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(engine.calls).toHaveLength(1);
 expect(send.mock.calls[0][0]).toBe('Send this now please');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByRole('button', { name: 'Voice dictation' })).toBeVisible();
});

// #5084: a Team chat's box sends whom its words mention as the dictation leaves them, not as they were before it.
test('words said inside a picked name let that mention go, and the one after them is sent with the message', async () => {
 const send = vi.fn<Send>(async () => null); const readers = [{ person: '00000000-0000-4000-8000-000000000001', name: 'Laila', shown: 'Laila' }, { person: '00000000-0000-4000-8000-000000000002', name: 'Karim', shown: 'Karim' }];
 const screen = await voiced({ send, teamAgent: 'Mona', members: { read: async () => readers } } as Parameters<typeof voiced>[0]);
 const option = () => document.querySelectorAll('[role="option"]').length;
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), '@lai'); await expect.poll(option).toBe(1); await userEvent.keyboard('{Enter}');
 await userEvent.keyboard('@kar'); await expect.poll(option).toBe(1); await userEvent.keyboard('{Enter}'); expect(field(screen).value).toBe('@Laila @Karim ');
 field(screen).setSelectionRange(3, 3);
 vi.useFakeTimers(); mic(); dictate({ text: 'check' });
 await pointer(boxOf(screen), 'pointerdown'); await flush();
 await screen.getByRole('button', { name: 'Stop and send' }).click(); await flush();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toContain('@La checkila @Karim'); expect(send.mock.calls[0][0]).toContain(readers[1].person); expect(send.mock.calls[0][0]).not.toContain(readers[0].person);
});

// #3558: Send pressed while the words of a finished dictation are still being written waits for them, and the message goes
// once, its files and its words together (a live Member's five images once went without the brief they had dictated).
test('Send pressed while a dictation is being written waits for its words and sends them with the attached file', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 await picked([image('trainer.png')]);
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true });
 await hold(boxOf(screen));
 await expect.poll(() => engine.calls.length).toBe(1);
 await screen.getByRole('button', { name: 'Send' }).click(); await flush();
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(send, 'nothing goes while the words are still on their way').not.toHaveBeenCalled();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('aria-busy', 'true');
 await act(async () => { engine.finish(Response.json({ text: 'X' })); });
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toBe('X');
 expect(send.mock.calls[0][2].map(file => file.name)).toEqual(['trainer.png']);
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(send).toHaveBeenCalledTimes(1);
});

test('Send pressed while a dictation is being written sends nothing when the dictation fails, and the line says why', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 await picked([image('trainer.png')]);
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true });
 await hold(boxOf(screen));
 await expect.poll(() => engine.calls.length).toBe(1);
 await screen.getByRole('button', { name: 'Send' }).click(); await flush();
 await act(async () => { engine.finish(Response.json({ state: 'failed' }, { status: 502 })); });
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(send).not.toHaveBeenCalled();
 await expect.element(screen.getByText('trainer.png')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
});

// #5357: a recording made while the Engine restarts is not lost. It is kept in the page until it is text: Try again sends
// the same one, and one the Engine never received goes again by itself for up to three minutes.
type Answer = { text: string } | { state: string, again?: boolean, status: number };
const away: Answer = { state: 'unreachable', again: true, status: 503 };
// Answers each POST with the next of `answers`, the last one from then on; `held` answers when the test says.
const answering = (...answers: (Answer | 'held')[]) => {
 const sent: string[] = []; const waiting: ((answer: Answer) => void)[] = [];
 const reply = (answer: Answer) => 'text' in answer ? Response.json(answer) : Response.json({ state: answer.state, again: answer.again }, { status: answer.status });
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method !== 'POST') return Response.json({ language: 'en' });
  const answer = answers[Math.min(sent.length, answers.length - 1)];
  sent.push(JSON.parse(String(init.body)).dataUrl);
  return answer === 'held' ? new Promise<Response>(resolve => { waiting.push(one => resolve(reply(one))); }) : reply(answer);
 }));
 return { sent, answer: (one: Answer) => act(async () => { waiting.shift()!(one); }) };
};
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
// Presses a button of the page with the keyboard while a recording waits for its next try (#5871). A locator's `click` moves
// the fake clock on by the real time it takes, so on a loaded machine a click of two seconds sent the recording again, and
// the button it was to press went as the words came. The keyboard leaves the clock where it is.
const press = async (button: Locator) => {
 await expect.element(button).toBeVisible();
 (button.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
};
const notText = 'The recording did not become text.';
const isAway = 'The agent engine isn’t answering right now. Your recording is kept, and becomes text once it is back.';
const noAnswer = 'The agent engine didn’t answer. Your recording is kept.';

for (const [answer, line] of [[{ state: 'failed', status: 502 }, notText], [{ state: 'unreachable', again: false, status: 503 }, noAnswer]] as [Answer, string][])
 test(`Try again after "${line}" sends the same recording, and its words join what was typed meanwhile (#5357)`, async () => {
  vi.useFakeTimers(); const { getUserMedia } = mic(); const engine = answering(answer, { text: 'three shops' });
  const screen = await voiced({ send: async () => null }); const message = screen.getByRole('textbox', { name: 'Message' });
  await hold(boxOf(screen));
  await expect.element(screen.getByRole('alert')).toMatchTextContent(line);
  await later(200_000);
  expect(engine.sent, 'it may have been heard, so it is not sent again by itself').toHaveLength(1);
  await userEvent.type(message, 'Plan:');
  // By the keyboard: the button goes as it is pressed, and the field has the focus.
  const again = screen.getByRole('button', { name: 'Try again' }).element() as HTMLButtonElement;
  const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }); again.dispatchEvent(down);
  expect(down.defaultPrevented, 'a press leaves the focus in the field').toBe(true);
  again.focus(); await userEvent.keyboard('{Enter}');
  await expect.element(message).toHaveValue('Plan: three shops');
  await later(10);
  expect(document.activeElement).toBe(field(screen));
  expect(engine.sent).toHaveLength(2);
  expect(engine.sent[1]).toBe(engine.sent[0]);
  expect(getUserMedia, 'no second microphone session').toHaveBeenCalledTimes(1);
  expect(screen.container.querySelector('.composer-error')).toBeNull();
 });

test('a recording the Engine never received becomes text by itself once it is back, and a Send pressed meanwhile waits for it (#5357)', async () => {
 const send = vi.fn<Send>(async () => null);
 vi.useFakeTimers(); mic(); const engine = answering(away, away, { text: 'three shops' });
 const screen = await voiced({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Plan:');
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(isAway);
 expect(screen.getByRole('button', { name: 'Try again' }).query()).toBeNull();
 await press(screen.getByRole('button', { name: 'Send' })); await flush();
 await later(2000); await expect.poll(() => engine.sent.length).toBe(2);
 await later(0); expect(send).not.toHaveBeenCalled();
 await expect.poll(async () => { await later(1000); return send.mock.calls.length; }).toBe(1);
 expect(send.mock.calls[0][0]).toBe('Plan: three shops');
 expect(new Set(engine.sent).size).toBe(1);
 expect(engine.sent).toHaveLength(3);
});

test('the tries stop after three minutes and leave Try again, and nothing is sent (#5357)', async () => {
 const send = vi.fn<Send>(async () => null);
 vi.useFakeTimers(); mic(); const engine = answering(away);
 const screen = await voiced({ send });
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(isAway);
 await screen.getByRole('button', { name: 'Send' }).query()?.dispatchEvent(new MouseEvent('click', { bubbles: true })); await flush();
 const from = Date.now();
 await expect.poll(async () => { await later(1000); return screen.getByRole('button', { name: 'Try again' }).query() !== null; }, { timeout: 15_000, interval: 1 }).toBe(true);
 expect(Date.now() - from).toBeLessThanOrEqual(185_000);
 await expect.element(screen.getByRole('alert')).toMatchTextContent(noAnswer);
 const tries = engine.sent.length; expect(tries).toBeGreaterThan(5); expect(tries).toBeLessThan(12);
 await later(300_000);
 expect(engine.sent).toHaveLength(tries);
 expect(send).not.toHaveBeenCalled();
});

test('Discard lets a kept recording go, and nothing is sent again (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering(away, { text: 'never used' });
 const screen = await voiced({ send: async () => null });
 await hold(boxOf(screen));
 await press(screen.getByRole('button', { name: 'Discard recording' }));
 await later(200_000);
 expect(engine.sent).toHaveLength(1);
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write');
});

// The loaded machine, every time: for longer than the two seconds before the next try, a cover keeps a click off the button.
test('Discard lets a kept recording go on a machine slower than the wait before its next try (#5871)', async () => {
 const cover = document.createElement('div'); cover.style.cssText = 'position:fixed;inset:0;z-index:9999';
 const uncover = window.setTimeout(() => cover.remove(), 2500);
 onTestFinished(() => { clearTimeout(uncover); cover.remove(); });
 vi.useFakeTimers(); mic(); const engine = answering(away, { text: 'never used' });
 const screen = await voiced({ send: async () => null });
 await hold(boxOf(screen));
 document.body.append(cover);
 await press(screen.getByRole('button', { name: 'Discard recording' }));
 await later(200_000);
 expect(engine.sent).toHaveLength(1);
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
});

test('a new recording drops the kept one, and its late answer never enters the box (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering({ state: 'failed', status: 502 }, 'held', { text: 'said again' });
 const screen = await voiced({ send: async () => null }); const message = screen.getByRole('textbox', { name: 'Message' });
 await hold(boxOf(screen));
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => engine.sent.length).toBe(2);
 await hold(boxOf(screen));
 await expect.element(message).toHaveValue('said again');
 await engine.answer({ text: 'too late' }); await later(200_000);
 await expect.element(message).toHaveValue('said again');
 expect(engine.sent).toHaveLength(3);
});

// A box at a place of its own, whose draft and kept recording wait there while another is open.
const placed = (place: string) => <ComposerPlaceProvider key={place} place={{ company: 'co-1', owner: false, person: 'p-5357' }}><MessageBox placeholder="Write" voice={voice} draft={place} send={async () => null} /></ComposerPlaceProvider>;
test('a kept recording is still there when the person comes back to its box, and goes nowhere meanwhile (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering({ state: 'failed', status: 502 }, away, { text: 'three shops' });
 const screen = await render(placed('one'));
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(notText);
 await screen.rerender(placed('two'));
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 await screen.rerender(placed('one'));
 await press(screen.getByRole('button', { name: 'Try again' }));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(isAway);
 await screen.rerender(placed('two')); await later(60_000);
 expect(engine.sent, 'nothing goes while its box is closed').toHaveLength(2);
 await screen.rerender(placed('one'));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('three shops');
 expect(new Set(engine.sent).size).toBe(1);
});

test('coming back after the three minutes sends nothing by itself and leaves Try again (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering(away);
 const screen = await render(placed('late'));
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(isAway);
 await screen.rerender(placed('two')); await later(200_000);
 await screen.rerender(placed('late'));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(noAnswer);
 await expect.element(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
 await later(60_000);
 expect(engine.sent).toHaveLength(1);
});

test('a try that fails after its box was closed and opened again shows in the open box (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering('held', { text: 'three shops' });
 const screen = await render(placed('handed'));
 await hold(boxOf(screen)); await expect.poll(() => engine.sent.length).toBe(1);
 await screen.rerender(placed('two')); await screen.rerender(placed('handed'));
 await engine.answer({ state: 'failed', status: 502 });
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('three shops');
});

test('a new recording in the reopened box drops the one still on its way from the closed box (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering({ state: 'failed', status: 502 }, 'held', { text: 'said again' });
 const screen = await render(placed('replaced')); const message = screen.getByRole('textbox', { name: 'Message' });
 await hold(boxOf(screen));
 await screen.getByRole('button', { name: 'Try again' }).click(); await expect.poll(() => engine.sent.length).toBe(2);
 await screen.rerender(placed('two')); await screen.rerender(placed('replaced'));
 await hold(boxOf(screen));
 await expect.element(message).toHaveValue('said again');
 await engine.answer({ state: 'unreachable', again: true, status: 503 }); await later(10);
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 await screen.rerender(placed('two')); await screen.rerender(placed('replaced')); await later(200_000);
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 expect(engine.sent).toHaveLength(3);
});

test('words that land after their box closed leave the Tasks put into its draft there (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering('held');
 const screen = await render(placed('carrying'));
 await hold(boxOf(screen)); await expect.poll(() => engine.sent.length).toBe(1);
 await screen.rerender(placed('two'));
 const carries = [{ board: { id: 'board-1', name: 'Launch' } }] as unknown as BoardCarried[];
 keepDraft('p-5357', 'carrying', 'Plan:', [], undefined, undefined, [], [], undefined, carries);
 await engine.answer({ text: 'three shops' });
 await expect.poll(() => readDraft('p-5357', 'carrying')?.text).toBe('Plan:\nthree shops');
 expect(readDraft('p-5357', 'carrying')?.carries).toEqual(carries);
});

test('changing the Agent drops the kept recording, and its late answer never enters the box (#5357)', async () => {
 vi.useFakeTimers(); mic(); const engine = answering(away, 'held');
 const drawn = (agent: string) => <><MessageBox placeholder="Write" voice={{ company: 'co-1', agent }} send={async () => null} /></>;
 const screen = await render(drawn('ag-1')); const message = screen.getByRole('textbox', { name: 'Message' });
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(isAway);
 await later(2000); await expect.poll(() => engine.sent.length).toBe(2);
 await screen.rerender(drawn('ag-2')); await screen.rerender(drawn('ag-1'));
 expect(screen.container.querySelector('.composer-error')).toBeNull();
 await engine.answer({ text: 'too late' }); await later(200_000);
 await expect.element(message).toHaveValue('');
 await expect.element(message).toHaveAttribute('placeholder', 'Write');
 expect(engine.sent).toHaveLength(2);
});

test('with no speech-to-text provider there is no Try again and nothing to discard (#5357)', async () => {
 vi.useFakeTimers(); mic(); dictate({ state: 'unavailable' });
 const screen = await voiced({ send: async () => null });
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/^Voice dictation is unavailable/);
 expect(screen.getByRole('button', { name: 'Try again' }).query()).toBeNull();
 expect(screen.getByRole('button', { name: 'Discard recording' }).query()).toBeNull();
});

// #3587: finishing a dictation can send it at once. Send (or Enter) while recording stops the recording, waits for the
// words and sends them with the files in the box; the microphone's own stop keeps today's behaviour, the words into the box.
test('Send while recording stops it, asks the Engine once, and sends the attached file with the words', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 await picked([image('trainer.png')]);
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'Make an ad around this photo' });
 await pointer(boxOf(screen), 'pointerdown'); await flush(); await pointer(boxOf(screen), 'pointerup'); await flush();
 expect(FakeRecorder.made[0].state).toBe('recording');
 await expect.element(screen.getByRole('button', { name: 'Stop and send' })).toBeEnabled();
 await screen.getByRole('button', { name: 'Stop and send' }).click(); await flush();
 expect(FakeRecorder.made[0].state).toBe('inactive');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(engine.calls).toHaveLength(1);
 expect(send.mock.calls[0][0]).toBe('Make an ad around this photo');
 expect(send.mock.calls[0][2].map(file => file.name)).toEqual(['trainer.png']);
});

test('Enter while recording in the box finishes it and sends, even with nothing typed or attached', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'Draft the launch note' });
 await pointer(boxOf(screen), 'pointerdown'); await flush(); await pointer(boxOf(screen), 'pointerup'); await flush();
 boxOf(screen).focus();
 await act(async () => { boxOf(screen).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); }); await flush();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(engine.calls).toHaveLength(1);
 expect(send.mock.calls[0][0]).toBe('Draft the launch note');
});

// #3985: the field keeps the focus while it records, so its keys are the recording's: Enter there sends once with the words,
// and the field's own keys (the history's ArrowUp) do nothing to the box meanwhile.
test('Enter in the focused field while recording sends once with the words, and its own keys do nothing meanwhile (#3985)', async () => {
 const send = vi.fn<Send>(async () => null);
 // A history to recall, so an ArrowUp the field handled would fill it.
 const screen = await render(<><MessageBox placeholder="Write" voice={voice} history={['earlier message']} send={send} /></>);
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'Draft the launch note' });
 await act(async () => { field(screen).focus(); });
 await pointer(boxOf(screen), 'pointerdown'); await flush(); await pointer(boxOf(screen), 'pointerup'); await flush();
 expect(document.activeElement).toBe(field(screen));
 const key = (name: string) => act(async () => { field(screen).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
 await key('ArrowUp'); await flush();
 expect(field(screen).value).toBe('');
 // The keys that move the caret leave it where the words will go.
 const left = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
 await act(async () => { field(screen).dispatchEvent(left); });
 expect(left.defaultPrevented).toBe(true);
 await key('Enter'); await flush();
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(send).toHaveBeenCalledTimes(1);
 expect(engine.calls).toHaveLength(1);
 expect(send.mock.calls[0][0]).toBe('Draft the launch note');
});

// #3611's review: a Send waits for its own recording's words only, the words stay in the box when the message is then
// too long to send, and Enter on the box's cross cancels and never sends.
test('a Send pressed for one recording is never taken by a later recording stopped with the microphone', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 vi.useFakeTimers(); mic(); const engine = dictate({ deferred: true });
 await hold(boxOf(screen));
 await expect.poll(() => engine.calls.length).toBe(1);
 await screen.getByRole('button', { name: 'Send' }).click(); await flush();
 // A second recording, stopped with the microphone: its words go in the box, and nothing is sent.
 await hold(boxOf(screen));
 await expect.poll(() => engine.calls.length).toBe(2);
 await act(async () => { engine.finish(Response.json({ text: 'Second thoughts' })); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Second thoughts');
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(send).not.toHaveBeenCalled();
});

// Spoken words are the person's, as typed ones are: nothing that happens between the recording and its answer takes
// them, or what was typed meanwhile.
const heldAnswers = () => {
 const answers: ((text: string) => void)[] = [];
 vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => init?.method === 'POST' ? new Promise<Response>(resolve => { answers.push(text => resolve(Response.json({ text }))); }) : Promise.resolve(Response.json({ language: 'en' }))));
 return answers;
};
const click = async (element: HTMLElement) => { await pointer(element, 'pointerdown'); await pointer(element, 'pointerup'); await act(async () => { element.click(); }); await flush(); };

test('what is typed while a dictation is being written stays, and the words join it', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers();
 const screen = await voiced({ send: async () => null }); const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'Plan');
 await hold(boxOf(screen)); await expect.poll(() => answers.length).toBe(1);
 await userEvent.type(message, ' for March:');
 await act(async () => { answers[0]('three shops'); });
 await expect.element(message).toHaveValue('Plan for March: three shops');
});

test('words dictated while a message is on its way are in the box once it has gone', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers(); let sent = () => {};
 const send = vi.fn<Send>(() => new Promise(resolve => { sent = () => resolve(null); }));
 const screen = await render(<MessageBox placeholder="Write" voice={voice} drawn send={send}/>); const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, 'First'); await userEvent.keyboard('{Enter}');
 await hold(boxOf(screen)); await expect.poll(() => answers.length).toBe(1);
 await act(async () => { answers[0]('and a second thing'); });
 await act(async () => { sent(); });
 await expect.element(message).toHaveValue('and a second thing');
 expect(send).toHaveBeenCalledTimes(1);
});

test('a scroll by touch ends no recording, and a hold the browser takes away keeps its words', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers();
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await click(button);
 await pointer(document.body, 'pointercancel');
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toBeVisible();
 await click(button); await expect.poll(() => answers.length).toBe(1);
 await act(async () => { answers[0]('clicked'); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('clicked');
 await pointer(button, 'pointerdown'); await flush(); await act(async () => { await vi.advanceTimersByTimeAsync(500); });
 await pointer(button, 'pointercancel'); await expect.poll(() => answers.length).toBe(2);
 await act(async () => { answers[1]('held'); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('clicked held');
});

test('a microphone that goes away ends the recording and keeps what it heard', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers();
 const screen = await voiced({ send: async () => null });
 await click(boxOf(screen));
 // The browser stops a recorder whose microphone has ended.
 await act(async () => { FakeRecorder.made[0].stop(); });
 await expect.poll(() => answers.length).toBe(1);
 await act(async () => { answers[0]('heard before it went'); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('heard before it went');
 expect(boxOf(screen).getAttribute('aria-pressed')).toBe('false');
});

test('a second recording begun while the first is being written costs the first none of its words', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers();
 const screen = await voiced({ send: async () => null }); const button = boxOf(screen);
 await click(button); await click(button); await expect.poll(() => answers.length).toBe(1);
 await click(button);
 await act(async () => { answers[0]('one'); });
 await expect.element(screen.getByRole('button', { name: 'Finish recording' })).toBeVisible();
 await click(button); await expect.poll(() => answers.length).toBe(2);
 await act(async () => { answers[1]('two'); });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('one two');
});

test('words that come after the chat was left are in its box when it is opened again', async () => {
 vi.useFakeTimers(); mic(); const answers = heldAnswers(); localStorage.clear();
 const open = () => render(<ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}><MessageBox placeholder="Write" voice={voice} draft="chat-1" send={async () => null}/></ComposerPlaceProvider>);
 const screen = await open();
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Plan');
 await hold(boxOf(screen)); await expect.poll(() => answers.length).toBe(1);
 await screen.unmount();
 await act(async () => { answers[0]('three shops'); });
 await expect.poll(() => localStorage.getItem('gtmworks:unsent')).toContain('three shops');
 const again = await open();
 await expect.element(again.getByRole('textbox', { name: 'Message' })).toHaveValue('Plan\nthree shops');
 localStorage.clear();
});

test('words dictated with Send that make the message too long stay in the box, with the line that says so', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 const message = screen.getByRole('textbox', { name: 'Message' });
 await act(async () => { field(screen).focus(); });
 await userEvent.fill(message, 'a'.repeat(19998));
 vi.useFakeTimers(); mic(); dictate({ text: 'hello' });
 await pointer(boxOf(screen), 'pointerdown'); await flush(); await pointer(boxOf(screen), 'pointerup'); await flush();
 await screen.getByRole('button', { name: 'Stop and send' }).click(); await flush();
 await expect.element(message).toHaveValue(`${'a'.repeat(19998)} hello`);
 await expect.element(screen.getByText('Over 20,000 characters. Shorten it or split it.')).toBeVisible();
 expect(send).not.toHaveBeenCalled();
});

test('Enter on the cross while recording cancels the recording and sends nothing', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'never sent' });
 await pointer(boxOf(screen), 'pointerdown'); await flush(); await pointer(boxOf(screen), 'pointerup'); await flush();
 const cross = screen.container.querySelector<HTMLButtonElement>('[aria-label="Cancel recording"]')!;
 await act(async () => { cross.focus(); });
 // A real key press, so the browser's own activation of the focused button runs.
 vi.useRealTimers();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => screen.container.querySelector('.composer.is-rec')).toBeNull();
 expect(FakeRecorder.made[0].state).toBe('inactive');
 await new Promise(resolve => setTimeout(resolve, 300));
 expect(send).not.toHaveBeenCalled();
 expect(engine.calls).toHaveLength(0);
});

test('the microphone\'s own stop with a file attached puts the words in the box and sends nothing', async () => {
 const send = vi.fn<Send>(async () => null);
 const screen = await voiced({ send });
 await picked([image('trainer.png')]);
 vi.useFakeTimers(); mic(); const engine = dictate({ text: 'Edit me first' });
 await hold(boxOf(screen));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Edit me first');
 expect(engine.calls).toHaveLength(1);
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 expect(send).not.toHaveBeenCalled();
 await expect.element(screen.getByText('trainer.png')).toBeVisible();
});

// #132 (design-reference: flySend, syncComposer's is-morph): on send a copy of the arrow leaves the button upward and is
// gone about 420ms later, never with reduced motion; the button's new icon pops in when it turns between send and stop.
const reducedMotion = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const flying = () => [...document.querySelectorAll<HTMLElement>('.send-fly')];

// The copy lives 420ms from the press, and the press can take longer than that to come back on a loaded runner (#1582):
// it is watched for from before the press and read the moment it is added, never looked for after the press returns.
const flightStyle = ['position', 'left', 'top', 'width', 'height', 'pointerEvents', 'animationName', 'animationDuration', 'animationTimingFunction', 'animationFillMode'] as const;
type FlightStyle = Record<typeof flightStyle[number], string>;
// Every copy added to the page from now on, read the moment it is added: when, its style then, and whether it held the focus.
const watchFlights = () => {
 const seen: { fly: HTMLElement, at: number, style: FlightStyle, focused: boolean }[] = [];
 const observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
  if (!(node instanceof HTMLElement)) return;
  for (const fly of node.matches('.send-fly') ? [node] : [...node.querySelectorAll<HTMLElement>('.send-fly')]) {
   const computed = getComputedStyle(fly);
   seen.push({ fly, at: performance.now(), style: Object.fromEntries(flightStyle.map(name => [name, computed[name]])) as FlightStyle, focused: fly.contains(document.activeElement) });
  }
 })));
 observer.observe(document.body, { subtree: true, childList: true });
 onTestFinished(() => observer.disconnect());
 return seen;
};

test.each([['sent', null], ['refused', 'conversationFailed']] as const)('a %s message sends a copy of the arrow off over the button, gone 500ms later', async (_, answer) => {
 const screen = await gwBox({ send: vi.fn<Send>(async () => answer) });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello');
 const button = screen.getByRole('button', { name: 'Send' }).element();
 const at = button.getBoundingClientRect();
 const seen = watchFlights();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => seen.length).toBe(1);
 const [{ fly, at: added, style, focused }] = seen;
 expect(fly.getAttribute('aria-hidden')).toBe('true');
 expect([style.position, style.left, style.top, style.width, style.height, style.pointerEvents]).toEqual(['fixed', `${at.left}px`, `${at.top}px`, `${at.width}px`, `${at.height}px`, 'none']);
 expect([style.animationName, style.animationDuration, style.animationTimingFunction, style.animationFillMode]).toEqual(['gw-send-fly', '0.38s', 'cubic-bezier(0.4, 0, 1, 1)', 'forwards']);
 expect(focused).toBe(false);
 expect(fly.contains(document.activeElement)).toBe(false);
 await pause(Math.max(0, added + 500 - performance.now()));
 expect(flying()).toEqual([]);
});

test('with reduced motion no copy of the arrow is ever added', async () => {
 await reducedMotion(true);
 onTestFinished(async () => { await reducedMotion(false); });
 const seen = watchFlights();
 const send = vi.fn<Send>(async () => null);
 const screen = await gwBox({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 await pause(500);
 expect(seen.map(({ fly }) => fly.outerHTML)).toEqual([]);
});

test('the button\'s new icon pops in once when it turns between send and stop, not on the first draw or on typing', async () => {
 const stop = { label: 'Stop', run: vi.fn(async () => null) };
 const send = vi.fn<Send>(async () => null);
 const view = (working: boolean) => <div className="gw"><div className="composer-area"><><MessageBox placeholder="Write" send={send} stop={working ? stop : undefined}/></></div></div>;
 const screen = await render(view(false));
 const icon = () => document.querySelector<SVGElement>('.composer__send .gw-icon')!;
 const motion = () => { const style = getComputedStyle(icon()); return [style.animationName, style.animationDuration, style.animationTimingFunction, style.animationIterationCount]; };
 const pops = ['gw-icon-in', '0.24s', 'cubic-bezier(0.34, 1.45, 0.64, 1)', '1'];
 const ended = async () => { await expect.poll(() => getComputedStyle(icon()).animationName).toBe('none'); };
 expect(motion()[0]).toBe('none');
 await screen.rerender(view(true));
 await expect.element(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
 expect(motion()).toEqual(pops);
 await ended();
 await screen.rerender(view(false));
 await expect.element(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
 expect(motion()).toEqual(pops);
 await ended();
 const started: string[] = [];
 const button = screen.getByRole('button', { name: 'Send' }).element();
 button.addEventListener('animationstart', event => started.push((event as AnimationEvent).animationName));
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'h');
 await expect.element(button).toBeEnabled();
 await pause(300);
 expect(motion()[0]).toBe('none');
 expect(started).toEqual([]);
});

test('a reference picked with "@" goes after a command typed in the box, so the command is still run as one (#1501)', async () => {
 const send = vi.fn<Send>(async () => null);
 const references = { read: async () => ({ entries: [{ kind: 'file' as const, path: 'brief.md', name: 'brief.md', size: 9, time: null }], tools: [] }) };
 const screen = await render(<><MessageBox placeholder="Write" send={send} references={references}/></>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, '@bri');
 await expect.element(screen.getByRole('listbox', { name: 'Files, folders, links, images and tools' }).getByRole('option', { name: /brief\.md/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByLabelText('File brief.md', { exact: true })).toBeVisible();
 await userEvent.type(message, '/help now');
 await userEvent.keyboard('{Escape}{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(1);
 expect(send.mock.calls[0][0]).toBe('/help @file:brief.md now');
 // Words that are no command keep the references first.
 await userEvent.type(message, '@bri');
 await expect.element(screen.getByRole('listbox', { name: 'Files, folders, links, images and tools' }).getByRole('option', { name: /brief\.md/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await userEvent.type(message, 'what does it say?');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => send.mock.calls.length).toBe(2);
 expect(send.mock.calls[1][0]).toBe('@file:brief.md what does it say?');
});

test('an undo of a reference picked with "@" takes its chip back with it, and a redo puts both back (#1501)', async () => {
 const send = vi.fn<Send>(async () => null);
 const references = { read: async () => ({ entries: [{ kind: 'file' as const, path: 'brief.md', name: 'brief.md', size: 9, time: null }], tools: [] }) };
 const screen = await render(<><MessageBox placeholder="Write" send={send} references={references}/></>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(message, '@bri');
 await expect.element(screen.getByRole('listbox', { name: 'Files, folders, links, images and tools' }).getByRole('option', { name: /brief\.md/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByLabelText('File brief.md', { exact: true })).toBeVisible();
 await userEvent.keyboard('{Control>}z{/Control}');
 await expect.element(message).toHaveValue('@bri');
 await expect.element(screen.getByLabelText('File brief.md', { exact: true })).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
 await expect.element(screen.getByLabelText('File brief.md', { exact: true })).toBeVisible();
 await expect.element(message).toHaveValue('');
});

test('taking a chip off with its cross or Backspace is one undo step: the undo gives the chip back and keeps the words (#1501)', async () => {
 const send = vi.fn<Send>(async () => null);
 const references = { read: async () => ({ entries: [{ kind: 'file' as const, path: 'brief.md', name: 'brief.md', size: 9, time: null }], tools: [] }) };
 const screen = await render(<><MessageBox placeholder="Write" send={send} references={references}/></>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 const chip = screen.getByLabelText('File brief.md', { exact: true });
 await userEvent.type(message, '@bri');
 await expect.element(screen.getByRole('listbox', { name: 'Files, folders, links, images and tools' }).getByRole('option', { name: /brief\.md/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await userEvent.type(message, 'hi');
 await screen.getByRole('button', { name: 'Remove brief.md' }).click();
 await expect.element(chip).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}z{/Control}');
 await expect.element(chip).toBeVisible();
 await expect.element(message).toHaveValue('hi');
 // Backspace at the start of the box takes the last chip off, and an undo gives it back too.
 (message.element() as HTMLTextAreaElement).setSelectionRange(0, 0);
 await userEvent.keyboard('{Backspace}');
 await expect.element(chip).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}z{/Control}');
 await expect.element(chip).toBeVisible();
 await expect.element(message).toHaveValue('hi');
});

// A message the server refused because the session ended (#4225): said as what it is, with the way back to this page.
test('a message sent signed out stays in the box, says so and offers Sign in back to this page', async () => {
 const send = vi.fn<Send>(async () => 'signedOut');
 const screen = await box({ send });
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'hello');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(screen.getByText(/Nothing was done: you are signed out\. What you wrote is kept\./)).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('hello');
 await expect.element(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`);
});
