import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { BoardCardBody, BoardCardTile } from '@/app/board-card';
import type { BoardCard } from '@/app/board-read';

// #4908: what a tile says of its Run, its block and who will take it, each beside its name for assistive technology.
const now = Date.parse('2026-11-02T09:00:00Z');
const running: BoardCard = { id: 't_0a4c0003', title: 'Meta Ads', column: 'running', symbol: { kind: 'working' }, agent: { id: 'a1', name: 'Ads' }, comments: 0, createdAt: now / 1000 - 9 * 86_400, runAt: now / 1000 - 40, quiet: false };
const columnName = (column: string) => column;
afterEach(() => { vi.useRealTimers(); });

test('a Running tile counts how long its Run has worked, in place of how long ago the Task was made', async () => {
 vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
 const screen = await render(<BoardCardBody card={running} href="#t"/>);
 const clock = () => screen.container.querySelector('.kt-age');
 expect(clock()?.textContent).toBe('<1 min');
 await vi.advanceTimersByTimeAsync(12 * 60_000);
 await vi.waitFor(() => expect(clock()?.textContent).toBe('12 min'));
 expect(clock()?.getAttribute('title')).toBe('Working for 12 min');
 await vi.advanceTimersByTimeAsync(2 * 3_600_000);
 await vi.waitFor(() => expect(clock()?.textContent).toBe('2 hr'));
 expect(screen.container.querySelectorAll('.kt-age')).toHaveLength(1);
});

test('a Run the Engine has not heard from says it is quiet, once, in place of stale', async () => {
 const screen = await render(<BoardCardTile card={{ ...running, quiet: true, stale: 'amber' }} href="#t" columnName={columnName}/>);
 const tags = [...screen.container.querySelectorAll('.kt-tag')].map(tag => tag.textContent);
 expect(tags).toEqual(['Quiet']);
 expect(screen.getByRole('article').element().getAttribute('aria-label')).toContain('Quiet');
});

test('a blocked tile says what kind of block holds it, once: a question by its symbol, any other by its words', async () => {
 const blocked: BoardCard = { ...running, column: 'blocked', symbol: { kind: 'question' }, runAt: null };
 for (const [blockKind, words] of [['needs_input', ''], ['capability', 'Out of its reach'], ['transient', 'Hit an error'], ['dependency', 'Waits for work'], [null, '']] as const) {
  const screen = await render(<BoardCardTile card={{ ...blocked, blockKind }} href="#t" columnName={columnName}/>);
  expect(screen.container.querySelector('.kt-block')?.textContent ?? '', String(blockKind)).toBe(words);
  const name = screen.getByRole('article').element().getAttribute('aria-label');
  expect(name).toContain(words); expect(name?.includes('Has a question'), String(blockKind)).toBe(!words);
  expect(screen.container.querySelectorAll('[data-sym="question"]'), String(blockKind)).toHaveLength(words ? 0 : 1);
  await screen.unmount();
 }
});

test('a Ready Task with no Agent names the default Agent that will take it, and says it needs one only when there is none', async () => {
 const loose: BoardCard = { ...running, column: 'ready', symbol: null, agent: null, runAt: null };
 const said = async (card: BoardCard) => { const screen = await render(<BoardCardTile card={card} href="#t" columnName={columnName}/>); const text = screen.container.querySelector('.kcard__foot')?.textContent ?? ''; await screen.unmount(); return text; };
 expect(await said({ ...loose, needsAssignee: true, taker: null })).toContain('Needs an Agent');
 const named = await said({ ...loose, needsAssignee: false, taker: { id: 'a1', name: 'Ads' } });
 expect(named).toContain('Goes to Ads'); expect(named).not.toContain('Needs an Agent');
 expect(await said({ ...loose, needsAssignee: false, taker: { id: '', name: '' } })).toContain('Goes to the default Agent');
});

// The first line of what a Task says waits in its title's tooltip: drawn on every tile it crowded a full board.
test('a tile\'s title says the first line of the Task\'s result, else its latest summary, else its description, as its tooltip', async () => {
 const tip = async (card: BoardCard) => { const screen = await render(<BoardCardBody card={card} href="#t"/>); const title = screen.getByRole('link').element().getAttribute('title'); await screen.unmount(); return title; };
 const words = { description: '\n## Three ads for the **course**\nMore', summary: 'Two drafted.\nMore', result: '- Three ads are live.' };
 expect(await tip({ ...running, ...words })).toBe('Three ads are live.');
 expect(await tip({ ...running, ...words, result: '' })).toBe('Two drafted.');
 expect(await tip({ ...running, description: words.description })).toBe('Three ads for the course');
 expect(await tip(running)).toBeNull();
});
