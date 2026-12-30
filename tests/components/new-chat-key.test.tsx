import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import NewChatKey from '@/app/new-chat-key';
import { MessageBox } from '@/app/conversation-composer';
import { askChatFocus, askComposerFocus, goOnWritingAt, takeComposerAsked } from '@/lib/composer-focus';
import { setPageBeingOpened } from '@/lib/page-opening';
import { keepDraft } from '@/lib/unsent-draft';
import { ComposerPlaceProvider } from '@/app/composer-place';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const push = vi.hoisted(() => vi.fn());
const address = vi.hoisted(() => ({ pathname: '/c/rs-learning/work/kanban', search: '' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => address.pathname, useSearchParams: () => new URLSearchParams(address.search) }));
// The test page's own address, put back after a test that stands on the new chat.
const start = location.href;
// What one test asked for is not the next one's.
afterEach(() => { takeComposerAsked(); setPageBeingOpened(null); localStorage.clear(); push.mockReset(); address.pathname = '/c/rs-learning/work/kanban'; address.search = ''; history.replaceState(history.state, '', start); });

const chat = '/c/rs-learning/chat';
// The "N" key by its place: on an Arabic layout it types «ى».
const pressN = (target: Element = document.body, held: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'ى', bubbles: true, cancelable: true, ...held }));
// Beside a message box "N" waits for the next key, as it may begin a word (#5263).
const opened = () => vi.waitFor(() => expect(push.mock.calls).toEqual([[chat]]));
const composer = () => <><MessageBox placeholder="Write" send={async () => null}/></>;

test('"N" on an Arabic layout opens the new chat, whose composer takes the focus', async () => {
 await render(<NewChatKey href={chat}/>);
 pressN();
 expect(push.mock.calls).toEqual([[chat]]);
 address.pathname = chat;
 const screen = await render(composer());
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
});

test('on Lead\'s chat opened for a new Agent (?new=agent), "N" leaves the focus for the plain new chat\'s composer', async () => {
 history.replaceState(history.state, '', `${chat}?new=agent`);
 address.pathname = chat; address.search = 'new=agent';
 const screen = await render(<><NewChatKey href={chat}/><><MessageBox key="agent" placeholder="Write" send={async () => null}/></></>);
 pressN();
 await opened();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
 address.search = '';
 await screen.rerender(<><NewChatKey href={chat}/><><MessageBox key="plain" placeholder="Write" send={async () => null}/></></>);
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
});

test('already on the new chat, "N" focuses its composer and opens nothing', async () => {
 history.replaceState(history.state, '', chat);
 address.pathname = chat;
 const screen = await render(<><NewChatKey href={chat}/>{composer()}</>);
 pressN();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 expect(push).not.toHaveBeenCalled();
});

test('on a phone, "N" pressed in the open drawer on the new chat closes the drawer and focuses the composer', async () => {
 history.replaceState(history.state, '', chat);
 address.pathname = chat;
 await page.viewport(390, 900);
 const screen = await render(<><Frame sidebar={<nav aria-label="Navigation"><NewChatKey href={chat}/><a href="#board">Marketing board</a></nav>}><PageFrame title="Chats">{composer()}</PageFrame></Frame></>);
 const menu = screen.getByRole('button', { name: 'Open menu' });
 await menu.click();
 await expect.element(screen.getByRole('link', { name: 'Marketing board' })).toHaveFocus();
 pressN(document.activeElement!);
 await expect.element(menu).toHaveAttribute('aria-expanded', 'false');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 expect(push).not.toHaveBeenCalled();
 await page.viewport(1440, 900);
});

// The search box's "Ask …" (#1476) opened from the drawer over the same page: the drawer closes, and its composer, out of
// reach until then, takes the words and the focus.
test('on a phone, words asked for the page under the open drawer land in its composer once the drawer closes', async () => {
 history.replaceState(history.state, '', chat);
 address.pathname = chat;
 await page.viewport(390, 900);
 const screen = await render(<><Frame sidebar={<nav aria-label="Navigation"><a href="#board">Marketing board</a></nav>}><PageFrame title="Chats">{composer()}</PageFrame></Frame></>);
 const menu = screen.getByRole('button', { name: 'Open menu' });
 await menu.click();
 await expect.element(screen.getByRole('link', { name: 'Marketing board' })).toHaveFocus();
 askComposerFocus(chat, 'brunch menu');
 await expect.element(menu).toHaveAttribute('aria-expanded', 'false');
 const message = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(message).toHaveValue('brunch menu');
 await expect.element(message).toHaveFocus();
 await page.viewport(1440, 900);
});

for (const [field, element] of [['a field', <input key="f" aria-label="field"/>], ['a text area', <textarea key="f" aria-label="field"/>], ['a select', <select key="f" aria-label="field"><option>One</option></select>]] as const) test(`"N" typed in ${field} does nothing`, async () => {
 const screen = await render(<><NewChatKey href={chat}/>{element}</>);
 pressN(screen.getByLabelText('field').element());
 expect(push).not.toHaveBeenCalled();
});

// #5176: with the menu of a board's filter open, "new" typed for an Agent's name left the board for a new chat.
test('"N" typed in an open menu is the menu\'s, and does nothing to the page', async () => {
 const screen = await render(<><NewChatKey href={chat}/><div role="menu" aria-label="Assignee"><button type="button" role="menuitemradio" aria-checked="false">Everyone</button></div></>);
 pressN(screen.getByRole('menuitemradio').element());
 expect(push).not.toHaveBeenCalled();
});

for (const held of ['ctrlKey', 'altKey', 'metaKey'] as const) test(`"N" with ${held.replace('Key', '')} held does nothing`, async () => {
 await render(<NewChatKey href={chat}/>);
 pressN(document.body, { [held]: true });
 expect(push).not.toHaveBeenCalled();
});

for (const [layer, element] of [
 ['a sheet', <dialog key="l" open aria-label="Card"/>],
 ['the settings overlay', <div key="l" role="dialog" aria-modal="true" aria-label="Settings"/>],
 ['a dialog', <div key="l" role="dialog" aria-label="New channel"/>],
] as const) test(`"N" does nothing while ${layer} is open`, async () => {
 await render(<><NewChatKey href={chat}/>{element}</>);
 pressN();
 expect(push).not.toHaveBeenCalled();
});

// #4983: the message box can lose the focus while its page draws it again, so the next letters of the message land on the
// page. An "n" among them is part of the message, never the shortcut.
test('in Lead\'s dock, "N" pressed on the page opens nothing, and is a letter of the message', async () => {
 const name = window.name;
 window.name = 'gw-dock';
 try {
  const screen = await render(<><NewChatKey href={chat}/>{composer()}</>);
  pressN();
  expect(push).not.toHaveBeenCalled();
  // At the new chat's own address too, where the key would give its box the focus.
  history.replaceState(history.state, '', chat);
  address.pathname = chat;
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard('now');
  expect(push).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('now');
 } finally { window.name = name; }
});

test('on a Conversation\'s page whose message box holds words, "N" pressed on the page opens nothing', async () => {
 const screen = await render(<><NewChatKey href={chat}/>{composer()}</>);
 await screen.getByRole('textbox', { name: 'Message' }).fill('Dinner for te');
 (document.activeElement as HTMLElement).blur();
 // Long after the box had the focus, its words alone hold the key.
 const now = performance.now();
 const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 60_000);
 try {
  pressN();
  expect(push).not.toHaveBeenCalled();
  await screen.getByRole('textbox', { name: 'Message' }).fill('');
  (document.activeElement as HTMLElement).blur();
  clock.mockReturnValue(now + 120_000);
  pressN();
  await opened();
 } finally { clock.mockRestore(); }
});

test('a message box drawn again empty as the person types in it: the "n" that follows opens nothing, and a later "N" opens the new chat', async () => {
 const box = (key: string) => <><NewChatKey href={chat}/><MessageBox key={key} placeholder="Write" send={async () => null}/></>;
 const screen = await render(box('first'));
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Di');
 const now = performance.now();
 await screen.rerender(box('again'));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
 expect(document.activeElement).toBe(document.body);
 const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 200);
 try {
  pressN();
  expect(push).not.toHaveBeenCalled();
  (document.activeElement as HTMLElement).blur();
  await screen.getByRole('textbox', { name: 'Message' }).fill('');
  (document.activeElement as HTMLElement).blur();
  clock.mockReturnValue(now + 60_000);
  pressN();
  await opened();
 } finally { clock.mockRestore(); }
});

test('already on the new chat with words in its box, "N" focuses the box and opens nothing', async () => {
 history.replaceState(history.state, '', chat);
 address.pathname = chat;
 const screen = await render(<><NewChatKey href={chat}/>{composer()}</>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 await message.fill('Dinner for te');
 (document.activeElement as HTMLElement).blur();
 pressN();
 await expect.element(message).toHaveFocus();
 await expect.element(message).toHaveValue('Dinner for te');
 expect(push).not.toHaveBeenCalled();
});

// #5236: a chat is opened to write in it.
const type = (words: string) => { for (const key of words) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { code: key === ' ' ? 'Space' : `Key${key.toUpperCase()}`, key, bubbles: true, cancelable: true })); };
const chatThere = '/c/rs-learning/conversations/c1';
const boxAt = (at: string, props: Partial<ComponentProps<typeof MessageBox>> = {}) => { address.pathname = at; return <><NewChatKey href={chat}/><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}><MessageBox key={at} placeholder="Write" draft={at} send={async () => null} {...props}/></ComposerPlaceProvider></>; };

test('a chat asked for by a press takes the cursor as it is drawn, after the words left in its box, and what was typed on its way follows them', async () => {
 keepDraft('p-1', chatThere, 'محتاجين ', []);
 const screen = await render(<NewChatKey href={chat}/>);
 setPageBeingOpened(chatThere); askChatFocus(chatThere);
 type('new lines');
 expect(push).not.toHaveBeenCalled();
 setPageBeingOpened(null);
 await screen.rerender(boxAt(chatThere));
 const message = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(message).toHaveFocus();
 await expect.element(message).toHaveValue('محتاجين new lines');
 await userEvent.keyboard(' now');
 await expect.element(message).toHaveValue('محتاجين new lines now');
});

test('a link that asked for its chat with words for the box keeps them, though every link to a chat asks for the cursor', async () => {
 askComposerFocus(chat, 'Quoted result ', '/c/rs-learning/conversations/'); askChatFocus(chat);
 const screen = await render(boxAt(chat));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Quoted result ');
});

test('a new chat asked for in another chat leaves that one\'s box alone, though the new one may lead to a Conversation', async () => {
 history.replaceState(history.state, '', chatThere);
 const screen = await render(boxAt(chatThere));
 setPageBeingOpened(chat); askChatFocus(chat); type('new');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
 setPageBeingOpened(null);
 await screen.rerender(boxAt('/c/rs-learning/conversations/opening'));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('new');
});

test('a chat opened from its row by the keyboard, one opened at a message, and one whose reader went to another field meanwhile leave the focus where it is', async () => {
 const screen = await render(<><input aria-label="Find"/><NewChatKey href={chat}/></>);
 for (const ask of [() => askChatFocus(chatThere, true), () => askChatFocus(`${chatThere}?message=m1`)]) {
  ask();
  await screen.rerender(boxAt(chatThere));
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
  await screen.rerender(<><input aria-label="Find"/><NewChatKey href={chat}/></>);
 }
 askChatFocus(chatThere);
 await screen.getByRole('textbox', { name: 'Find' }).click();
 await screen.rerender(<><input aria-label="Find"/>{boxAt(chatThere)}</>);
 await expect.element(screen.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
 expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Find');
});

test('on a touch screen a press on a chat asks for no cursor', async () => {
 const plain = window.matchMedia.bind(window); const finger = vi.spyOn(window, 'matchMedia').mockImplementation(query => query === '(pointer: coarse)' ? { ...plain(query), matches: true } as MediaQueryList : plain(query));
 try {
  askChatFocus(chat); askChatFocus(chatThere);
  const screen = await render(boxAt(chatThere));
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).toBeVisible();
  expect(document.activeElement).toBe(document.body);
 } finally { finger.mockRestore(); }
});

test('the Send button leaves the cursor in the box, and what is typed while a first message is on its way begins the next one', async () => {
 let sent = () => {}; const screen = await render(boxAt(chat, { send: () => new Promise(resolve => { sent = () => resolve(null); }) }));
 const message = screen.getByRole('textbox', { name: 'Message' });
 await message.fill('Three subject lines please');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(message).toHaveFocus();
 // The box is the new chat's until its Conversation is drawn: nothing more can be written in it.
 await expect.element(message).toHaveAttribute('readonly');
 await userEvent.keyboard('and now');
 goOnWritingAt(chatThere);
 await screen.rerender(boxAt(chatThere));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('and now');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 expect(push).not.toHaveBeenCalled(); sent();
});

// #5263: a press on a reply, a copy, Back or the page's own load leaves the focus on the page or a button, where a letter does nothing.
const blur = () => (document.activeElement as HTMLElement).blur();
const longAfter = () => { const now = performance.now(); return vi.spyOn(performance, 'now').mockReturnValue(now + 60_000); };

test('on a chat\'s page, words typed with the cursor in no field go whole in its box: pressed on nothing, on a button, after the words left there, and where the cursor was', async () => {
 keepDraft('p-1', chatThere, 'محتاجين ', []);
 const screen = await render(<><button type="button">Copy</button>{boxAt(chatThere)}</>);
 const message = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(message).toHaveValue('محتاجين ');
 expect(document.activeElement).toBe(document.body);
 await userEvent.keyboard('and shorter');
 await expect.element(message).toHaveValue('محتاجين and shorter');
 await screen.getByRole('button', { name: 'Copy' }).click();
 await userEvent.keyboard('?');
 await expect.element(message).toHaveValue('محتاجين and shorter?');
 (message.element() as HTMLTextAreaElement).setSelectionRange(0, 0); blur();
 await userEvent.keyboard('1');
 await expect.element(message).toHaveValue('1محتاجين and shorter?');
 expect(push).not.toHaveBeenCalled();
});

test('"now shorter" typed on a chat\'s page is a message, and "N" alone, or before a key that writes nothing, is the new chat', async () => {
 const screen = await render(boxAt(chatThere));
 const message = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.keyboard('now shorter');
 await expect.element(message).toHaveValue('now shorter');
 expect(push).not.toHaveBeenCalled();
 await message.fill(''); blur();
 const clock = longAfter();
 try {
  await userEvent.keyboard('N');
  await opened(); push.mockReset(); takeComposerAsked();
  await userEvent.keyboard('n{ArrowDown}');
  await opened();
  await expect.element(message).toHaveValue('');
 } finally { clock.mockRestore(); }
});

test('Space, a key held with Ctrl, a letter in another field, an open menu or an open window, and a box behind the drawer take nothing to the message box', async () => {
 const around = (box: ComponentProps<'div'>, more?: ReactNode) => <><input aria-label="Find"/><div role="menu" aria-label="Sort"><button type="button" role="menuitem">Newest</button></div><div {...box}>{boxAt(chatThere)}</div>{more}</>;
 const screen = await render(around({}));
 const box = document.querySelector<HTMLTextAreaElement>('textarea')!;
 for (const [at, key] of [[null, ' '], [null, '{ArrowUp}'], [null, '{Control>}b{/Control}'], ['Find', 'a'], ['Newest', 'a']] as const) {
  if (at) [...document.querySelectorAll<HTMLElement>('input,[role=menuitem]')].find(one => (one.getAttribute('aria-label') ?? one.textContent) === at)!.focus();
  await userEvent.keyboard(key);
  expect(document.activeElement === box, `${at} ${key}`).toBe(false);
  blur();
 }
 await screen.rerender(around({}, <dialog open aria-label="Task"/>));
 await userEvent.keyboard('a');
 await screen.rerender(around({ inert: true }));
 await userEvent.keyboard('a');
 expect(document.activeElement).toBe(document.body);
 expect(box.value).toBe('');
 await screen.rerender(around({}));
 await userEvent.keyboard('a');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('a');
});

test('a letter typed outside the box while a message is on its way begins the next one', async () => {
 let sent = () => {}; const screen = await render(boxAt(chatThere, { send: () => new Promise(resolve => { sent = () => resolve(null); }) }));
 const message = screen.getByRole('textbox', { name: 'Message' });
 await message.fill('Three subject lines please');
 await screen.getByRole('button', { name: 'Send' }).click();
 await expect.element(message).toHaveAttribute('readonly');
 blur();
 await userEvent.keyboard('and now');
 sent();
 await expect.element(message).toHaveValue('and now');
});

test('what is typed while a message is on its way is in the box as it opens, so a letter typed at that moment follows it', async () => {
 let sent = () => {}; const screen = await render(boxAt(chatThere, { send: () => new Promise(resolve => { sent = () => resolve(null); }) }));
 const message = screen.getByRole('textbox', { name: 'Message' }), box = message.element() as HTMLTextAreaElement;
 for (const round of ['one', 'two', 'three']) {
  await message.fill(`Three subject lines, ${round}`);
  await userEvent.keyboard('{Enter}');
  await expect.element(message).toHaveAttribute('readonly');
  await userEvent.keyboard('and now');
  const opened = new Promise<string>(resolve => { const seen = new MutationObserver(() => { if (box.readOnly) return; seen.disconnect(); const held = box.value; document.execCommand('insertText', false, '!'); resolve(held); }); seen.observe(box, { attributes: true, attributeFilter: ['readonly'] }); });
  sent();
  expect(await opened, round).toBe('and now');
  await expect.element(message).toHaveValue('and now!');
 }
});
