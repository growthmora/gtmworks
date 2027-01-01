import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { useTaskSteps } from '@/app/task-steps';
import { openPage } from '@/app/beside-store';

// #5278: a Task opened over the Kanban board or Inbox is a step of the browser's history (#835), and the page answers while
// a closing's step back is on its way. The page here draws the address a moment after it changed, as the router does.
const address = () => new URLSearchParams(location.search).get('card');
const base = '/tasks?board=default', at = (id: string) => `${base}&card=${id}`;
const elsewhere = '/numbers';
function Page({ slow = 30 }: { slow?: number }) {
 const [open, setOpen] = useState(address); const [page, setPage] = useState('');
 // Another page, as both routers open one: it comes a moment after the press, and a step of the history meanwhile drops it.
 const go = (event?: MouseEvent) => {
  event?.preventDefault();
  const dropped = () => { clearTimeout(comes); };
  const comes = setTimeout(() => { removeEventListener('popstate', dropped); history.pushState(null, '', elsewhere); setPage(elsewhere); }, slow);
  addEventListener('popstate', dropped, { once: true });
 };
 useEffect(() => {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const moved = () => { timers.add(setTimeout(() => setOpen(address()), slow)); };
  const patched = (['pushState', 'replaceState'] as const).map(name => {
   const was = history[name]; history[name] = function (this: History, ...args: Parameters<History['pushState']>) { was.apply(this, args); moved(); };
   return () => { history[name] = was; };
  });
  window.addEventListener('popstate', moved);
  return () => { window.removeEventListener('popstate', moved); patched.forEach(undo => undo()); timers.forEach(clearTimeout); };
 }, [slow]);
 const steps = useTaskSteps(open, base);
 return <div><p role="status">{page || (open ?? 'board')}</p>
  {['one', 'two'].map(id => <button key={id} type="button" onClick={() => steps.show(at(id))}>{id}</button>)}
  <button type="button" onClick={() => steps.back()}>close</button>
  <a href={elsewhere} onClick={go}><span>Numbers</span></a>
  <button type="button" onClick={() => openPage(elsewhere, () => go())}>key</button></div>;
}
const started = location.href;
beforeEach(() => { onTestFinished(() => { history.replaceState(null, '', started); }); });
const opened = async (from: string) => {
 history.pushState(null, '', from);
 const screen = await render(<Page/>);
 const press = (name: string) => (screen.getByRole('button', { name }).element() as HTMLElement).click();
 const status = screen.getByRole('status');
 return { screen, press, status };
};

test('a Task pressed while the closing\'s step back is on its way opens once the page has none, and Back closes it', async () => {
 const { press, status } = await opened(base);
 press('one');
 await expect.element(status).toHaveTextContent('one');
 // Both in one task: the browser goes back only after it.
 press('close'); press('two');
 await expect.element(status).toHaveTextContent('two');
 expect(address()).toBe('two');
 history.back();
 await expect.element(status).toHaveTextContent('board');
 expect(location.pathname + location.search).toBe(base);
});

test('closing goes back over every Task opened from the page, and from one a link opened to the page\'s own address', async () => {
 const { press, status } = await opened(at('linked'));
 press('one');
 await expect.element(status).toHaveTextContent('one');
 press('two');
 await expect.element(status).toHaveTextContent('two');
 press('close');
 await expect.element(status).toHaveTextContent('board');
 expect(location.pathname + location.search).toBe(base);
 // What a link opened has no step under it, and a Task pressed as it closes opens as well.
 history.replaceState(null, '', at('linked'));
 await expect.element(status).toHaveTextContent('linked');
 press('close'); press('one');
 await expect.element(status).toHaveTextContent('one');
 expect(address()).toBe('one');
});

test('a step back the browser never says has arrived holds no press for good', async () => {
 const { press, status } = await opened(base);
 press('one');
 await expect.element(status).toHaveTextContent('one');
 const go = vi.spyOn(history, 'go').mockImplementation(() => {}); onTestFinished(() => go.mockRestore());
 press('close'); press('two');
 await expect.element(status).toHaveTextContent('two');
});

test('a link to another page pressed while the closing\'s step back is on its way opens that page, over the board', async () => {
 const { screen, press, status } = await opened(base);
 press('one');
 await expect.element(status).toHaveTextContent('one');
 // Both in one task: the browser goes back only after it.
 press('close'); (screen.getByText('Numbers').element() as HTMLElement).click();
 await expect.element(status).toHaveTextContent(elsewhere);
 expect(location.pathname).toBe(elsewhere);
 history.back();
 await expect.poll(() => location.pathname + location.search).toBe(base);
});

// #5918: a key, a toast and the command search ask for a page with no link to press.
test('a page asked for with no link while the closing\'s step back is on its way opens once, over the board', async () => {
 const { press, status } = await opened(base);
 press('one');
 await expect.element(status).toHaveTextContent('one');
 press('close'); press('key');
 await expect.element(status).toHaveTextContent(elsewhere);
 expect(location.pathname).toBe(elsewhere);
 history.back();
 await expect.poll(() => location.pathname + location.search).toBe(base);
 // With no closing on its way it is opened at the press itself.
 const open = vi.fn(); openPage(elsewhere, open);
 expect(open.mock.calls).toEqual([[elsewhere]]);
});
