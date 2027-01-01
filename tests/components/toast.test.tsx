import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { ToastHost, toast } from '@/app/toast';
import { SettingsFrame } from '@/app/settings-page-frame';
import { ShellIcon } from '@/components/shell-icon';
import { untilDrawn } from './fake-clock';
import { twoFrames } from './two-frames';
import '@/app/settings.css';

// The page the host is on; a test that opens another page sets it and draws the host again.
const at = vi.hoisted(() => ({ path: '/c/pq-learning/chat' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => at.path, useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); at.path = '/c/pq-learning/chat'; history.replaceState(null, '', '/'); });

// A modal window over the page, as a Card's window opens over the board (app/card-window.tsx: a dialog shown modal).
function Window({ title }: { title: string }) {
 const box = useRef<HTMLDialogElement>(null);
 useEffect(() => { box.current?.showModal(); }, []);
 return <dialog ref={box} aria-label={title}><button type="button" onClick={() => box.current?.close()}>Close</button></dialog>;
}
// A window beside the page, which stays in reach, as an open Task beside its board (app/card-window.tsx, #3821).
function Beside({ children }: { children: ReactNode }) {
 const box = useRef<HTMLDialogElement>(null);
 useEffect(() => { box.current?.show(); }, []);
 return <dialog ref={box} aria-label="A Task">{children}</dialog>;
}
const show = (page: ReactNode = null) => render(<>{page}<ToastHost/></>);
const toasts = () => document.querySelectorAll('.toast');
const leaving = () => document.querySelectorAll('.toast.is-leaving');
// What a person sees at the toast's centre is the toast, not something drawn over it.
const onTop = () => { const box = document.querySelector('.toast')!.getBoundingClientRect(); return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.toast'); };
const reducedMotion = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
const fakeClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
// A toast's clock starts on the frame after it is on the page (app/toast.tsx, afterDrawn), and its timer is a fake one: the
// page's own frames are not faked, so a test waits until the toast is on the page, and, where it needs the clock, until
// that timer is set, which is the clock having started. A toast raised as its page opens another has no timer yet, by design.
const onPage = () => untilDrawn(() => toasts().length > 0, 'the toast');
const drawn = async () => { await onPage(); await untilDrawn(() => vi.getTimerCount() > 0, 'the toast\'s clock'); };

test('the area is announced politely; one toast shows at the top centre with a check, and a second replaces it with its own icon', async () => {
 const screen = await show(<i data-icons><ShellIcon name="check"/><ShellIcon name="hand"/></i>);
 const drawn = (index: number) => document.querySelectorAll('[data-icons] svg')[index].innerHTML;
 const area = screen.getByRole('status');
 await expect.element(area).toHaveAttribute('aria-live', 'polite');
 await expect.element(area).toBeEmptyDOMElement();
 toast('Moved to “Planned”');
 await expect.element(area).toHaveTextContent('Moved to “Planned”');
 expect(document.querySelector('.toast svg')!.innerHTML).toBe(drawn(0));
 await expect.poll(() => { const box = document.querySelector('.toast')!.getBoundingClientRect(); return [Math.round(box.x + box.width / 2), Math.round(box.y)]; }).toEqual([Math.round(innerWidth / 2), 72]);
 toast('It needs your OK first. Decide here and the card moves on its own', { icon: 'hand' });
 await expect.element(area).toHaveTextContent('It needs your OK first. Decide here and the card moves on its own');
 expect(toasts()).toHaveLength(1);
 expect(document.querySelector('.toast svg')!.innerHTML).toBe(drawn(1));
});

test('a line keeps an Arabic name in its own direction', async () => {
 const screen = await show(null);
 toast('Sent the request to سارة, and the reply will be here');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Sent the request to سارة, and the reply will be here');
 expect([...document.querySelectorAll('.toast bdi')].map(run => [run.getAttribute('dir'), run.textContent])).toEqual([['rtl', 'سارة']]);
});

test('a toast leaves after 2.8 seconds with the 140 ms leaving step, and a new toast restarts the clock', async () => {
 fakeClock();
 await show();
 toast('Moved to “Planned”');
 await drawn();
 await vi.advanceTimersByTimeAsync(2000);
 toast('Moved to “In progress”');
 await drawn();
 await vi.advanceTimersByTimeAsync(2799);
 await expect.poll(() => toasts()[0]?.textContent).toBe('Moved to “In progress”');
 expect(leaving()).toHaveLength(0);
 await vi.advanceTimersByTimeAsync(1);
 await expect.poll(() => leaving().length).toBe(1);
 await vi.advanceTimersByTimeAsync(139);
 expect(toasts()).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(1);
 await expect.poll(() => toasts().length).toBe(0);
});

// A page that is busy drawing what an answer brought back can go seconds without a frame (#561): a toast whose clock ran
// from the call would come and go in that time, unseen. Its time starts on the frame it is first drawn in.
test('a toast’s 2.8 seconds start once it is drawn, so a page that draws nothing for longer still shows it in full', async () => {
 fakeClock();
 await show();
 toast('The rule now applies team-wide for Ads');
 // Five seconds pass in this one task, before the page can draw a frame.
 vi.advanceTimersByTime(5000);
 await drawn();
 expect([...toasts()].map(each => each.textContent)).toEqual(['The rule now applies team-wide for Ads']);
 await vi.advanceTimersByTimeAsync(2799);
 expect(toasts()).toHaveLength(1);
 expect(leaving()).toHaveLength(0);
 await vi.advanceTimersByTimeAsync(1);
 expect(leaving()).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(140);
 expect(toasts()).toHaveLength(0);
});

// A drop the board refuses raises its toast and opens the Card (app/c/[slug]/[[...section]]/work.tsx): the toast is about
// the Card, so its 2.8 seconds start once the Card's page is shown, however long it takes to arrive (#746).
test('a toast raised as its page opens another starts its 2.8 seconds once that page is shown', async () => {
 fakeClock();
 history.replaceState(null, '', '/c/pq-learning/work/kanban'); at.path = '/c/pq-learning/work/kanban';
 const page = () => <><ToastHost/></>;
 const screen = await render(page());
 toast('It needs your OK first. Decide here and the card moves on its own', { icon: 'hand', opensPage: true });
 await onPage();
 // The toast's clock starts on the frame after it is drawn: the Card's page is waited on once it has.
 await twoFrames();
 // The Card's page takes five seconds to arrive: the toast waits on the board meanwhile.
 await vi.advanceTimersByTimeAsync(5000);
 expect([...toasts()].map(each => each.textContent)).toEqual(['It needs your OK first. Decide here and the card moves on its own']);
 expect(leaving()).toHaveLength(0);
 at.path = '/c/pq-learning/work/kanban/5';
 await screen.rerender(page());
 await untilDrawn(() => vi.getTimerCount() > 0, 'the toast\'s clock');
 await vi.advanceTimersByTimeAsync(2799);
 expect(toasts()).toHaveLength(1);
 expect(leaving()).toHaveLength(0);
 await vi.advanceTimersByTimeAsync(1);
 await expect.poll(() => leaving().length).toBe(1);
});

test('a toast with an action stays 6 seconds, then takes the same leaving step', async () => {
 fakeClock();
 await show();
 toast('Moved to “Planned”', { action: { label: 'Undo', run() {} } });
 await drawn();
 await vi.advanceTimersByTimeAsync(5999);
 await expect.poll(() => toasts().length).toBe(1);
 expect(leaving()).toHaveLength(0);
 await vi.advanceTimersByTimeAsync(1);
 await expect.poll(() => leaving().length).toBe(1);
 await vi.advanceTimersByTimeAsync(140);
 await expect.poll(() => toasts().length).toBe(0);
});

// #4435: a person who came to press Undo is never raced by its clock.
test('a toast with an action stays while the pointer or the focus is on it, and has its 6 seconds again once both have left', async () => {
 fakeClock();
 const screen = await show(<button type="button">Elsewhere</button>);
 toast('Archived', { action: { label: 'Undo', run() {} } });
 await drawn();
 const point = (type: string) => document.querySelector('.toast')!.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
 await vi.advanceTimersByTimeAsync(5000);
 point('pointerover');
 await vi.advanceTimersByTimeAsync(20000);
 expect(leaving()).toHaveLength(0);
 (screen.getByRole('button', { name: 'Undo' }).element() as HTMLElement).focus();
 point('pointerout');
 await vi.advanceTimersByTimeAsync(20000);
 expect(leaving()).toHaveLength(0);
 (screen.getByRole('button', { name: 'Elsewhere' }).element() as HTMLElement).focus();
 await untilDrawn(() => vi.getTimerCount() > 0, 'the toast\'s clock');
 await vi.advanceTimersByTimeAsync(5999);
 expect(toasts()).toHaveLength(1);
 expect(leaving()).toHaveLength(0);
 await vi.advanceTimersByTimeAsync(1);
 await expect.poll(() => leaving().length).toBe(1);
});

test('a toast whose raiser gave it a time keeps to it under the pointer: what its action takes back is timed too', async () => {
 fakeClock();
 await show();
 toast('Forgotten', { time: 6000, action: { label: 'Undo', run() {} } });
 await drawn();
 document.querySelector('.toast')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
 await vi.advanceTimersByTimeAsync(6000);
 await expect.poll(() => leaving().length).toBe(1);
});

test('a toast rises in and lifts out with the reference’s motion, and the toast that replaces it rises in again', async () => {
 fakeClock();
 const started: { name: string, duration: string, easing: string, fill: string, frames: (string | number | null | undefined)[][] }[] = [];
 // Read in the same task as the DOM change that starts each animation, so neither a late frame nor a finished run loses one.
 const seen = new Set<Animation>();
 const record = new MutationObserver(() => { for (const target of document.querySelectorAll<HTMLElement>('.toast')) for (const run of target.getAnimations()) {
  if (seen.has(run)) continue;
  seen.add(run);
  const style = getComputedStyle(target);
  started.push({ name: style.animationName, duration: style.animationDuration, easing: style.animationTimingFunction, fill: style.animationFillMode, frames: (run.effect as KeyframeEffect).getKeyframes().map(frame => [frame.transform, frame.opacity]) });
 } });
 record.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
 try {
  await show();
  toast('Moved to “Planned”');
  await expect.poll(() => started.length).toBe(1);
  toast('Moved to “In progress”');
  await expect.poll(() => started.length).toBe(2);
  await drawn();
  await vi.advanceTimersByTimeAsync(2800);
  await expect.poll(() => started.length).toBe(3);
  const rise = { name: 'toastIn', duration: '0.18s', easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'none', frames: [['translate(-50%, 4px)', '0'], ['translate(-50%)', '1']] };
  expect(started).toEqual([rise, rise, { name: 'toastOut', duration: '0.14s', easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards', frames: [['translateX(-50%)', '1'], ['translate(-50%, -4px)', '0']] }]);
 } finally { record.disconnect(); }
});

test('with reduced motion a toast is removed at once, with no leaving step', async () => {
 reducedMotion();
 fakeClock();
 await show();
 let leavingSeen = false;
 const watch = new MutationObserver(() => { leavingSeen ||= leaving().length > 0; });
 watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
 toast('Moved to “Planned”');
 await drawn();
 await vi.advanceTimersByTimeAsync(2799);
 await expect.poll(() => toasts().length).toBe(1);
 await vi.advanceTimersByTimeAsync(1);
 // The clock stands still from here, so a removal that waited for the 140 ms step could not happen.
 await expect.poll(() => toasts().length).toBe(0);
 watch.disconnect();
 expect(leavingSeen).toBe(false);
});

test('the action is a button the keyboard reaches, and pressing it runs it', async () => {
 const run = vi.fn();
 const screen = await show();
 toast('Moved to “Planned”', { action: { label: 'Undo', run } });
 const undo = screen.getByRole('button', { name: 'Undo' });
 await expect.element(undo).toBeVisible();
 await userEvent.tab();
 await expect.element(undo).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 expect(run).toHaveBeenCalledTimes(1);
});

test('a toast raised over an open Card window shows above it, and stays on the page after the window closes', async () => {
 const screen = await show(<div className="gw">
  <Window title="Launch post"/>
 </div>);
 await expect.element(screen.getByRole('dialog', { name: 'Launch post' })).toBeVisible();
 toast('Saved to the card');
 await expect.element(screen.getByText('Saved to the card')).toBeVisible();
 expect(onTop()).toBe(true);
 await screen.getByRole('button', { name: 'Close', exact: true }).click();
 await expect.poll(() => document.querySelector('dialog')!.open).toBe(false);
 await expect.element(screen.getByText('Saved to the card')).toBeVisible();
 expect(onTop()).toBe(true);
});

test('a toast already showing when a Card window opens moves above it', async () => {
 const screen = await show();
 toast('Moved to “Planned”');
 await expect.element(screen.getByText('Moved to “Planned”')).toBeVisible();
 await screen.rerender(<><div className="gw">
  <Window title="Launch post"/>
 </div><ToastHost/></>);
 await expect.element(screen.getByRole('dialog', { name: 'Launch post' })).toBeVisible();
 await expect.poll(onTop).toBe(true);
});

test('a toast showing in a Card window stays on the page when the window is taken away open', async () => {
 const sheet = <div className="gw">
  <Window title="Launch post"/>
 </div>;
 const screen = await show(sheet);
 await expect.element(screen.getByRole('dialog', { name: 'Launch post' })).toBeVisible();
 toast('Saved to the card');
 await expect.element(screen.getByText('Saved to the card')).toBeVisible();
 await screen.rerender(<>{null}<ToastHost/></>);
 expect(document.querySelector('dialog')).toBeNull();
 await expect.element(screen.getByText('Saved to the card')).toBeVisible();
 expect(onTop()).toBe(true);
});

test('a toast raised on the Settings page shows above it', async () => {
 const screen = await show(<SettingsFrame label="Settings"><h2>Your account</h2></SettingsFrame>);
 await expect.element(screen.getByRole('main', { name: 'Settings' })).toBeVisible();
 toast('Saved');
 await expect.element(screen.getByText('Saved')).toBeVisible();
 expect(onTop()).toBe(true);
});

// #3821 made an open Task a window beside its board: a toast raised over a modal window went into the Task under it, where
// the page is dimmed and takes no press.
test('a toast shows over the modal window, not in a Task open beside the board under it', async () => {
 await show(<><Window title="Boards"/><Beside>Shoot the launch</Beside></>);
 await expect.poll(() => document.querySelectorAll('dialog[open]').length).toBe(2);
 toast('Board renamed');
 await untilDrawn(() => toasts().length === 1, 'the toast');
 expect(document.querySelector('.toast')!.closest('dialog')?.getAttribute('aria-label')).toBe('Boards');
 expect(onTop()).toBe(true);
});

// #5296: Ctrl+Z takes back the last thing done, as in any other program, so it is the Undo a toast offers.
const undoKey = (target: EventTarget, more: KeyboardEventInit = {}) => { const event = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...more }); target.dispatchEvent(event); return event.defaultPrevented; };

test('Ctrl+Z presses the Undo a toast offers, once, from the page or from a field nothing was written in since', async () => {
 const undo = vi.fn();
 const screen = await show(<textarea aria-label="Message" defaultValue="Half a thought"/>);
 toast('Archived', { action: { label: 'Undo', undoes: true, run: undo } }); await onPage();
 await expect.element(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
 const field = screen.getByRole('textbox', { name: 'Message' }).element();
 // With Shift it is a redo, and alone a letter.
 expect([undoKey(field, { shiftKey: true }), undoKey(field, { ctrlKey: false })]).toEqual([false, false]);
 expect(undo).not.toHaveBeenCalled();
 expect(undoKey(field)).toBe(true);
 expect(undo).toHaveBeenCalledTimes(1);
 // Pressed again it is the field's own.
 expect(undoKey(field)).toBe(false);
 expect(undo).toHaveBeenCalledTimes(1);
 // The next toast has it anew, from the page too, with ⌘, and on a keyboard that writes another letter there.
 toast('Done', { action: { label: 'Undo', undoes: true, run: undo } }); await expect.element(screen.getByRole('status')).toMatchTextContent(/Done/);
 expect(undoKey(document.body, { key: 'ئ', ctrlKey: false, metaKey: true })).toBe(true);
 expect(undo).toHaveBeenCalledTimes(2);
});

test('Ctrl+Z stays with a field written in since the toast came, with an open whiteboard, and with a toast whose button undoes nothing', async () => {
 const run = vi.fn();
 const screen = await show(<><textarea aria-label="Message"/><button type="button">Elsewhere</button><div className="wb-beside"><button type="button">Node</button></div></>);
 toast('Archived', { action: { label: 'Undo', undoes: true, run } }); await onPage();
 const node = screen.getByRole('button', { name: 'Node' }).element();
 expect(undoKey(node)).toBe(false);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'New words');
 expect(undoKey(field.element())).toBe(false);
 expect(run).not.toHaveBeenCalled();
 // Out of the field it is the toast's still.
 expect(undoKey(screen.getByRole('button', { name: 'Elsewhere' }).element())).toBe(true);
 expect(run).toHaveBeenCalledTimes(1);
 toast('The Task is done', { action: { label: 'Open', run } }); await expect.element(screen.getByRole('status')).toMatchTextContent(/The Task is done/);
 expect(undoKey(document.body)).toBe(false);
 expect(run).toHaveBeenCalledTimes(1);
});

test('on a phone, a short action stays whole beside a long line, and one that holds a long name wraps inside the screen (#4107)', async () => {
 const { innerWidth: width, innerHeight: height } = window;
 await page.viewport(390, 844);
 try {
  await show(null);
  const action = () => document.querySelector<HTMLElement>('.toast__act')!;
  const box = () => document.querySelector('.toast')!.getBoundingClientRect();
  const lines = () => { const words = document.createRange(); words.selectNodeContents(action()); return words.getClientRects(); };
  // Each short label is drawn on one line, beside a line long enough to wrap: the toast is taller than the label.
  for (const label of ['Reload', 'Open the chat']) {
   toast('You are no longer a member of this company.', { action: { label, run: () => {} } });
   await untilDrawn(() => document.querySelector('.toast__act')?.textContent === label, `the action ${label}`);
   expect(lines()).toHaveLength(1);
   expect(box().height).toBeGreaterThan(action().getBoundingClientRect().height * 1.5);
  }
  // "Open {Agent}" (app/agent-made.tsx) with a name that has no space to break at.
  const name = 'Abcdefghij'.repeat(6);
  toast(`${name} was made and shows in your agents`, { action: { label: `Open ${name}`, run: () => {} } });
  await untilDrawn(() => document.querySelector('.toast__act')?.textContent === `Open ${name}`, 'the action with the name');
  const outer = box(); const inner = action().getBoundingClientRect();
  expect(outer.left).toBeGreaterThanOrEqual(0);
  expect(outer.right).toBeLessThanOrEqual(390);
  expect(inner.left).toBeGreaterThanOrEqual(outer.left);
  expect(inner.right).toBeLessThanOrEqual(outer.right);
  // Its words too, not only its box, and it leaves the line beside it at least half of the toast.
  for (const line of lines()) { expect(line.left).toBeGreaterThanOrEqual(inner.left - 1); expect(line.right).toBeLessThanOrEqual(inner.right + 1); }
  expect(inner.width).toBeLessThanOrEqual(outer.width / 2);
 } finally { await page.viewport(width, height); }
});

// #5792: a page of the other door loads in this one's place, and what was said on the way there is said there (lib/quiet-moment.ts handsOn).
test('what a toast says is handed to the page that loads in this one\'s place, and one with a button ends with the page that can press it', async () => {
 const key = `${window.name}|gtmworks:handed-on`;
 const said = () => { sessionStorage.removeItem(key); window.dispatchEvent(new PageTransitionEvent('pagehide')); return (JSON.parse(sessionStorage.getItem(key) ?? '{}') as { over?: Record<string, unknown> }).over?.toast; };
 try {
  await show(); expect(said()).toBeUndefined();
  toast('Moved to Doing'); await onPage(); expect(said()).toMatchObject({ text: 'Moved to Doing', icon: 'check' });
  toast('Archived', { action: { label: 'Undo', run: () => {} } }); await expect.poll(said).toBeUndefined();
 } finally { sessionStorage.removeItem(key); }
});
