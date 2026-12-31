import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ChatRowLink, chatLinkStore } from '@/app/conversation/linked-chat-row';
import { LinkChatPicker } from '@/app/conversation/linked-chat';
import { carriedPage } from '@/app/beside-carry';
import { SidebarLive } from '@/app/sidebar-live';
import { ComposerPlaceProvider } from '@/app/composer-place';
import { fakeClock, untilDrawn } from './fake-clock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// #2827: a row of the person's list follows what is carried on every draw, as the React Compiler builds it: it is faded while it is
// the row dragged, and says which page it is to whatever hears the drag (#5172).
afterEach(() => { chatLinkStore.set({ target: null }); carriedPage.set(null); vi.useRealTimers(); vi.unstubAllGlobals(); });

const launch = { id: 'launch', title: 'Our launch subject line' };
const row = () => page.getByRole('link', { name: launch.title });

test('a row names the page it opens and itself for a drag, is faded while it is the one carried and not after', async () => {
 await render(<><ChatRowLink chat={launch} here={false} href="/c/pq-learning/conversations/launch">{launch.title}</ChatRowLink></>);
 await expect.element(row()).toHaveAttribute('data-beside', 'conversations/launch');
 await expect.element(row()).toHaveAttribute('data-beside-name', launch.title);
 carriedPage.set({ page: 'conversations/launch', name: launch.title });
 await expect.element(row()).toHaveClass('is-dragged');
 carriedPage.set({ page: 'conversations/other', name: 'Another' });
 await expect.element(row()).not.toHaveClass('is-dragged');
});

// #3943 let an Administrator's list hold other people's Conversations, and "Link a conversation" named them "Your
// conversations"; the server refuses a message that links one.
test('the box offers to link only the reader\'s own Conversations, whoever else\'s their list holds', async () => {
 const chats = [{ id: '11111111-1111-4111-8111-111111111111', at: '2026-12-22T09:00:00Z', title: 'Autumn budget' }, { id: '22222222-2222-4222-8222-222222222222', at: '2026-12-22T10:00:00Z', title: 'Salary questions', owner: 'p-2', ownerName: 'Jonah Reed' }, { id: '33333333-3333-4333-8333-333333333333', at: '2026-12-22T10:00:00Z', title: 'No name kept', owner: 'p-3', ownerName: '' }];
 vi.stubGlobal('fetch', async () => Response.json({ agents: {}, chats })); fakeClock();
 await render(<SidebarLive company="co-1" person="p-1" agents={[]} states={{}}><LinkChatPicker conversation="here" agents={[]} close={() => {}}/></SidebarLive>);
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => !!document.querySelector('.link-pick .menu__item bdi'), 'the list read');
 expect(page.getByRole('menuitem').elements().map(each => each.textContent)).toEqual(['Autumn budget', 'Cancel']);
});

// A person of a year has far more Conversations than the sidebar lists or the menu shows.
test('the box finds any of the reader\'s Conversations by its title, says how many more there are, and links one the sidebar does not list', async () => {
 const every = Array.from({ length: 30 }, (_, n) => ({ id: `11111111-1111-4111-8111-1111111111${10 + n}`, title: n === 29 ? 'Pomegranate photos' : `Weekly plan ${n}`, agent: 'a-1' }));
 const asked = vi.fn(); chatLinkStore.asks.add(asked); const close = vi.fn();
 await page.viewport(1280, 800);
 await render(<ComposerPlaceProvider place={{ company: 'co-1', owner: false, conversations: async () => every }}><LinkChatPicker conversation={every[0].id} agents={[{ id: 'a-1', name: 'Mira' }]} close={close}/></ComposerPlaceProvider>);
 await expect.element(page.getByText('The newest 12 of 29. Type a title to find the others.')).toBeVisible();
 const names = () => page.getByRole('menuitem').elements().map(each => each.textContent);
 expect(names()).toHaveLength(14);
 await page.getByRole('searchbox', { name: 'Find by title' }).fill('pomegranate');
 await expect.poll(names).toEqual(['Pomegranate photos', 'Cancel']);
 await userEvent.keyboard('{ArrowDown}{Enter}');
 expect(asked).toHaveBeenCalledWith({ id: every[29].id, title: 'Pomegranate photos' }, true);
 expect(close).toHaveBeenCalledWith(true);
 chatLinkStore.asks.delete(asked);
});
