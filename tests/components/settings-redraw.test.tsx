import { afterEach, expect, test, vi } from 'vitest';
import { useEffect } from 'react';
import { render } from 'vitest-browser-react';
import { redrawMark, useSettingsRedraw } from '@/app/settings-redraw';

const replace = vi.fn<(href: string, options?: object) => void>(), refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh, push: vi.fn(), prefetch: vi.fn() }) }));

// #3035: how a Settings part draws again after a change (app/settings-redraw.ts). Off Settings' address, and on it over a page
// of the Company, router.refresh() reads the page and its layouts. Over their own frame (Settings reached at their address,
// app/c/[slug]/[[...section]] at `settings`), a refresh reloads the whole page on Next 16 and a plain replace reads only what the router does
// not keep, so the page is read afresh under a one-off `redrawn` address that is taken off once the address shows it; a
// change the sidebar shows is read by a refresh once the address has left Settings.
const testPage = `${location.pathname}${location.search}`;
let frame: HTMLElement | null = null;
afterEach(() => { frame?.remove(); frame = null; history.replaceState(null, '', testPage); replace.mockReset(); refresh.mockReset(); });
const here = () => `${location.pathname}${location.search}${location.hash}`;
const at = (address: string, overFrame: boolean) => {
 history.replaceState(null, '', address);
 if(overFrame) { frame = document.body.appendChild(document.createElement('div')); frame.setAttribute('data-settings-frame', ''); }
};
let redraw: ReturnType<typeof useSettingsRedraw>;
function Part({ got }: { got: (it: typeof redraw) => void }) { const it = useSettingsRedraw(); useEffect(() => { got(it); }, [got, it]); return null; }
const mount = async () => { await render(<Part got={it => { redraw = it; }}/>); };
const asked = () => replace.mock.calls.map(([href]) => href);
const markOf = (href: string) => new URL(href, location.href).searchParams.get(redrawMark);
// What the router would show once it has drawn a replace.
const shown = (href: string) => history.replaceState(null, '', href);

test('off Settings\' address a change is drawn again with router.refresh(), as before', async () => {
 at('/c/rs-learning/agents/a1', false);
 await mount();
 redraw.inPlace();
 redraw.inPlace({ layout: true });
 expect(refresh).toHaveBeenCalledTimes(2);
 expect(replace).not.toHaveBeenCalled();
});

test('Settings over a page draw again with router.refresh(), which reads the sidebar too, and a move reads its address there', async () => {
 at('/c/rs-learning/settings?section=company', false);
 await mount();
 redraw.inPlace({ layout: true });
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(replace).not.toHaveBeenCalled();
 redraw.to('/c/rs-learning/settings?section=agents', { layout: true });
 expect(asked()).toEqual(['/c/rs-learning/settings?section=agents']);
 // The refresh waits for the address: one sent with the move is dropped by Next.
 expect(refresh).toHaveBeenCalledTimes(1);
 shown('/c/rs-learning/settings?section=agents');
 await expect.poll(() => refresh.mock.calls.length).toBe(2);
});

test('Settings over their own frame never call router.refresh(): the page is read afresh at a one-off address, then the address is clean again', async () => {
 at('/c/rs-learning/settings?section=members', true);
 await mount();
 redraw.inPlace();
 expect(asked()).toHaveLength(1);
 const [first] = asked();
 const mark = markOf(first!);
 expect(mark, 'the address carries a mark the router has never kept').toBeTruthy();
 expect(first).toBe(`/c/rs-learning/settings?section=members&${redrawMark}=${mark}`);
 expect(replace.mock.calls[0]![1]).toEqual({ scroll: false });
 // Once the router shows it, the mark is taken off, and the person's address is the one they can share.
 shown(first!);
 await expect.poll(() => here()).toBe('/c/rs-learning/settings?section=members');
 // Each redraw is a new mark, so none is read from what the router keeps.
 redraw.inPlace();
 const second = asked()[1]!;
 expect(markOf(second)).not.toBe(mark);
 // A move is one such replace, to the address moved to.
 redraw.to('/c/rs-learning/settings?section=agents');
 const moved = new URL(asked()[2]!, location.href);
 expect([moved.pathname, moved.searchParams.get('section'), !!moved.searchParams.get(redrawMark)]).toEqual(['/c/rs-learning/settings', 'agents', true]);
 expect(refresh).not.toHaveBeenCalled();
});

test('over their own frame, a change the sidebar shows is read once the address leaves Settings, once however many asked', async () => {
 at('/c/rs-learning/settings?section=company', true);
 await mount();
 redraw.inPlace({ layout: true });
 redraw.inPlace({ layout: true });
 shown('/c/rs-learning/settings?section=account');
 await new Promise(done => setTimeout(done, 600));
 expect(refresh, 'never while Settings are drawn over their frame').not.toHaveBeenCalled();
 shown('/c/rs-learning/chat');
 await expect.poll(() => refresh.mock.calls.length).toBe(1);
 await new Promise(done => setTimeout(done, 600));
 expect(refresh).toHaveBeenCalledTimes(1);
});

test('a part left as the person moves away reads the page reached, never the one left', async () => {
 at('/c/rs-learning/settings?section=apps&app=notion', false);
 await mount();
 redraw.left();
 await new Promise(done => setTimeout(done, 100));
 expect(refresh).not.toHaveBeenCalled();
 shown('/c/rs-learning/settings?section=apps');
 await expect.poll(() => refresh.mock.calls.length).toBe(1);
});
