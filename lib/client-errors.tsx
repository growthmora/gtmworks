'use client';
import { earlyErrorsKey, type EarlyErrors } from './early-errors';

let sent = 0; const seen = new Set<string>();
// The page's last ten errors of this load (#4104): a Screen note takes a copy with its words and picture.
const recent: string[] = [];
/** The last ten errors of this page load, newest last. */
export function recentClientErrors(): string[] { return [...recent]; }
const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;

// Sends what went wrong in this browser to the server's log: the message, the stack and where, never what was typed.
// The same message is sent once, and at most ten per page load.
export function reportClientError(source: string, error: unknown, extra: { stage?: string; digest?: string } = {}) {
  if (nextHttpFallback(error)) return;
  try {
    const known = error as { message?: unknown; stack?: unknown; status?: unknown; code?: unknown } | null;
    const message = (typeof error === 'string' ? error : text(known?.message)) || 'Unknown error';
    recent.push(`${source}: ${message}`); if (recent.length > 10) recent.shift();
    const key = `${source}:${message}`; if (seen.has(key) || sent >= 10) return; seen.add(key); sent++;
    const body = JSON.stringify({ source, message, stack: text(known?.stack), status: text(known?.status), code: text(known?.code), path: location.pathname, ...extra });
    void fetch('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* Reporting must never become a second error. */ }
}

/** Next's notFound(), forbidden() and unauthorized(), as their digest names them (`NEXT_HTTP_ERROR_FALLBACK;404`). */
export function nextHttpFallback(error: unknown) {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && digest.startsWith('NEXT_HTTP_ERROR_FALLBACK;');
}

let late = 0;
/** While a part that is known for it is open (a whiteboard, #5051; two pages beside each other, #5172), the browser's word that a size is told a frame
 * later, which it gives as an error, is no fault of the page's. Anywhere else it is reported: there it can be a real loop. */
export function sizesToldLate() { late++; return () => { late--; }; }

// The listeners are attached when this module first runs in the browser, not in an effect: effects wait for hydration,
// which comes after the page load event, so an error thrown in the first moments of a page would be lost. What was
// thrown before even this module ran was kept by the page's inline script (lib/early-errors.ts).
const attachedKey = '__gtmworksClientErrorListeners';
if (typeof window !== 'undefined' && !(window as unknown as Record<string, unknown>)[attachedKey]) {
  (window as unknown as Record<string, unknown>)[attachedKey] = true;
  window.addEventListener('error', (event: ErrorEvent) => {
    // Next's own HTTP fallback is handled, not a fault: its page (Page not found) is drawn. A refresh onto a page that
    // calls notFound() (a Conversation deleted while open, #3028) can throw it in a render React recovers from, and
    // Next's onRecoverableError hands every such error to reportError, its router's own included, so it reaches the window
    // as uncaught. It is marked handled here, so the browser does not log it as uncaught and nothing is sent.
    if (nextHttpFallback(event.error)) { event.preventDefault(); return; }
    if (late && !event.error && event.message.startsWith('ResizeObserver loop')) { event.preventDefault(); return; }
    reportClientError('page', event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => reportClientError('promise', event.reason));
  // What was thrown before this module ran, kept by the page's inline script (lib/early-errors.ts), is sent now.
  const early = (window as unknown as Record<string, EarlyErrors | undefined>)[earlyErrorsKey];
  if (early) { early.stop(); for (const [source, error] of early.kept.splice(0)) reportClientError(source, error); }
}

export function ClientErrorReporter() {
  return null;
}
