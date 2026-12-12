import { afterEach, expect, test, vi } from 'vitest';
import { earlyErrorsScript } from '@/lib/early-errors';

afterEach(() => { vi.unstubAllGlobals(); });

// The page's inline script keeps what is thrown before the bundle runs (on a slow CPU the reporter's module runs only
// when hydration asks for it), and the reporter sends it once it loads.
test('an error thrown before the reporter loads is kept by the inline script and sent once the reporter runs', async () => {
 const sent = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
 vi.stubGlobal('fetch', sent);
 new Function(earlyErrorsScript)();
 setTimeout(() => { throw new Error('thrown before the bundle'); });
 await new Promise(done => setTimeout(done, 50));
 expect(sent).not.toHaveBeenCalled();
 await import('@/lib/client-errors');
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 const body = JSON.parse(String(sent.mock.calls[0][1].body));
 expect(body).toMatchObject({ source: 'page', message: 'thrown before the bundle', path: location.pathname });
 expect(body.stack).toContain('thrown before the bundle');
 // From then on the reporter's own listener sends, once, and the inline one keeps nothing more.
 setTimeout(() => { throw new Error('thrown after'); });
 await expect.poll(() => sent.mock.calls.length).toBe(2);
 await new Promise(done => setTimeout(done, 50));
 expect(sent).toHaveBeenCalledTimes(2);
});
