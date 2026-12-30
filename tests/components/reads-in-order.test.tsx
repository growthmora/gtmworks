import { useEffect, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import BoardSwitcher from '@/app/board-switcher';
import { boardChoice } from '@/app/board-read';
import { ShellBell } from '@/app/shell-bell';
import { ToastHost } from '@/app/toast';
import { ReadRegion, useReads } from '@/app/settled';
import { settled } from '../settled';
import { holdReads } from './held-reads';
import '@/app/globals.css';
import '@/app/tokens.css';

// The one door a screen's reads go through (#4455, #4772, ADR 0063: lib/read-order.ts `ask` and `take`, app/settled.tsx
// `useReads`), with the answers of two reads landed in each order, and the Kanban board's switcher that did not use it.
afterEach(() => { vi.unstubAllGlobals(); });

// A screen that reads a name as it is drawn, again on a press, and once more for another question.
function Names({ of }: { of: string }) {
 const [reads, busy] = useReads(true); const [name, setName] = useState('none');
 const ask = () => reads.ask(signal => fetch(`/names/${of}`, { signal }).then(async answer => answer.ok ? (await answer.json()).name as string : null), setName, { failed: () => setName('failed') });
 useEffect(() => reads.ask(signal => fetch(`/names/${of}`, { signal }).then(async answer => answer.ok ? (await answer.json()).name as string : null), setName, { failed: () => setName('failed') }), [reads, of]);
 return <p data-name data-busy={busy}>{name}<button onClick={ask}>Again</button><button onClick={reads.fence}>Changed</button></p>;
}
const region = () => document.querySelector('[data-region]')!;
const name = () => document.querySelector('[data-name]')!.firstChild!.textContent;
const draw = (of = 'a') => render(<ReadRegion data-region><Names of={of}/></ReadRegion>);

test('an older answer that lands last is not drawn, and one that lands first is replaced', async () => {
 for (const olderLast of [true, false]) {
  const held = holdReads(); const screen = await draw();
  const first = await held.nth('/names/a', 1);
  await screen.getByRole('button', { name: 'Again' }).click();
  const second = await held.nth('/names/a', 2);
  if (olderLast) { second.answer({ name: 'newer' }); await expect.poll(name).toBe('newer'); first.answer({ name: 'older' }); }
  else { first.answer({ name: 'older' }); await expect.poll(name).toBe('older'); second.answer({ name: 'newer' }); }
  await settled(region(), 'the names');
  expect(name(), olderLast ? 'older last' : 'older first').toBe('newer');
  await screen.unmount();
 }
});

test('the region is busy from the first frame until every read is answered or let go', async () => {
 const held = holdReads(); const screen = await draw();
 expect(region().getAttribute('aria-busy'), 'before any answer').toBe('true');
 const first = await held.nth('/names/a', 1);
 await screen.getByRole('button', { name: 'Again' }).click();
 (await held.nth('/names/a', 2)).answer({ name: 'newer' });
 await expect.poll(name).toBe('newer');
 expect(region().getAttribute('aria-busy'), 'the first read is still out').toBe('true');
 first.fail();
 await settled(region(), 'the names');
 expect(name(), 'a read that failed after a newer answer says nothing').toBe('newer');
});

test('a read asked before a change, or for another question, is dropped, and a read that fails says so', async () => {
 const held = holdReads(); const screen = await draw();
 const before = await held.nth('/names/a', 1);
 await screen.getByRole('button', { name: 'Changed' }).click();
 before.answer({ name: 'from before the change' });
 await settled(region(), 'the names');
 expect(name()).toBe('none');
 await screen.getByRole('button', { name: 'Again' }).click();
 const asked = await held.nth('/names/a', 2);
 await screen.rerender(<ReadRegion data-region><Names of="b"/></ReadRegion>);
 (await held.nth('/names/b', 1)).answer({}, 500);
 await expect.poll(name).toBe('failed');
 asked.answer({ name: 'of a' });
 await settled(region(), 'the names');
 expect(name(), 'the read of a was asked before b\'s, which failed').toBe('of a');
});

// The Kanban board's switcher reads the list as the page is drawn, on each choice and after each change. A list asked before a
// board was made does not hold it, and the switcher sends a person whose board is not in the list to the default one.
test('a list of boards asked before a board was made, landing last, does not send the person back to the default board', async () => {
 const company = '10000000-0000-0000-0000-000000004455';
 const board = (slug: string, title = slug) => ({ slug, name: title, total: 0 });
 const held = holdReads();
 await render(<div className="gw"><BoardSwitcher company={company} manage/></div>);
 const drawn = await held.nth('/api/board/boards', 1);
 drawn.answer({ boards: [board('default')] });
 await page.getByRole('button', { name: 'Boards: default' }).click();
 // The dialog's own read stays out until everything after it has landed.
 const older = await held.nth('/api/board/boards', 2);
 await page.getByRole('button', { name: 'New board' }).click();
 await page.getByLabelText('Board name').fill('Launch');
 await page.getByRole('button', { name: 'Make board' }).click();
 (await held.nth('/api/board/boards', 1, 'POST')).answer({ board: board('launch', 'Launch') });
 (await held.nth('/api/board/boards', 3)).answer({ boards: [board('default'), board('launch', 'Launch')] });
 await expect.poll(() => boardChoice(company)).toBe('launch');
 (await held.nth('/api/board/boards', 4)).answer({ boards: [board('default'), board('launch', 'Launch')] });
 older.answer({ boards: [board('default')] });
 // The board made is opened, and its window closed with it (#4908). A read asked after it, whose answer is seen, so the older
 // one has landed by then.
 await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
 const reads = held.of('/api/board/boards').length;
 await page.getByRole('button', { name: /^Boards:/ }).click();
 (await held.nth('/api/board/boards', reads + 1)).answer({ boards: [board('default'), { ...board('launch', 'Launch'), total: 7 }] });
 await expect.element(page.getByTitle('7 tasks')).toBeVisible();
 expect(boardChoice(company)).toBe('launch');
});

// The bell counts each minute, when the window comes back and when a notification was read elsewhere, so a count is often on its
// way as a person marks what they read.
test('a count of notifications asked before they were marked read, landing last, does not put the number back up', async () => {
 const at = new Date().toISOString(), board = { id: 'b1', name: 'Content Calendar' };
 const note = { id: 3, kind: 'mentioned', at, read: false, board, card: { id: 'c1', name: 'Launch email' }, actor: { name: 'Mona' }, about: {} };
 const held = holdReads(); await page.viewport(1440, 900);
 await render(<><ToastHost/><ShellBell slug="acme" plan="plan"/></>);
 const readElsewhere = () => window.dispatchEvent(new Event('inbox:read'));
 readElsewhere();
 await (await held.nth('notifications?unread=1', 1)).answer({ unread: 1, notifications: [note] });
 await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
 await expect.poll(() => held.asked.some(one => one.url.endsWith('/notifications?')), { message: 'the panel reads its list' }).toBe(true);
 await held.asked.find(one => one.url.endsWith('/notifications?'))!.answer({ unread: 1, notifications: [note] });
 const counts = held.of('notifications?unread=1').length;
 readElsewhere();
 const older = await held.nth('notifications?unread=1', counts + 1);
 await page.getByRole('button', { name: 'Mark all as read' }).click();
 await (await held.nth('notifications/read', 1, 'POST')).answer({ unread: 0, marked: [3] });
 await expect.element(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
 await older.answer({ unread: 1, notifications: [note] });
 await expect.element(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
 expect(document.querySelector('[aria-label="Notifications, 1 unread"]')).toBeNull();
});
