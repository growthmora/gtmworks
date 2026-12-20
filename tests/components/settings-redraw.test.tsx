import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useEffect } from 'react';
import { render } from 'vitest-browser-react';
import { useSettingsRedraw } from '@/app/settings-redraw';

const replace = vi.fn<(href: string, options?: object) => void>(), refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh, push: vi.fn(), prefetch: vi.fn() }) }));

// #3035, #3812: how a Settings part draws again after a change (app/settings-redraw.ts). Settings are a page of the
// Company's frame, so router.refresh() reads the page and its layouts (the rail's and the context panel's Company name
// and Agents) wherever the person is, and a move is a replace whose refresh waits until the router shows its address.
const testPage = `${location.pathname}${location.search}`;
// The page's frames and its clock are faked, so a wait for the address is moved on, never slept through.
beforeEach(() => { vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'Date'] }); });
afterEach(() => { history.replaceState(null, '', testPage); vi.advanceTimersByTime(20000); vi.useRealTimers(); replace.mockReset(); refresh.mockReset(); });
// The frames the page draws next, in which it looks at its address.
const frames = () => { vi.advanceTimersByTime(50); };
const at = (address: string) => history.replaceState(null, '', address);
let redraw: ReturnType<typeof useSettingsRedraw>;
function Part({ got }: { got: (it: typeof redraw) => void }) { const it = useSettingsRedraw(); useEffect(() => { got(it); }, [got, it]); return null; }
const mount = async () => { await render(<Part got={it => { redraw = it; }}/>); };
const asked = () => replace.mock.calls.map(([href]) => href);
// What the router would show once it has drawn a replace.
const shown = (href: string) => history.replaceState(null, '', href);

for (const address of ['/c/rs-learning/agents/a1', '/c/rs-learning/settings?section=company']) test(`at ${address} a change is drawn again with router.refresh(), which reads the layouts too`, async () => {
 at(address);
 await mount();
 redraw.inPlace();
 redraw.layouts();
 expect(refresh).toHaveBeenCalledTimes(2);
 expect(replace).not.toHaveBeenCalled();
});

test('a move reads its address with a refresh once the router shows it, and a move to the address shown is a refresh', async () => {
 at('/c/rs-learning/settings?section=company');
 await mount();
 redraw.to('/c/rs-learning/settings?section=agents');
 expect(asked()).toEqual(['/c/rs-learning/settings?section=agents']);
 // The refresh waits for the address: one sent with the move is dropped by Next.
 expect(refresh).not.toHaveBeenCalled();
 shown('/c/rs-learning/settings?section=agents');
 frames();
 expect(refresh).toHaveBeenCalledTimes(1);
 redraw.to('/c/rs-learning/settings?section=agents');
 expect(refresh).toHaveBeenCalledTimes(2);
 expect(asked()).toHaveLength(1);
});

test('a move the router never shows is given up, and pulls nobody back', async () => {
 at('/c/rs-learning/settings?section=company');
 await mount();
 redraw.to('/c/rs-learning/settings?section=agents');
 vi.advanceTimersByTime(11000);
 shown('/c/rs-learning/settings?section=agents');
 frames();
 expect(refresh).not.toHaveBeenCalled();
});

test('a part left as the person moves away reads the page reached, never the one left', async () => {
 at('/c/rs-learning/settings?section=apps&app=notion');
 await mount();
 redraw.left();
 vi.advanceTimersByTime(1000);
 expect(refresh).not.toHaveBeenCalled();
 shown('/c/rs-learning/settings?section=apps');
 frames();
 expect(refresh).toHaveBeenCalledTimes(1);
});
