import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import NewChatKey from '@/app/new-chat-key';
import { MessageBox } from '@/app/conversation-composer';
import { askComposerFocus } from '@/lib/composer-focus';
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const push = vi.hoisted(() => vi.fn());
const address = vi.hoisted(() => ({ pathname: '/c/rs-learning/work/kanban', search: '' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => address.pathname, useSearchParams: () => new URLSearchParams(address.search) }));
// The test page's own address, put back after a test that stands on the new chat.
const start = location.href;
afterEach(() => { push.mockReset(); address.pathname = '/c/rs-learning/work/kanban'; address.search = ''; history.replaceState(history.state, '', start); });

const chat = '/c/rs-learning/chat';
// The "N" key by its place: on an Arabic layout it types «ى».
const pressN = (target: Element = document.body, held: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'ى', bubbles: true, cancelable: true, ...held }));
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
 expect(push.mock.calls).toEqual([[chat]]);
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
test('in Lead\'s dock, "N" pressed on the page does nothing', async () => {
 const name = window.name;
 window.name = 'gw-dock';
 try {
  const screen = await render(<><NewChatKey href={chat}/>{composer()}</>);
  pressN();
  expect(push).not.toHaveBeenCalled();
  // At the new chat's own address too, where the key would give its box the focus.
  history.replaceState(history.state, '', chat);
  address.pathname = chat;
  pressN();
  expect(push).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).not.toHaveFocus();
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
  expect(push.mock.calls).toEqual([[chat]]);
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
  clock.mockReturnValue(now + 60_000);
  pressN();
  expect(push.mock.calls).toEqual([[chat]]);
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
