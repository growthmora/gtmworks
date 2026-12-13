import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useEffect, type ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { redrawMark, useKeptThroughRedraw, useSettingsRedraw } from '@/app/settings-redraw';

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

// #3143: a fresh read over the frame draws Settings under a new address, and Next draws the page anew under it, so a part's
// own state starts again. What a part keeps through it (the Provider the Owner has open) is taken back by the part the read
// draws, and never by one drawn later, when no read is in flight.
let choose: (value: string | null) => void = () => {};
function Chosen() { const [chosen, setChosen] = useKeptThroughRedraw<string | null>('providers:c1', null); useEffect(() => { choose = setChosen; }, [setChosen]); return <p id="chosen">{chosen ?? 'none'}</p>; }
const chosenShown = () => document.getElementById('chosen')?.textContent;
const drawn = async (children: ReactNode) => render(<>{children}<Part got={it => { redraw = it; }}/></>);

test('a part drawn anew by a fresh read over the frame keeps what it held; one drawn when no read is in flight starts again', async () => {
 at('/c/rs-learning/settings?section=models', true);
 const first = await drawn(<Chosen/>);
 expect(chosenShown()).toBe('none');
 choose('key-openrouter');
 await expect.poll(chosenShown).toBe('key-openrouter');
 redraw.inPlace();
 // The router draws the page anew under the marked address: the part is drawn again from nothing.
 await first.unmount();
 await drawn(<Chosen/>);
 expect(chosenShown()).toBe('key-openrouter');
 shown(asked()[0]!);
 frames();
 // Once that read is drawn, a part drawn again (Settings opened later) starts as it would.
 document.body.replaceChildren();
 await drawn(<Chosen/>);
 expect(chosenShown()).toBe('none');
});
