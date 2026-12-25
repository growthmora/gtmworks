import { useEffect } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { rereadBoard, useBoard, type Board } from '@/app/board-read';

// #4210 (ADR 0063): a Task moved on the Kanban board while the board is being read stays where it was moved. The read was
// asked before the move was saved, so its answer, landing after the move's, is older and is not drawn: the board is read again.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
afterEach(() => { vi.unstubAllGlobals(); });
const company = '10000000-0000-0000-0000-000004200001';
const boardWith = (column: string): Board => ({ cards: [{ id: 't_0a4c0002', title: 'Meta Ads', column, symbol: null, agent: null, comments: 0 }], main: null, lines: [], columns: [], manual: {} });

function Shown({ held, of = company }: { held: (accept: (board: Board, at?: number) => void) => void, of?: string }) {
 const read = useBoard(of);
 useEffect(() => { held(read.accept); }, [held, read.accept]);
 return <p data-shown>{read.board?.cards[0]?.column ?? ''}</p>;
}

test('a read asked before a move and landing after its answer does not put the Task back (#4210)', async () => {
 const asked: ((board: Board) => void)[] = [];
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', () => new Promise<Response>(done => { asked.push(board => done(Response.json(board))); }));
 let accept: (board: Board) => void = () => {};
 const held = (given: typeof accept) => { accept = given; };
 const screen = await render(<Shown held={held}/>);
 const shown = () => screen.container.querySelector('[data-shown]')?.textContent;
 await expect.poll(() => asked.length).toBe(1);
 asked[0](boardWith('todo'));
 await expect.poll(shown).toBe('todo');
 // Read again (the window came back to the page), and the Task moved before that read is answered.
 rereadBoard(company);
 await expect.poll(() => asked.length).toBe(2);
 accept(boardWith('done'));
 await expect.poll(shown).toBe('done');
 asked[1](boardWith('todo'));
 await expect.poll(() => asked.length, { message: 'the board is read again' }).toBe(3);
 expect(shown(), 'the older answer is not drawn').toBe('done');
 asked[2](boardWith('review'));
 await expect.poll(shown).toBe('review');
});

// #4455: a Task is given another to wait for and moved right after, and the first write's answer lands last. It was read
// before the move was saved, so drawing it put the Task back where it was, under a toast that said it had moved.
test('of two writes whose answers cross on their way, the board keeps the one read later, and reads once more (#4455)', async () => {
 const asked: ((board: Board & { at: number }) => void)[] = [];
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', () => new Promise<Response>(done => { asked.push(board => done(Response.json(board))); }));
 let accept: (board: Board, at?: number) => void = () => {};
 const held = (given: typeof accept) => { accept = given; };
 const screen = await render(<Shown held={held} of="10000000-0000-0000-0000-000004455001"/>);
 const shown = () => screen.container.querySelector('[data-shown]')?.textContent;
 await expect.poll(() => asked.length).toBe(1);
 asked[0]({ ...boardWith('todo'), at: 100 });
 await expect.poll(shown).toBe('todo');
 accept(boardWith('done'), 300);
 await expect.poll(shown).toBe('done');
 accept(boardWith('ready'), 200);
 await expect.poll(() => asked.length, { message: 'the board is read again' }).toBe(2);
 expect(shown(), 'the answer read before the move is not drawn').toBe('done');
 // The same for a write's answer overtaken by a read the Engine's own change asked for.
 asked[1]({ ...boardWith('review'), at: 400 });
 await expect.poll(shown).toBe('review');
 accept(boardWith('done'), 350);
 await expect.poll(() => asked.length).toBe(3);
 expect(shown(), 'an answer read before the read drawn now is not drawn').toBe('review');
 accept(boardWith('done'), 500);
 await expect.poll(shown, { message: 'an answer read later is drawn' }).toBe('done');
});
