import { useEffect } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useFlagToast } from '@/app/use-flag-toast';
import { ToastHost } from '@/app/toast';
import { twoFrames } from './two-frames';

// #5368: the flag leaves the address with no read of the page: a press made while the router read it again was dropped.
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/c/acme/chat', useSearchParams: () => new URLSearchParams() }));
const here = location.href;
afterEach(() => { vi.restoreAllMocks(); history.replaceState(null, '', here); });

function Landed({ message }: { message: string }) { useFlagToast(['first', 'invites'], message); return null; }

test('the notice is said, its flags alone leave the address, and the router is asked for nothing', async () => {
 history.replaceState(null, '', '/c/acme/chat?first=team&tab=files&invites=0#end');
 const written = vi.spyOn(history, 'replaceState');
 const screen = await render(<><Landed message="All set."/><ToastHost/></>);
 await expect.element(screen.getByText('All set.')).toBeVisible();
 await expect.poll(() => location.pathname + location.search + location.hash).toBe('/c/acme/chat?tab=files#end');
 // Next's own replaceState tells its router the address only when it is not handed the router's own state.
 expect(written.mock.calls).toEqual([[null, '', '/c/acme/chat?tab=files#end']]);
 for (const asked of Object.values(router)) expect(asked).not.toHaveBeenCalled();
});

test('an empty notice says nothing, and its flag leaves the address all the same', async () => {
 history.replaceState(null, '', '/c/acme/chat?first=alone');
 await render(<><Landed message=""/><ToastHost/></>);
 await expect.poll(() => location.search).toBe('');
 expect(document.querySelector('.toast')).toBeNull();
});

test('a page drawn again at an address whose flag has left says nothing again', async () => {
 history.replaceState(null, '', '/c/acme/chat?tab=files');
 const written = vi.spyOn(history, 'replaceState');
 await render(<><Landed message="All set."/><ToastHost/></>);
 await twoFrames();
 expect(document.querySelector('.toast')).toBeNull();
 expect(written).not.toHaveBeenCalled();
});

test('what another effect of the page takes off the address stays off it', async () => {
 history.replaceState(null, '', '/c/acme/chat?first=team&say=refine');
 function Said() { useEffect(() => { history.replaceState(history.state, '', '/c/acme/chat?first=team'); }, []); return null; }
 await render(<><Landed message="All set."/><Said/><ToastHost/></>);
 await expect.poll(() => location.search).toBe('');
});
