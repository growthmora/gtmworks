import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Board from '@/app/c/[slug]/[[...section]]/board';
import { rereadBoard, useBoard } from '@/app/board-read';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import { i18n, type Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/agents-test/work/kanban', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #3403: a person removed from the Company while its board is open. The board's next read answers 404 (app/api/board/route.ts:
// a person who is no Member finds no board), and the board says they are no longer a member of the Company, with a way
// home, and stops showing the board it last read; a read that fails for any other reason keeps the last read and says so.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
let company = '';
let companies = 0;
let answer: { status: number, body: object } = { status: 200, body: {} };
const columns = [{ key: 'todo', label: 'Todo', icon: '◻', dragTarget: true }, { key: 'done', label: 'Done', icon: '✓', dragTarget: true }];
const cards = [{ id: 't_0accf1e6', title: 'Excel course ad', column: 'todo', symbol: null, agent: null, comments: 0, line: null }];
const good = { status: 200, body: { cards, main: null, lines: [], columns, manual: { todo: ['done'], done: ['todo'] } } };
beforeEach(() => {
 company = `10000000-0000-0000-0000-${String(3403000 + ++companies).padStart(12, '0')}`;
 answer = good;
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string) => {
  const read = url.startsWith(`/api/board?company=${company}`);
  return new Response(JSON.stringify(read ? answer.body : {}), { status: read ? answer.status : 404, headers: { 'Content-Type': 'application/json' } });
 });
});
afterEach(() => { vi.unstubAllGlobals(); });
const showBoard = (language: Language) => render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}>
 <main className="content"><Board company={company} name="Agents Test" slug="agents-test" writer me="p-1"/></main></LooksProvider></LanguageProvider>);

test.each(['en', 'ar'] as const)('in the %s interface a read answering 404 after a good one says the person is no longer a member and shows no Task', async language => {
 const { t } = i18n(language);
 await showBoard(language);
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
 const home = page.getByRole('link', { name: t('boardNotMemberHome') });
 await expect.element(home).toHaveAttribute('href', '/');
 expect(document.querySelector('[data-card]'), 'the board it last read is gone').toBeNull();
 expect(document.body.textContent).not.toContain('Excel course ad');
 expect(document.body.textContent).not.toContain(t('boardRefreshFailed'));
 // A read that then fails (the Engine down, the network gone) knows nothing new: the line stays.
 answer = { status: 503, body: { error: 'boardUnreachable' } };
 rereadBoard(company);
 await new Promise(done => setTimeout(done, 300));
 await expect.element(page.getByRole('alert')).toHaveTextContent(`${t('boardNotMember', 'Agents Test')} ${t('boardNotMemberHome')}`);
});

test('a read that fails for another reason keeps the last read and says it could not refresh', async () => {
 const { t } = i18n('en');
 await showBoard('en');
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
 answer = { status: 503, body: { error: 'boardUnreachable' } };
 rereadBoard(company);
 await expect.element(page.getByText(t('boardRefreshFailed'))).toBeVisible();
 await expect.element(page.getByText('Excel course ad')).toBeVisible();
});

// Code-review of #3403: a write's answer that lands after the read found the person no Member draws nothing, and a person
// added back sees the board again on the next read, with no reload.
function Writer({ onAccept }: { onAccept: (accept: ReturnType<typeof useBoard>['accept']) => void }) {
 const read = useBoard(company); onAccept(read.accept);
 return <p data-testid="state">{read.state}:{read.board?.cards.length ?? '-'}</p>;
}
test('a write answer landing after the removal does not draw the board again; a good read does', async () => {
 let accept: ReturnType<typeof useBoard>['accept'] = () => {};
 const screen = await render(<Writer onAccept={given => { accept = given; }}/>);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read:1');
 answer = { status: 404, body: { error: 'boardNotFound' } };
 rereadBoard(company);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('gone:-');
 accept({ cards: cards as never, main: null });
 await new Promise(done => setTimeout(done, 100));
 await expect.element(screen.getByTestId('state')).toHaveTextContent('gone:-');
 answer = good;
 rereadBoard(company);
 await expect.element(screen.getByTestId('state')).toHaveTextContent('read:1');
});
