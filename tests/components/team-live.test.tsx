import { afterEach, expect, test, vi } from 'vitest';
import { useEffect } from 'react';
import { render } from 'vitest-browser-react';
import { useTeamLive } from '@/app/c/[slug]/team/[agent]/team-live';

// #2081: a Team chat page reads gtmworks's own live route for a Turn's Steps. A read that only says the Agent's Engine cannot
// be reached is a failed read: the page asks again slower each time, never twice a second for as long as it stays open.
const company = '10000000-0000-0000-0000-000000000001';
const agent = '30000000-0000-0000-0000-000000000001';
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn(), prefetch: vi.fn() }) }));
afterEach(() => { vi.unstubAllGlobals(); refresh.mockClear(); });

function Page() {
 const live = useTeamLive({ company, agent, ended: async () => 'read' });
 return <p data-testid="working">{String(live.working)}</p>;
}

test('a page on an Agent whose Engine cannot be reached does not ask the live route again at once, but slower each time', async () => {
 const asked = vi.fn(async (_url: string) => new Response('{"end":"unreachable"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
 vi.stubGlobal('fetch', asked);
 const screen = await render(<Page/>);
 await expect.element(screen.getByTestId('working')).toHaveTextContent('false');
 // The first read, then a pause of two seconds: a read every half second would have been asked three times by now.
 await new Promise(resolve => setTimeout(resolve, 1500));
 expect(asked).toHaveBeenCalledTimes(1);
 expect(String(asked.mock.calls[0][0])).toContain(`/api/team-chat-live?company=${company}&agent=${agent}`);
 await screen.unmount();
});

test('a read that carried a Turn is asked again at once when it ends, so the next Turn is drawn', async () => {
 const asked = vi.fn(async (_url: string) => new Response('{"beat":true}\n{"end":"none"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
 vi.stubGlobal('fetch', asked);
 const screen = await render(<Page/>);
 await vi.waitFor(() => expect(asked.mock.calls.length).toBeGreaterThanOrEqual(2), { timeout: 3000 });
 await screen.unmount();
});

// A Turn queued behind another keeps the chat open, so the page cannot tell from "a Turn is open" that the Turn that ended
// has its reply: it is told when each Turn's first line is read, and holds the replies it had then.
test('the page is told when each Turn begins, once, and again for the Turn that follows an end on the same read', async () => {
 // Both Turns come down one read, as the live route sends them: the second begins with no new connection.
 const read = '{"delta":"One"}\n{"delta":" two"}\n{"end":"ended","run":"a"}\n{"delta":"Three"}\n{"end":"ended","run":"b"}\n';
 let asked = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string) => new Response(asked++ === 0 ? read : '{"beat":true}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })));
 const events: string[] = [];
 function Told() {
  useTeamLive({ company, agent, began: () => events.push('began'), ended: async () => { events.push('ended'); return 'read'; } });
  return null;
 }
 const screen = await render(<Told/>);
 await vi.waitFor(() => expect(events).toEqual(['began', 'ended', 'began', 'ended']), { timeout: 4000 });
 await screen.unmount();
});

// Signed out, then signed in again in another tab (#4225): the page's own read used to end for good at the first 401, so no
// Step, no word and no card to answer came until a reload.
test('a read refused as signed out is asked again, and draws the Turn once the person is signed in', async () => {
 let asked = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string) => asked++ === 0 ? new Response('{"error":"signedOut"}', { status: 401 })
  : new Response(new ReadableStream({ start: stream => stream.enqueue(new TextEncoder().encode('{"delta":"One"}\n')) }), { headers: { 'Content-Type': 'application/x-ndjson' } })));
 const screen = await render(<Page/>);
 await expect.element(screen.getByTestId('working'), { timeout: 6000 }).toHaveTextContent('true');
 await screen.unmount();
});

// #4607: the main Agent made or removed an Agent for the Administrator who asked in the Team chat. That line draws the sidebar
// again, is no Turn of its own, and every other line leaves the page as it is.
test('a line that says an Agent was made draws the page again, once, and begins no Turn', async () => {
 let asked = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string) => new Response(asked++ === 0 ? '{"beat":true}\n{"made":true}\n' : '{"beat":true}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })));
 const began = vi.fn();
 function Told() { useTeamLive({ company, agent, began, ended: async () => 'read' }); return null; }
 const screen = await render(<Told/>);
 await vi.waitFor(() => expect(asked).toBeGreaterThanOrEqual(2), { timeout: 4000 });
 expect(refresh).toHaveBeenCalledTimes(1);
 expect(began).not.toHaveBeenCalled();
 await screen.unmount();
});

// #5523: another process of gtmworks's server takes the chat over in the middle of a Turn and tells the Turn again from its start.
test('a Turn told again from its start by another process loses none of the thinking drawn while it catches up', async () => {
 const thought = (text: string, after: number) => `${JSON.stringify({ thought: text, after })}\n`;
 let again: ReadableStreamDefaultController<Uint8Array>; const bytes = (text: string) => new TextEncoder().encode(text); let asked = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string) => new Response(asked++ === 0 ? `${thought('Look first.', 0)}${thought('Now the totals.', 1)}{"moved":true}\n`
  : new ReadableStream<Uint8Array>({ start(controller) { again = controller; } }), { headers: { 'Content-Type': 'application/x-ndjson' } })));
 const drawn: string[] = [];
 function Told() { const live = useTeamLive({ company, agent, ended: async () => 'read' }); const said = (live.thoughts ?? []).map(each => `${each.after} ${each.text}`).join(' | '); useEffect(() => { drawn.push(said); }, [said]); return <p data-testid="said">{said}</p>; }
 const screen = await render(<Told/>);
 await vi.waitFor(() => expect(asked).toBe(2), { timeout: 4000 });
 again!.enqueue(bytes(thought('Look first.', 0))); await new Promise(resolve => setTimeout(resolve, 100));
 await expect.element(screen.getByTestId('said')).toHaveTextContent('0 Look first. | 1 Now the totals.');
 again!.enqueue(bytes(thought('Now the totals.', 1) + thought(' Then write.', 1)));
 await expect.element(screen.getByTestId('said')).toHaveTextContent('0 Look first. | 1 Now the totals. Then write.');
 expect(drawn.slice(drawn.indexOf('0 Look first. | 1 Now the totals.')), 'nothing drawn went and came back').toEqual(['0 Look first. | 1 Now the totals.', '0 Look first. | 1 Now the totals. Then write.']);
 await screen.unmount();
});

// #5542: a read opens with the whole view, and each call after it is told alone.
test('calls told one by one are drawn together, and a read again starts from its own whole view', async () => {
 const line = (value: object) => `${JSON.stringify(value)}\n`; const step = (call: string) => ({ call, tool: 'terminal', preview: null, state: 'done' });
 const first = line({ run: 'a', steps: [], now: null }) + line({ change: { run: 'a', now: { call: 'c0', tool: 'terminal', preview: null } } }) + line({ change: { run: 'a', now: { call: 'c1', tool: 'terminal', preview: null } } })
  + line({ change: { run: 'a', now: { call: 'c0', tool: 'terminal', preview: null }, ended: { at: 0, step: step('c1') } } }) + line({ change: { run: 'a', now: null, ended: { at: 0, step: step('c0') } } }) + line({ moved: true });
 const again = line({ run: 'a', steps: [step('c0'), step('c1')], now: null }) + line({ change: { run: 'a', now: null, ended: { at: 2, step: step('c2') } } });
 let asked = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string) => new Response(new ReadableStream({ start: stream => { stream.enqueue(new TextEncoder().encode(asked === 0 ? first : again)); if (asked++ === 0) stream.close(); } }), { headers: { 'Content-Type': 'application/x-ndjson' } })));
 const drawn: string[] = [];
 function Told() { const { view } = useTeamLive({ company, agent, ended: async () => 'read' }); const calls = view?.steps.map(each => each.call).join(' ') ?? ''; useEffect(() => { drawn.push(calls); }, [calls]); return <p data-testid="calls">{calls}</p>; }
 const screen = await render(<Told/>);
 await expect.element(screen.getByTestId('calls')).toHaveTextContent('c0 c1 c2');
 expect(drawn.filter(each => each.includes('c2'))).toEqual(['c0 c1 c2']);
 await screen.unmount();
});
