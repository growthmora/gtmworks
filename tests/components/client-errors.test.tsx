import { afterEach, expect, test, vi } from 'vitest';
import '@/lib/client-errors';

afterEach(() => { vi.unstubAllGlobals(); });

// Nothing is rendered: the reporter listens from the moment its module loads, so an error thrown before the page
// hydrates (as on a slow phone right after load) is still reported.
test('an error thrown in the page is sent to the server log endpoint with its message, stack and page, before anything renders', async () => {
 const sent = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
 vi.stubGlobal('fetch', sent);
 setTimeout(() => { throw new Error('forced page error'); });
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 const [url, init] = sent.mock.calls[0];
 expect([url, init.method]).toEqual(['/api/client-errors', 'POST']);
 const body = JSON.parse(String(init.body));
 expect(body).toMatchObject({ source: 'page', message: 'forced page error', path: location.pathname });
 expect(body.stack).toContain('forced page error');
});

// #3028: Next's own notFound(), raised to the window when a refresh lands on a Conversation deleted while it was open
// (React's #441 with the digest NEXT_HTTP_ERROR_FALLBACK;404), is handled: Next draws Page not found. It is marked handled
// and nothing is sent; another error thrown after it still is.
test('Next\'s HTTP fallback reaching the window is marked handled and not sent, and the next real error is', async () => {
 const sent = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
 vi.stubGlobal('fetch', sent);
 const fallback = Object.assign(new Error('Minified React error #441'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
 const event = new ErrorEvent('error', { error: fallback, message: fallback.message, cancelable: true });
 window.dispatchEvent(event);
 expect(event.defaultPrevented).toBe(true);
 setTimeout(() => { throw new Error('forced error after the fallback'); });
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 expect(JSON.parse(String(sent.mock.calls[0][1].body)).message).toBe('forced error after the fallback');
});
