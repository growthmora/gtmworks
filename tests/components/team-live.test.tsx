import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useTeamLive } from '@/app/c/[slug]/team/[agent]/team-live';

// #2081: a Team chat page reads gtmworks's own live route for a Turn's Steps. A read that only says the Agent's Engine cannot
// be reached is a failed read: the page asks again slower each time, never twice a second for as long as it stays open.
const company = '10000000-0000-0000-0000-000000000001';
const agent = '30000000-0000-0000-0000-000000000001';
afterEach(() => { vi.unstubAllGlobals(); });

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
