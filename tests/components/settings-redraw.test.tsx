import { afterEach, beforeEach, expect, test, vi } from 'vitest';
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
// The page's frames and its clock are faked, so a wait for the address is moved on, never slept through.
beforeEach(() => { vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'Date'] }); });
// Off Settings, the redraw of one case ends before the next begins.
afterEach(() => { frame?.remove(); frame = null; history.replaceState(null, '', testPage); vi.advanceTimersByTime(20000); vi.useRealTimers(); replace.mockReset(); refresh.mockReset(); });
// The frames the page draws next, in which it looks at its address.
const frames = () => { vi.advanceTimersByTime(50); };
const here = () => `${location.pathname}${location.search}${location.hash}`;
// `overFrame`: Settings drawn over their own frame, `moved` once a move inside them was drawn over it.
const leaveFrame = () => { frame?.remove(); frame = null; };
const at = (address: string, overFrame: boolean, moved = overFrame) => {
 history.replaceState(null, '', address);
 if(overFrame) { frame = document.body.appendChild(document.createElement('div')); frame.setAttribute('data-settings-frame', ''); }
 if(frame && moved) frame.appendChild(document.createElement('i')).setAttribute('data-settings-moved', '');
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
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(replace).not.toHaveBeenCalled();
});

test('Settings over a page draw again with router.refresh(), which reads the sidebar too, and a move reads its address there', async () => {
 at('/c/rs-learning/settings?section=company', false);
 await mount();
 redraw.inPlace();
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(replace).not.toHaveBeenCalled();
 redraw.to('/c/rs-learning/settings?section=agents');
 expect(asked()).toEqual(['/c/rs-learning/settings?section=agents']);
 // The refresh waits for the address: one sent with the move is dropped by Next.
 expect(refresh).toHaveBeenCalledTimes(1);
 shown('/c/rs-learning/settings?section=agents');
 frames();
 expect(refresh).toHaveBeenCalledTimes(2);
});

test('Settings at their own address, before any move inside them, draw again with router.refresh(), which reads the sidebar too', async () => {
 at('/c/rs-learning/settings?section=company', true, false);
 await mount();
 redraw.inPlace();
 redraw.layouts();
 expect(refresh).toHaveBeenCalledTimes(2);
 expect(replace).not.toHaveBeenCalled();
});

test('Settings at their own address, before any move inside them, move as a link does with one fresh read, which lands over their frame moved inside', async () => {
 at('/c/rs-learning/settings?section=agents&agent=a1', true, false);
 await mount();
 redraw.to('/c/rs-learning/settings?section=agents');
 expect(asked()).toHaveLength(1);
 expect(asked()[0]).toBe(`/c/rs-learning/settings?section=agents&${redrawMark}=${markOf(asked()[0]!)}`);
 // The router draws the move over the frame, moved inside: a refresh after it would load the whole page again.
 frame!.appendChild(document.createElement('i')).setAttribute('data-settings-moved', '');
 shown(asked()[0]!);
 frames();
 expect(here()).toBe('/c/rs-learning/settings?section=agents');
 vi.advanceTimersByTime(1000);
 expect(refresh).not.toHaveBeenCalled();
});

test('the layouts alone are read at once off Settings, and once Settings are left after a move inside them', async () => {
 at('/c/rs-learning/chat', false);
 await mount();
 redraw.layouts();
 expect(refresh).toHaveBeenCalledTimes(1);
 at('/c/rs-learning/settings?section=members', true);
 redraw.layouts();
 redraw.layouts();
 frames();
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(replace).not.toHaveBeenCalled();
 leaveFrame(); shown('/c/rs-learning/chat');
 frames();
 expect(refresh).toHaveBeenCalledTimes(2);
});

test('a fresh read the router never shows is given up: the address the person is at is read afresh, a late mark is taken off and the address given up is read afresh when reached', async () => {
 at('/c/rs-learning/settings?section=members', true);
 await mount();
 redraw.to('/c/rs-learning/settings?section=agents');
 const late = asked()[0]!;
 // Next drops it: the person is still where they were, which the router kept from before the change.
 vi.advanceTimersByTime(11000);
 expect(asked()).toHaveLength(2);
 expect(asked()[1]).toBe(`/c/rs-learning/settings?section=members&${redrawMark}=${markOf(asked()[1]!)}`);
 shown(asked()[1]!);
 frames();
 expect(here()).toBe('/c/rs-learning/settings?section=members');
 // The read given up lands after all: its mark is taken off, and its address is read afresh.
 shown(late);
 frames();
 expect(here(), 'a mark shown after the read was given up is taken off').toBe('/c/rs-learning/settings?section=agents');
 expect(asked()).toHaveLength(3);
 expect(asked()[2]).toBe(`/c/rs-learning/settings?section=agents&${redrawMark}=${markOf(asked()[2]!)}`);
 expect(refresh).not.toHaveBeenCalled();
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
 frames();
 expect(here()).toBe('/c/rs-learning/settings?section=members');
 // Each redraw is a new mark, so none is read from what the router keeps.
 redraw.inPlace();
 const second = asked()[1]!;
 expect(markOf(second)).not.toBe(mark);
 shown(second);
 frames();
 // A move is one such replace, to the address moved to.
 redraw.to('/c/rs-learning/settings?section=agents');
 const moved = new URL(asked()[2]!, location.href);
 expect([moved.pathname, moved.searchParams.get('section'), !!moved.searchParams.get(redrawMark)]).toEqual(['/c/rs-learning/settings', 'agents', true]);
 shown(asked()[2]!);
 frames();
 expect(asked()).toHaveLength(3);
 expect(refresh).not.toHaveBeenCalled();
});

test('over their own frame, once a change is read afresh each later move inside Settings is too, and leaving them refreshes the page and the sidebar once', async () => {
 at('/c/rs-learning/settings?section=company', true);
 await mount();
 redraw.inPlace();
 redraw.inPlace();
 // The router's own replaces, before and after it drew them, are no move of the person's.
 frames();
 shown(asked()[1]!);
 frames();
 expect(asked()).toHaveLength(2);
 // A section the router kept from before the change is read afresh as the person reaches it.
 shown('/c/rs-learning/settings?section=account');
 frames();
 expect(asked()).toHaveLength(3);
 expect(asked()[2]).toBe(`/c/rs-learning/settings?section=account&${redrawMark}=${markOf(asked()[2]!)}`);
 shown(asked()[2]!);
 frames();
 vi.advanceTimersByTime(1000);
 expect(asked()).toHaveLength(3);
 expect(refresh, 'never while Settings are drawn over their frame').not.toHaveBeenCalled();
 leaveFrame(); shown('/c/rs-learning/chat');
 frames();
 expect(refresh).toHaveBeenCalledTimes(1);
 vi.advanceTimersByTime(1000);
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(asked()).toHaveLength(3);
});

test('a part left as the person moves away reads the page reached, never the one left', async () => {
 at('/c/rs-learning/settings?section=apps&app=notion', false);
 await mount();
 redraw.left();
 vi.advanceTimersByTime(1000);
 expect(refresh).not.toHaveBeenCalled();
 shown('/c/rs-learning/settings?section=apps');
 frames();
 expect(refresh).toHaveBeenCalledTimes(1);
});

// #3529: a move the person makes inside Settings while the router's copies are behind is its own fresh read, one replace,
// so no frame passes between the move and its read: two moves within a frame each read the section reached, and the read
// of the section left is never sent after the person's next move, which Next would let pull them back.
test('over their own frame, once a change is read afresh, a section\'s link moves with its fresh read, and two moves within a frame end where the person is', async () => {
 at('/c/rs-learning/settings?section=your-voice', true);
 await mount();
 expect(redraw.move('/c/rs-learning/settings?section=account'), 'nothing is behind: the link moves as a link does').toBe(false);
 redraw.inPlace();
 shown(asked()[0]!);
 frames();
 // Two moves within a frame: Next draws only the second, and the address is still the one before them.
 expect(redraw.move('/c/rs-learning/settings?section=account')).toBe(true);
 expect(redraw.move('/c/rs-learning/settings?section=your-voice')).toBe(true);
 expect(asked()).toHaveLength(3);
 expect(asked()[1]).toBe(`/c/rs-learning/settings?section=account&${redrawMark}=${markOf(asked()[1]!)}`);
 expect(asked()[2]).toBe(`/c/rs-learning/settings?section=your-voice&${redrawMark}=${markOf(asked()[2]!)}`);
 frames();
 expect(asked()).toHaveLength(3);
 shown(asked()[2]!);
 frames();
 expect(here()).toBe('/c/rs-learning/settings?section=your-voice');
 // A move drawn, then the next made before a frame passes: the section left is never read after it.
 redraw.move('/c/rs-learning/settings?section=account');
 shown(asked()[3]!);
 redraw.move('/c/rs-learning/settings?section=your-voice');
 frames();
 expect(asked()).toHaveLength(5);
 expect(markOf(asked()[4]!)).toBeTruthy();
 shown(asked()[4]!);
 frames();
 expect(here()).toBe('/c/rs-learning/settings?section=your-voice');
 vi.advanceTimersByTime(11000);
 expect(asked()).toHaveLength(5);
 expect(refresh).not.toHaveBeenCalled();
});
