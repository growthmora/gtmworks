import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ReaderTime } from '@/app/agent-made';
import { FeedWhen, LogDays } from '@/app/c/[slug]/log/log-client';
import { useAppRead } from '@/app/c/[slug]/numbers/app-read';
import { AgentsWeek } from '@/app/c/[slug]/numbers/numbers-board';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs-learning/numbers', useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ __esModule: true, default: (props: React.ComponentProps<'a'>) => <a {...props}/> }));

// A page left open in the evening and looked at the next morning. The day is the reader's own, so the times are made in it.
const evening = new Date(2027, 2, 10, 18, 5), morning = new Date(2027, 2, 11, 9, 0);
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: evening }); vi.stubGlobal('WebSocket', Socket); refresh.mockClear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const comeBack = (at: Date) => { vi.setSystemTime(at); window.dispatchEvent(new Event('focus')); };

test('a time of last evening says Yesterday on a page left open overnight', async () => {
 const at = evening.toISOString();
 const screen = await render(<><FeedWhen value={at}/><LogDays items={[{ id: 1, at, node: 'A Task was finished' }]}/><p data-testid="reply"><ReaderTime at={at} withDay/></p></>);
 await expect.element(screen.getByText('Today · 6:05 PM')).toBeVisible();
 await expect.element(screen.getByTestId('reply')).toHaveTextContent('6:05 PM');
 comeBack(morning);
 await expect.element(screen.getByText('Yesterday · 6:05 PM')).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
 await expect.element(screen.getByTestId('reply')).toHaveTextContent('Mar 10, 6:05 PM');
});

test('and it says so on a page nobody touched, within a minute of midnight', async () => {
 const screen = await render(<FeedWhen value={evening.toISOString()}/>);
 await expect.element(screen.getByText('Today · 6:05 PM')).toBeVisible();
 vi.setSystemTime(new Date(2027, 2, 10, 23, 59, 30)); await vi.advanceTimersByTimeAsync(60000);
 await expect.element(screen.getByText('Yesterday · 6:05 PM')).toBeVisible();
});

test('Numbers is drawn again when it is come back to, so the week has the night in it', async () => {
 vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
 await render(<AgentsWeek company="20000000-0000-0000-0000-000000004399" slug="rs-learning" role="owner" asked={1} logged={[]}/>);
 comeBack(new Date(evening.getTime() + 30000)); expect(refresh).not.toHaveBeenCalled();
 comeBack(morning); expect(refresh).toHaveBeenCalledTimes(1);
 comeBack(new Date(morning.getTime() + 1000)); expect(refresh).toHaveBeenCalledTimes(1);
});

const Figure = () => <p data-testid="figure">{JSON.stringify(useAppRead<{ state: string, spent?: number }>('/api/numbers/spend', 'c1', '7').read)}</p>;
test('its figures are read again then, and what cannot be read again leaves what is shown', async () => {
 let answer: unknown = { state: 'read', spent: 1 }; let asked = 0;
 vi.stubGlobal('fetch', async () => { asked++; return new Response(JSON.stringify(answer), { status: 200 }); });
 const screen = await render(<Figure/>);
 await expect.element(screen.getByTestId('figure')).toHaveTextContent('{"state":"read","spent":1}');
 comeBack(new Date(evening.getTime() + 5 * 60000)); expect(asked).toBe(1);
 answer = { state: 'read', spent: 2 }; comeBack(morning);
 await expect.element(screen.getByTestId('figure')).toHaveTextContent('{"state":"read","spent":2}');
 answer = { state: 'unread' }; comeBack(new Date(morning.getTime() + 3600000));
 await expect.poll(() => asked).toBe(3);
 await expect.element(screen.getByTestId('figure')).toHaveTextContent('{"state":"read","spent":2}');
});
