import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useBoard, useEveryBoardCards } from '@/app/board-read';

// #4510: every page reads the Company's boards, and read them a second time as the live stream opened, in case a change came
// between. The server names the moment from which a read holds every change; only a read that began before it is made again.
class Socket extends EventTarget {
 static opened: Socket[] = [];
 readyState = 0;
 constructor() { super(); Socket.opened.push(this); }
 say(message: object) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) })); }
 close() { this.readyState = 3; }
}
let asked: ((at: number) => void)[] = [];
const settled = () => new Promise(done => setTimeout(done, 50));
beforeEach(() => {
 Socket.opened = []; asked = [];
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', () => new Promise<Response>(done => { asked.push(at => done(Response.json({ at, cards: [], main: null, boards: [{ slug: 'default', name: 'Default' }], lines: [], columns: [], manual: {} }))); }));
});
afterEach(() => { vi.unstubAllGlobals(); });

function Every({ company }: { company: string }) { return <p data-state>{useEveryBoardCards(company).state}</p>; }
function One({ company }: { company: string }) { return <p data-state>{useBoard(company).state}</p>; }

test('a read that began after the stream\'s moment is not made again; one that began before it is, once', async () => {
 await render(<Every company="10000000-0000-0000-0000-000000451001"/>);
 await expect.poll(() => asked.length).toBe(1);
 asked[0](2000);
 await expect.poll(() => Socket.opened.length).toBe(1);
 Socket.opened[0].say({ stream: 'open', since: 1500 });
 await settled();
 expect(asked.length, 'nothing came between').toBe(1);
 // The stream was cut and followed again: a change may have come meanwhile.
 Socket.opened[0].say({ stream: 'down' });
 Socket.opened[0].say({ stream: 'open', since: 3000 });
 await expect.poll(() => asked.length).toBe(2);
 asked[1](2990);
 await settled();
 expect(asked.length, 'a read asked once the stream was open is enough').toBe(2);
 // A server that names no moment, and a change: read again.
 Socket.opened[0].say({ changed: ['t_0000aaaa'] });
 await expect.poll(() => asked.length).toBe(3);
});

test('a stream that opens while the board is being read waits for the answer to say when that read began', async () => {
 await render(<One company="10000000-0000-0000-0000-000000451002"/>);
 await expect.poll(() => asked.length).toBe(1);
 Socket.opened[0].say({ stream: 'open', since: 1500 });
 asked[0](1600);
 await settled();
 expect(asked.length).toBe(1);
 const second = await render(<One company="10000000-0000-0000-0000-000000451003"/>);
 await expect.poll(() => asked.length).toBe(2);
 Socket.opened[1].say({ stream: 'open', since: 1500 });
 asked[1](1400);
 await expect.poll(() => asked.length, { message: 'it began before the stream was open' }).toBe(3);
 await second.unmount();
});
