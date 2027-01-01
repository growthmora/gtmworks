import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { InboxHead, InboxNotes } from '@/app/inbox-page';

vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/c/pq/approvals', useSearchParams: () => new URLSearchParams('view=mentions') }));
vi.mock('next/link', () => ({ __esModule: true, default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/approvals-count-pill', () => ({ useWaitingCount: () => 0 }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #4358. The Plan board's own notifications, newest first and fifty a page, `held` of them made so far; `down` is an answer that fails.
let held = 0, down = false;
const serve = () => vi.stubGlobal('fetch', async (url: string) => {
 if (down) return new Response('{}', { status: 503 });
 const before = Number(new URL(url, 'http://x').searchParams.get('before') ?? held + 1);
 const notifications = Array.from({ length: Math.min(50, before - 1) }, (_, at) => ({ id: before - 1 - at, kind: 'mentioned', at: new Date().toISOString(), read: false, board: { id: 'b', name: 'Launch' }, card: { id: `c${before - 1 - at}`, name: 'Brief' }, actor: { name: `Sara ${before - 1 - at}` }, about: {} }));
 return new Response(JSON.stringify({ unread: held, notifications }), { headers: { 'content-type': 'application/json' } });
});
const cards = () => document.querySelectorAll('.inbox-card').length;
const back = () => document.dispatchEvent(new Event('visibilitychange'));

test('an Inbox left open takes in what came meanwhile, as the bell\'s count does', async () => {
 held = 0; down = false; serve();
 const screen = await render(<><InboxHead slug="pq" company="co" plan drawn={0}/><InboxNotes slug="pq" plan="plan" view="mentions"/></>);
 await expect.element(screen.getByText('Nobody has mentioned you yet.')).toBeVisible();
 held = 2; back();
 await expect.poll(cards).toBe(2);
 // A read that fails takes nothing away, and one more note joins those shown.
 down = true; back(); await new Promise(resolve => setTimeout(resolve, 100)); expect(cards()).toBe(2);
 down = false; held = 3; window.dispatchEvent(new Event('planboard:notes'));
 await expect.poll(cards).toBe(3);
});

test('pages already read stay under what came since', async () => {
 held = 120; down = false; serve();
 const screen = await render(<InboxNotes slug="pq" plan="plan" view="mentions"/>);
 await expect.poll(cards).toBe(50);
 await screen.getByRole('button', { name: 'Show more' }).click(); await expect.poll(cards).toBe(100);
 held = 122; back();
 await expect.poll(cards).toBe(102);
 expect(document.querySelector('.inbox-card')!.textContent).toContain('Sara 122');
 await screen.getByRole('button', { name: 'Show more' }).click(); await expect.poll(cards).toBe(122);
});
