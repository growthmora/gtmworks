import { useSyncExternalStore } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { PageKeys } from '@/app/page-keys';
import { earlyEnterBox } from '@/lib/early-enter';
import '@/app/globals.css';
import '@/app/shell.css';

// #5373: a page that opens has the keyboard, though it scrolls in a box of its own: the browser's keys move it, and Tab begins in it.
const router = vi.hoisted(() => ({ at: '/c/nile/home', told: new Set<() => void>() }));
const useAddress = () => useSyncExternalStore(told => { router.told.add(told); return () => router.told.delete(told); }, () => router.at);
vi.mock('next/navigation', () => ({ usePathname: () => useAddress() }));
const open = (to: string) => { router.at = to; for (const each of router.told) each(); };
beforeEach(() => { router.at = '/c/nile/home'; });

const tall = (words: string) => <div style={{ height: 3000 }}>{words}</div>;
function App() {
 const at = useAddress();
 return <div className="gw" style={{ display: 'flex', width: 400 }}>
  <nav id="sidebar" style={{ width: 100, height: 300, overflow: 'auto' }}>
   {['log', 'numbers'].map(page => <a key={page} href={`#${page}`} style={{ display: 'block' }} onClick={event => { event.preventDefault(); open(`/c/nile/${page}`); }}>{page}</a>)}
   <button type="button">More chats</button>{tall('chats')}
  </nav>
  <div style={{ width: 300 }}><button type="button" id="head">New task</button>
   <div className="app-content" key={at} style={{ height: 300, overflow: 'auto' }}>
    <div data-testid="page" style={{ height: 300, overflow: 'auto' }}>
     <button type="button">First of {at.split('/')[3]}</button><input aria-label="Filter"/>
     <div data-testid="list" style={{ width: 120, height: 100, overflow: 'auto' }}><button type="button">In a list</button>{tall('rows')}</div>{tall('what is read')}
    </div>
   </div>
  </div>
 </div>;
}
const draw = () => render(<><PageKeys/><App/></>);
const seen = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const link = (name: string) => [...document.querySelectorAll('a')].find(one => one.textContent === name)!;
const button = (name: string) => [...document.querySelectorAll('button')].find(one => one.textContent === name)!;
const has = () => document.activeElement?.textContent;
/** Long enough for a key's scroll to have begun. */
const settled = () => new Promise(done => setTimeout(done, 250));

test('the browser’s own keys scroll a page opened by a press on its link, or from nowhere, at once', async () => {
 await draw(); await userEvent.click(link('log')); await vi.waitFor(() => expect(button('First of log')).toBeTruthy());
 await userEvent.keyboard('{PageDown}'); await expect.poll(() => seen('page').scrollTop).toBeGreaterThan(200); const first = seen('page').scrollTop;
 expect(getComputedStyle(document.activeElement!).outlineStyle).toBe('none');
 await userEvent.keyboard(' '); await expect.poll(() => seen('page').scrollTop).toBeGreaterThan(first);
 await userEvent.keyboard('{Home}'); await expect.poll(() => seen('page').scrollTop).toBe(0);
 // The page is no control: once the focus is elsewhere nothing is left on it.
 await userEvent.click(button('First of log')); expect([seen('page').hasAttribute('tabindex'), seen('page').hasAttribute('data-has-keys')]).toEqual([false, false]);
 // From the search box, which leaves the focus on nothing.
 open('/c/nile/numbers'); await vi.waitFor(() => expect(button('First of numbers')).toBeTruthy()); expect(document.activeElement).toBe(document.body);
 await userEvent.keyboard('{ArrowDown}'); await expect.poll(() => seen('page').scrollTop).toBeGreaterThan(0);
 await userEvent.keyboard('{End}'); await expect.poll(() => seen('page').scrollTop).toBeGreaterThan(2500);
});

test('Tab goes to the first thing on the page that opened, once', async () => {
 await draw(); await userEvent.click(link('log')); await vi.waitFor(() => expect(button('First of log')).toBeTruthy());
 await userEvent.tab(); expect(has()).toBe('First of log');
 link('log').focus(); await userEvent.tab(); expect(has()).toBe('numbers');
 // Back out of it goes to what stands before the page.
 await userEvent.click(link('numbers')); await vi.waitFor(() => expect(button('First of numbers')).toBeTruthy());
 await userEvent.tab(); await userEvent.tab({ shift: true }); expect(has()).toBe('New task');
});

test('a page loaded from its address, Shift+Tab, and a row of the side panel opened by its key go on as they did', async () => {
 await draw(); await userEvent.tab(); expect(has()).toBe('log'); await userEvent.tab(); expect(has()).toBe('numbers');
 await userEvent.keyboard('{Enter}'); await vi.waitFor(() => expect(button('First of numbers')).toBeTruthy());
 // Along the list by the keys that scroll too, and by Tab.
 const side = document.querySelector<HTMLElement>('#sidebar')!; await userEvent.keyboard('{PageDown}'); await expect.poll(() => side.scrollTop).toBeGreaterThan(0); expect(seen('page').scrollTop).toBe(0);
 await userEvent.tab(); expect(has()).toBe('More chats');
 // A control reached by Tab is not left for the page.
 await userEvent.tab(); expect(has()).toBe('New task'); await userEvent.keyboard('{PageDown}'); await settled(); expect([has(), seen('page').scrollTop]).toEqual(['New task', 0]);
 await userEvent.click(link('numbers')); open('/c/nile/log'); await vi.waitFor(() => expect(button('First of log')).toBeTruthy());
 await userEvent.tab({ shift: true }); expect(has()).toBe('log');
});

test('a field, a dialog, a list that scrolls and a pressed button keep their own keys', async () => {
 await draw(); open('/c/nile/log'); await vi.waitFor(() => expect(button('First of log')).toBeTruthy());
 const page = seen('page');
 await userEvent.click(document.querySelector('input')!); await userEvent.keyboard('a b{Home}c '); await settled();
 expect([page.scrollTop, document.querySelector('input')!.value]).toEqual([0, 'c a b']);
 // What scrolls by itself is moved by its own: a list on the page, and the side panel, pressed on a button or on their words.
 await userEvent.click(button('In a list')); await userEvent.keyboard('{PageDown}'); await expect.poll(() => seen('list').scrollTop).toBeGreaterThan(0); expect(page.scrollTop).toBe(0);
 const side = document.querySelector<HTMLElement>('#sidebar')!; await userEvent.click(button('More chats')); await userEvent.keyboard('{PageDown}'); await expect.poll(() => side.scrollTop).toBeGreaterThan(0); expect(page.scrollTop).toBe(0);
 // Space presses the button pressed last; PageDown, which no button has, is the page's.
 const pressed = vi.fn(); button('New task').addEventListener('click', pressed); await userEvent.click(button('New task')); await userEvent.keyboard(' '); expect(pressed).toHaveBeenCalledTimes(2); await settled(); expect(page.scrollTop).toBe(0);
 const dialog = document.createElement('dialog'); document.body.append(dialog); dialog.show(); (document.activeElement as HTMLElement).blur(); await userEvent.keyboard('{PageDown}'); await settled(); expect(page.scrollTop).toBe(0); dialog.remove();
 await userEvent.keyboard('{PageDown}'); await expect.poll(() => page.scrollTop).toBeGreaterThan(200);
});

test('PageUp and PageDown in the message box turn the chat, and move in words longer than the box', async () => {
 await render(<><PageKeys/><div className="chat"><div className="transcript" style={{ height: 300, overflow: 'auto' }}>{tall('an answer')}</div><textarea {...{ [earlyEnterBox]: '' }} aria-label="Message" style={{ height: 60 }}/></div></>);
 const view = document.querySelector<HTMLElement>('.transcript')!, field = document.querySelector('textarea')!; view.scrollTop = 2700;
 await userEvent.click(field); await userEvent.keyboard('Shorter'); field.setSelectionRange(3, 3);
 await userEvent.keyboard('{PageUp}{PageUp}'); await expect.poll(() => view.scrollTop).toBe(2175);
 expect([document.activeElement, field.selectionStart, field.value]).toEqual([field, 3, 'Shorter']);
 await userEvent.keyboard('{PageDown}'); await expect.poll(() => view.scrollTop).toBeGreaterThan(2400);
 await userEvent.fill(field, 'a line\n'.repeat(40)); await expect.poll(() => view.scrollTop).toBe(2438); field.scrollTop = field.scrollHeight;
 await userEvent.keyboard('{PageUp}'); await settled(); expect(field.selectionStart).toBeLessThan(field.value.length); expect(view.scrollTop).toBe(2438);
});
