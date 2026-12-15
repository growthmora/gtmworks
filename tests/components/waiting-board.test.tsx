import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import Board, { type BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import Waiting from '@/app/c/[slug]/[[...section]]/waiting';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { WaitingItem } from '@/lib/approval-queue';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/approvals', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// The Kanban board and "Waiting on you" (spec #2118, #2154): the board's columns are the Engine's own workflow, and
// Waiting on you is its own page, never a column: it lists the reader's waiting Tasks and their other rows, not a Task
// that waits on someone else. The board's live socket is stood in for by one that never opens.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
const columns = [
 { key: 'triage', label: 'Triage', icon: '◇', dragTarget: true }, { key: 'todo', label: 'Todo', icon: '◻', dragTarget: true },
 { key: 'scheduled', label: 'Scheduled', icon: '⏱', dragTarget: false }, { key: 'ready', label: 'Ready', icon: '▶', dragTarget: true },
 { key: 'running', label: 'Running', icon: '●', dragTarget: false }, { key: 'blocked', label: 'Blocked', icon: '⊘', dragTarget: true },
 { key: 'review', label: 'Review', icon: '◎', dragTarget: false }, { key: 'done', label: 'Done', icon: '✓', dragTarget: true },
];
const manual = { ready: ['triage', 'todo', 'blocked', 'done'], blocked: ['ready', 'done'], done: ['triage', 'todo', 'ready'] };
const card = (more: Partial<BoardCard> & { id: string, title: string }): BoardCard =>
 ({ column: 'ready', symbol: null, agent: null, comments: 0, line: null, ...more });
const mine = card({ id: 't_mine', title: 'Which month?', column: 'blocked', symbol: { kind: 'question' }, waits: { mine: true, person: null } });
const theirs = card({ id: 't_theirs', title: 'Mona decides the copy', column: 'review', symbol: { kind: 'review' }, waits: { mine: false, person: { id: 'p-2', name: 'Mona' } } });
const planned = card({ id: 't_plan', title: 'December ad copy' });
const item: WaitingItem = { kind: 'test_kind', id: 9, title: 'Another kind', body: '', asked_by: '', card_id: null, conversation_id: null, created_at: '2026-12-10T09:00:00Z' };
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  const every=url.startsWith(`/api/board/every?company=${company}`), one=url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(every ? { cards: [mine, theirs, planned], boards: [{ slug: 'default', name: 'Default' }], columns, manual } : one ? { cards: [mine, theirs, planned], main: null, columns, manual } : {}), { status: every || one ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
 });
});
afterEach(() => { vi.unstubAllGlobals(); });
const show = (which: 'board' | 'waiting') => render(<LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }}><main className="content">
 {which === 'board' ? <Board company={company} name="RS Learning" slug="rs-learning" writer reviewer me="p-1"/> : <Waiting company={company} slug="rs-learning" writer reviewer me="p-1" items={[item]} people={{ slug: 'rs-learning' }}/>}
</main></LooksProvider></LanguageProvider>);

test('Waiting on you is its own page: the reader\'s waiting Tasks and their other rows, and no board column', async () => {
 const screen = await show('waiting');
 await expect.element(screen.getByRole('heading', { level: 1, name: 'Waiting on you' })).toBeVisible();
 await expect.element(screen.getByRole('article', { name: /^Which month\?/ })).toBeVisible();
 expect(document.querySelector('.col[data-column]')).toBeNull();
 expect(document.querySelector('.waiting-list')?.textContent).toContain('Another kind');
 expect(document.querySelector('.waiting-list')?.textContent).not.toContain('Mona decides the copy');
});

test('the board draws the Engine\'s eight columns in its order and with its labels, and every Task on it', async () => {
 const screen = await show('board');
 await expect.element(screen.getByRole('article', { name: /^Mona decides the copy/ })).toBeVisible();
 await expect.poll(() => [...document.querySelectorAll('#board-cols .col__name')].map(node => node.textContent)).toEqual(['Triage', 'Todo', 'Scheduled', 'Ready', 'Running', 'Blocked', 'Review', 'Done']);
 await expect.element(screen.getByRole('article', { name: /^Which month\?/ })).toBeVisible();
 await expect.element(screen.getByRole('article', { name: /^December ad copy/ })).toBeVisible();
 // A writer chooses Tasks with the box on each (#2160); the bulk bar counts them and "Select all visible" takes every Task shown.
 await screen.getByRole('checkbox', { name: /^Select Mona decides the copy/ }).click();
 await expect.element(screen.getByRole('region', { name: 'Selected tasks' })).toBeVisible();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('1 selected');
 await screen.getByRole('button', { name: 'Select all visible' }).click();
 await expect.poll(() => document.querySelector('.bbar__n b')?.textContent).toBe('3 selected');
});
