import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Link from '@/lib/link';
import { ChatsLeft } from '@/app/c/[slug]/[[...section]]/chats-left';
import type { ChatLeft } from '@/lib/chats-left';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';

vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #5560: the line under Waiting on you for the chats that ended on a question nobody answered. The route is stood in for here; which
// chats it lists is tests/chats-left.spec.ts's.
const company = '10000000-0000-0000-0000-000000000001';
const left = (n: number, more: Partial<ChatLeft> = {}): ChatLeft => ({ chat: `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`, agent: { id: '30000000-0000-4000-8000-000000000001', name: 'Ads Analyst' }, words: `Do you want page ${n}?`, message: 100 + n, at: '2126-06-05T09:00:00Z', ...more });
let chats: ChatLeft[] | null = []; let sent: object[] = []; let saves = true;
beforeEach(() => {
 chats = [left(1), left(2, { agent: { id: 'b', name: 'Copywriter' }, words: 'أنهي عنوان من التلاتة؟' })]; sent = []; saves = true;
 vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { const body = JSON.parse(String(init.body)); sent.push(body); if (!saves) return Response.json({ error: 'chatsLeftFailed' }, { status: 503 }); chats = chats!.filter(one => one.chat !== body.chat); return Response.json({ done: true }); }
  return chats ? Response.json({ chats }) : Response.json({ error: 'chatsLeftUnread' }, { status: 503 });
 });
});
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1280, 800); });
const show = () => render(<div className="gw"><main className="content"><div className="board-view waiting-view"><div className="waiting-list"><Link href="/c/rs-learning/one">A thing that waits</Link></div><ChatsLeft company={company} slug="rs-learning" me="p-1"/></div></main></div>);

test('the line is closed, opens in place, and each row names its Agent and day, says the last sentence and leads to that message', async () => {
 const screen = await show(); const line = screen.getByRole('button', { name: '2 chats ended on a question nobody answered' });
 await expect.element(line).toHaveAttribute('aria-expanded', 'false'); expect(screen.getByRole('listitem').elements()).toHaveLength(0);
 await line.click(); const rows = screen.getByRole('listitem'); expect(rows.elements()).toHaveLength(2);
 await expect.element(rows.nth(0)).toHaveTextContent('Ads AnalystJun 5, 2126Do you want page 1?Not needed');
 await expect.element(screen.getByRole('link', { name: 'Do you want page 1?' })).toHaveAttribute('href', `/c/rs-learning/conversations/${left(1).chat}?message=101`);
 expect(getComputedStyle(screen.getByRole('link', { name: 'أنهي عنوان من التلاتة؟' }).element()).direction).toBe('rtl');
 await line.click(); expect(screen.getByRole('listitem').elements()).toHaveLength(0);
});

test('Not needed marks the reply the row showed, takes the row away and leaves the keyboard on the next; one that was not saved stays and says so', async () => {
 const screen = await show(); await screen.getByRole('button', { name: /^2 chats/ }).click(); saves = false;
 const first = screen.getByRole('button', { name: 'Not needed: Do you want page 1?' }); await first.click(); await expect.element(screen.getByRole('alert')).toHaveTextContent('That wasn’t saved. Try again.');
 saves = true; await first.click(); await expect.element(screen.getByRole('button', { name: '1 chat ended on a question nobody answered' })).toBeVisible();
 expect(sent.at(-1)).toEqual({ company, person: 'p-1', chat: left(1).chat, message: 101 });
 const next = screen.getByRole('button', { name: /^Not needed: أنهي/ }); await expect.element(next).toHaveFocus(); await next.click();
 await expect.poll(() => document.querySelector('.chats-left')).toBeNull(); await expect.element(screen.getByRole('link', { name: 'A thing that waits' })).toHaveFocus();
});

test('a read that failed says so and never a number, and can be tried again; with none there is no line', async () => {
 chats = null; const screen = await show(); await expect.element(screen.getByRole('status')).toHaveTextContent('The chats that ended on a question couldn’t be read just now.'); expect(document.querySelector('.chats-left')!.textContent).not.toMatch(/\d/);
 chats = [left(1)]; await screen.getByRole('button', { name: 'Try again' }).click(); await expect.element(screen.getByRole('button', { name: /^1 chat ended/ })).toBeVisible();
 chats = []; document.dispatchEvent(new Event('visibilitychange')); await expect.poll(() => document.querySelector('.chats-left')).toBeNull();
});

test('at 390 px fifty long ones in Arabic and English do not scroll sideways, every control is 44 px high, and nothing is in the waiting colour', async () => {
 await page.viewport(390, 844); chats = Array.from({ length: 50 }, (_, n) => left(n, { words: n % 2 ? `${'هل تحب نقسم ميزانية الإعلانات بين ميتا وجوجل '.repeat(4)}؟` : `Shall I send https://example.com/${'an-address-with-no-break-'.repeat(6)}?` }));
 const screen = await show(); await screen.getByRole('button', { name: /^50 chats/ }).click(); expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 const controls = [...document.querySelectorAll('.chats-left :is(button, a)')].map(one => one.getBoundingClientRect()); expect(controls).toHaveLength(101); expect(controls.filter(({ height, left, right }) => height < 44 || left < 0 || right > 390)).toEqual([]);
 const probe = document.createElement('i'); probe.style.color = 'var(--gw-wait)'; document.querySelector('.gw')!.append(probe); const orange = getComputedStyle(probe).color;
 expect([...document.querySelectorAll('.chats-left, .chats-left *')].filter(one => { const style = getComputedStyle(one); return [style.color, style.backgroundColor, style.borderTopColor].includes(orange); })).toEqual([]);
});
