import { expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { AttentionStrip } from '@/app/board-attention';
import { BoardCardBody } from '@/app/board-card';
import type { BoardCard } from '@/app/board-read';

// #4457: what is the same on every row of a list is said once above it, or only on the row where it differs.
const ads = { id: '3b000000-0000-0000-0000-000000000011', name: 'Ads' };
const card = (more: Partial<BoardCard> = {}): BoardCard => ({ id: 't_0a4c0003', title: 'Meta Ads', column: 'blocked', symbol: null, agent: ads, comments: 0, createdAt: Date.now() / 1000, ...more });

test('a tile in an Agent\'s lane leaves the Agent to the lane\'s head, and a tile outside one names it', async () => {
 const screen = await render(<BoardCardBody card={card()} href="#t"/>);
 await expect.element(screen.getByText('Ads', { exact: true })).toBeVisible();
 await screen.rerender(<BoardCardBody card={card()} href="#t" inLane/>);
 await expect.element(screen.getByText('Ads', { exact: true })).not.toBeInTheDocument();
});

test('a state the column\'s name says is not drawn again on its tiles; one that differs from it is', async () => {
 const screen = await render(<BoardCardBody card={card({ column: 'running', symbol: { kind: 'working' } })} href="#t"/>);
 expect(screen.container.querySelector('[data-sym]')).toBeNull();
 await screen.rerender(<BoardCardBody card={card({ column: 'scheduled', symbol: { kind: 'stopped' } })} href="#t"/>);
 await expect.element(screen.getByRole('img', { name: 'Stopped' })).toBeVisible();
});

test('a question that waits on the reader is said once, by its symbol; one that waits on someone else is not in the waiting colour', async () => {
 const screen = await render(<BoardCardBody card={card({ symbol: { kind: 'question' }, waits: { mine: true } } as Partial<BoardCard>)} href="#t"/>);
 const mine = screen.getByRole('img', { name: 'Waiting on your answer' });
 await expect.element(mine).toHaveClass('sym--wait');
 expect(screen.container.textContent).not.toContain('Waiting on');
 await screen.rerender(<BoardCardBody card={card({ symbol: { kind: 'question' }, waits: null } as Partial<BoardCard>)} href="#t"/>);
 await expect.element(screen.getByRole('img', { name: 'Has a question' })).toHaveClass('sym--mute');
});

test('the attention list draws a severity on its rows only when the rows differ in it, and a row\'s title opens its Task', async () => {
 const warned = (id: string, severity: 'warning' | 'error') => card({ id, title: `Task ${id}`, warnings: { count: 1, severity, kinds: [], latestAt: 1 } } as Partial<BoardCard>);
 const opened: string[] = [];
 const strip = (cards: BoardCard[]) => <AttentionStrip cards={cards} dismissed={false} onDismiss={() => {}} onOpen={id => opened.push(id)}/>;
 const screen = await render(strip([warned('a', 'error'), warned('b', 'error')]));
 await screen.getByRole('button', { name: 'Show', exact: true }).click();
 await expect.poll(() => screen.getByRole('listitem').elements().length).toBe(2);
 expect(screen.getByRole('img').elements()).toHaveLength(0);
 await screen.getByRole('button', { name: 'Open Task b' }).click();
 expect(opened).toEqual(['b']);
 await screen.rerender(strip([warned('a', 'error'), warned('b', 'warning')]));
 await expect.poll(() => screen.getByRole('img').elements().length).toBe(2);
});

test('an archive confirmation says what stops once above its lines, one group for each kind, and each line is a title and its Agent', async () => {
 const heads = { run: 'An Agent stops working on:', question: 'An Agent’s question closes unanswered on:', permission: 'p', hand: 'h', approval: 'a' };
 const stops = [...Array.from({ length: 15 }, (_, n) => ({ about: `q${n}`, title: `Question ${n}`, kind: 'question' as const, agent_id: ads.id, agent: 'Ads' })),
  { about: 'r', title: 'Reel', kind: 'run' as const, agent_id: ads.id, agent: 'Ads' }];
 const screen = await render(<ArchiveConfirm stops={stops} heading="Archive 16 tasks?" heads={heads} confirm={async () => {}} cancel={() => {}}/>);
 await expect.poll(() => screen.getByRole('listitem').elements().length).toBe(16);
 expect(screen.getByText(heads.question).elements()).toHaveLength(1);
 expect(screen.getByRole('region', { name: heads.run }).getByRole('listitem').elements().map(row => row.textContent)).toEqual(['“Reel” · Ads']);
});
