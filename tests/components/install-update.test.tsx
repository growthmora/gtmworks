import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import InstallUpdate, { askedEvent, seenKey, type AskedDetail, type InstallUpdateState } from '@/app/install-update';
import { LanguageProvider } from '@/lib/i18n-client';

// Update now (#443), in Update ready: an Owner asks, is warned first, and the request is recorded with nothing in it;
// its attempt goes to the progress window (#3098), which follows it to its end. The browser only records the request.
const idle: InstallUpdateState = { button: true, state: 'idle', version: null, changedAt: '2026-11-20T10:00:00Z', attempt: 4 };
const shown = (language: 'en'|'ar', props: Parameters<typeof InstallUpdate>[0]) => <LanguageProvider language={language}><div className="gw"><InstallUpdate {...props}/></div></LanguageProvider>;
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
const textOf = (line: { query: () => Element | null }) => () => (line.query()?.textContent ?? '').replace(/[⁦-⁩]/g, '');

test('Update now warns that gtmworks stops for a minute, records one request with nothing in it, and hands its attempt to the window', async () => {
 const fetch = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === 'POST' ? { state: 'requested', attempt: 5 } : idle));
 vi.stubGlobal('fetch', fetch);
 const asked: AskedDetail[] = [];
 const listen = (event: Event) => asked.push((event as CustomEvent<AskedDetail>).detail);
 window.addEventListener(askedEvent, listen);
 const onAsked = vi.fn();
 const screen = await render(shown('en', { initial: idle, onAsked }));
 await screen.getByRole('button', { name: 'Update now' }).click();
 await expect.element(screen.getByText(/stops for about a minute while it updates/)).toBeVisible();
 expect(fetch).not.toHaveBeenCalled();
 await screen.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.poll(() => asked).toEqual([{ state: 'requested', attempt: 5 }]);
 const posts = fetch.mock.calls.filter(([, init]) => init?.method === 'POST');
 expect(posts).toHaveLength(1);
 expect(posts[0][1]?.body).toBe('{}');
 expect(onAsked).toHaveBeenCalledOnce();
 // While it runs, nothing is offered: no second request.
 await expect.element(screen.getByRole('button', { name: 'Update now' })).not.toBeInTheDocument();
 window.removeEventListener(askedEvent, listen);
});

test('nothing shows with the button off, while an update runs, or to anyone the database answers nothing for', async () => {
 const screen = await render(<LanguageProvider language="en"><div className="gw">
  <InstallUpdate initial={{ ...idle, button: false }}/><InstallUpdate initial={{ ...idle, state: 'updating' }}/><InstallUpdate initial={{ ...idle, state: 'requested' }}/><InstallUpdate initial={null}/>
 </div></LanguageProvider>);
 expect(screen.container.querySelector('.gw')).not.toBeNull();
 expect(screen.container.querySelector('.install-update')).toBeNull();
});

test('a request the server refuses says why, in the conversation\'s error style, in Arabic too', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'updateButtonOff' }, { status: 403 })));
 const screen = await render(shown('en', { initial: idle }));
 await screen.getByRole('button', { name: 'Update now' }).click();
 await screen.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.poll(textOf(screen.getByRole('alert'))).toContain('Update now is turned off on this server.');
 await screen.unmount();
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'updateFailedRecently' }, { status: 403 })));
 const arabic = await render(shown('ar', { initial: idle }));
 await arabic.getByRole('button', { name: 'حدّث دلوقتي' }).click();
 await arabic.getByRole('group').getByRole('button', { name: 'حدّث دلوقتي' }).click();
 await expect.poll(textOf(arabic.getByRole('alert'))).toContain('آخر تحديث منجحش من أقل من ساعة');
});

// #468: the updater found nothing newer after the Owner's request; the window says so, and Update now waits until they
// close it there, rather than the same offer coming straight back.
test('a request that found nothing newer offers no Update now until its result is closed', async () => {
 const current: InstallUpdateState = { ...idle, state: 'current', version: 'v1.2.3', changedAt: '2026-11-20T10:05:00Z' };
 const open = await render(shown('en', { initial: current }));
 await expect.element(open.getByRole('button', { name: 'Update now' })).not.toBeInTheDocument();
 await open.unmount();
 localStorage.setItem(seenKey, current.changedAt);
 const closed = await render(shown('en', { initial: current }));
 await expect.element(closed.getByRole('button', { name: 'Update now' })).toBeVisible();
});
