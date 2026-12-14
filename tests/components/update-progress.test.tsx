import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import UpdateProgress from '@/app/update-progress';
import InstallUpdate, { type InstallUpdateState } from '@/app/install-update';
import { LanguageProvider } from '@/lib/i18n-client';

// Update now's progress window (#3098): what the install owner sees after they confirm Update now, drawn from the state
// the updater on the host writes, as /api/install-update answers it (stubbed here in turn).
const at = '2026-12-13T10:00:00Z';
const idle: InstallUpdateState = { button: true, state: 'idle', version: null, changedAt: at, attempt: 4, stage: null, recovery: null, reason: null };
const updating = (stage: NonNullable<InstallUpdateState['stage']>['name'], count?: [number, number, 'engines'|'checks']): InstallUpdateState =>
 ({ ...idle, state: 'updating', attempt: 5, changedAt: '2026-12-13T10:01:00Z', stage: { name: stage, done: count?.[0] ?? null, total: count?.[1] ?? null, unit: count?.[2] ?? null, at } });
const shown = (language: 'en'|'ar', initial?: InstallUpdateState|null, offer = false) => <LanguageProvider language={language}>
 <div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}>{offer && <InstallUpdate initial={idle}/>}<UpdateProgress initial={initial}/></div></LanguageProvider>;
// The answers /api/install-update gives, one after another, the last kept; `lost` is gtmworks down (502), `refused` a
// network failure.
const answering = (answers: (InstallUpdateState|null|'lost'|'refused')[], post?: object) => {
 const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') return Response.json(post);
  const answer = answers.length > 1 ? answers.shift() : answers[0];
  if (answer === 'refused') throw new TypeError('fetch failed');
  if (answer === 'lost') return new Response('', { status: 502 });
  return answer === null ? Response.json(null, { status: 401 }) : Response.json(answer);
 });
 vi.stubGlobal('fetch', fetch);
 return fetch;
};
const textOf = (line: { query: () => Element | null }) => () => (line.query()?.textContent ?? '').replace(/[⁦-⁩]/g, '');
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

test('a confirmed request opens one window, waiting for the server, with one request and no second', async () => {
 const fetch = answering([idle, { ...idle, state: 'requested', attempt: 5 }], { state: 'requested', attempt: 5 });
 const screen = await render(shown('en', undefined, true));
 await screen.getByRole('button', { name: 'Update now' }).click();
 await screen.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
 await expect.poll(textOf(screen.getByRole('status').first())).toContain('The server starts it within about a minute.');
 // Waiting has no measure: the bar has no value.
 expect(screen.getByRole('progressbar').element().getAttribute('aria-valuenow')).toBeNull();
 expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
 expect(document.querySelectorAll('.update-window')).toHaveLength(1);
 await expect.element(screen.getByRole('button', { name: 'Update now' })).not.toBeInTheDocument();
});

test('a read sent before Update now and answered late never replaces the request, even when its answer has no attempt', async () => {
 let release: () => void = () => {};
 const held = new Promise<void>(resolve => { release = resolve; });
 let gets = 0;
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') return Response.json({ state: 'requested' });
  // The page's first read is held until the request is recorded, so its answer is certainly from before it; every read
  // after it is lost (#3168).
  if (++gets === 1) { await held; return Response.json(idle); }
  return new Response('', { status: 502 });
 }));
 const screen = await render(shown('en', undefined, true));
 await expect.poll(() => gets).toBe(1);
 await screen.getByRole('button', { name: 'Update now' }).click();
 await screen.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
 // The held answer arrives after the request is recorded, and is dropped rather than taken. A macrotask runs after the
 // answer's continuation, so the check below sees what taking it would have drawn.
 release();
 await new Promise(resolve => setTimeout(resolve, 0));
 await expect.element(screen.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
}, 20000);

test('a first read that fails is tried again until the server answers', async () => {
 answering(['lost', updating('start', [1, 3, 'engines'])]);
 const screen = await render(shown('en'));
 await expect.element(screen.getByRole('heading', { name: 'Updating gtmworks' }), { timeout: 20000 }).toBeVisible();
}, 30000);

test('the host\'s stage shows with a bar measured from its count, or with no percentage when it has no total, and the steps done', async () => {
 answering([updating('start', [1, 3, 'engines'])]);
 const measured = await render(shown('en'));
 await expect.element(measured.getByRole('heading', { name: 'Updating gtmworks' })).toBeVisible();
 const bar = measured.getByRole('progressbar');
 await expect.element(bar).toHaveAttribute('aria-valuenow', '1');
 await expect.element(bar).toHaveAttribute('aria-valuemax', '3');
 await expect.element(bar).toHaveAttribute('aria-valuetext', '1 of 3 Engines started');
 expect((measured.container.querySelector('.update-bar__fill') as HTMLElement).style.inlineSize).toBe('33%');
 await expect.poll(textOf(measured.getByRole('status').first())).toBe('Starting services · 1 of 3 Engines started');
 const steps = [...measured.container.querySelectorAll('.update-steps__step')].map(step => step.textContent?.replace(/\s+/g, ' ').trim());
 expect(steps).toEqual(['Downloading the new version (done)', 'Backing up (done)', 'Installing (done)', 'Starting services (in progress)', 'Checking it is ready (not yet)']);
 await measured.unmount();
 answering([updating('backup')]);
 const unknown = await render(shown('en'));
 await expect.element(unknown.getByText('The server gives no total for this step, so no percentage is shown.')).toBeVisible();
 const band = unknown.getByRole('progressbar');
 expect(band.element().getAttribute('aria-valuenow')).toBeNull();
 await expect.element(band).toHaveAttribute('aria-valuetext', 'Backing up');
 expect(band.element().classList.contains('is-unknown')).toBe(true);
});

test('the window minimizes to a strip with the stage, comes back by keyboard, and stays minimized for the same attempt after a reload', async () => {
 answering([updating('install')]);
 const screen = await render(shown('en'));
 await screen.getByRole('button', { name: 'Minimize' }).click();
 await expect.poll(textOf(screen.getByRole('status'))).toBe('Updating: Installing');
 const show = screen.getByRole('button', { name: 'Show' });
 await expect.element(show).toHaveFocus();
 await screen.unmount();
 // A reload: the same attempt is still minimized.
 const again = await render(shown('en'));
 await expect.element(again.getByRole('button', { name: 'Show' })).toBeVisible();
 await again.getByRole('button', { name: 'Show' }).click();
 await expect.element(again.getByRole('button', { name: 'Minimize' })).toHaveFocus();
 // Escape inside the window minimizes it too.
 (again.getByRole('button', { name: 'Minimize' }).element() as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await expect.element(again.getByRole('button', { name: 'Show' })).toBeVisible();
 await again.unmount();
 // A later attempt opens again.
 answering([{ ...updating('download'), attempt: 6 }]);
 const later = await render(shown('en'));
 await expect.element(later.getByRole('button', { name: 'Minimize' })).toBeVisible();
});

test('a lost read shows reconnecting and keeps the last stage, an earlier attempt\'s result is kept out, and the result stays until closed', async () => {
 const updated: InstallUpdateState = { ...updating('check', [3, 3, 'checks']), state: 'updated', version: 'v1.4.0', changedAt: '2026-12-13T10:06:00Z' };
 // The first read is the earlier attempt's failure, read late; then gtmworks restarts (down, then a refused connection),
 // then the update has ended.
 answering([updating('start', [2, 3, 'engines']), { ...idle, attempt: 4, state: 'failed', recovery: 'kept', changedAt: '2026-12-13T09:00:00Z' }, 'lost', 'refused', updated]);
 const screen = await render(shown('en'));
 await expect.element(screen.getByRole('heading', { name: 'Updating gtmworks' })).toBeVisible();
 await expect.element(screen.getByText(/Reconnecting… gtmworks may be restarting/), { timeout: 12000 }).toBeVisible();
 await expect.element(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2 of 3 Engines started');
 // Never the earlier attempt's failure.
 await expect.element(screen.getByRole('heading', { name: 'The update failed' })).not.toBeInTheDocument();
 await expect.element(screen.getByRole('heading', { name: 'gtmworks is updated' }), { timeout: 25000 }).toBeVisible();
 await expect.poll(textOf(screen.getByRole('status'))).toContain('gtmworks v1.4.0 is running.');
 await expect.element(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.element(screen.getByRole('region')).not.toBeInTheDocument();
 await screen.unmount();
 // Closed is closed: the same result does not come back.
 answering([updated]);
 const reloaded = await render(shown('en'));
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(reloaded.container.querySelector('.update-dock')).toBeNull();
}, 45000);

test('a minimized window keeps the result in its strip until it is shown and closed', async () => {
 answering([{ ...idle, state: 'current', version: 'v1.3.1', changedAt: '2026-12-13T10:03:00Z' }]);
 localStorage.setItem('gtmworks-update-view', 'attempt:4');
 const screen = await render(shown('en'));
 await expect.poll(textOf(screen.getByRole('status'))).toBe('Already up to date');
 await screen.getByRole('button', { name: 'Show' }).click();
 await expect.poll(textOf(screen.getByRole('status'))).toContain('You already run the newest gtmworks.');
 await expect.poll(textOf(screen.getByRole('status'))).toContain('gtmworks v1.3.1 is running.');
});

test('a failure says where it stopped, why, how the previous version was left and what to do, never claiming a rollback the host did not confirm', async () => {
 const failed = (fields: Partial<InstallUpdateState>): InstallUpdateState => ({ ...idle, state: 'failed', version: 'v1.3.1', changedAt: '2026-12-13T10:04:00Z', ...fields });
 const cases: [InstallUpdateState, string[]][] = [
  [failed({ stage: { name: 'backup', done: null, total: null, unit: null, at }, recovery: 'kept', reason: 'space' }),
   ['It stopped at: Backing up.', 'The server did not have enough free space for the backup.', 'Nothing was switched: gtmworks v1.3.1 keeps running.', 'You can try Update now again in an hour.']],
  [failed({ stage: { name: 'start', done: null, total: null, unit: null, at }, recovery: 'restored' }),
   ['It stopped at: Starting services.', 'The new version\'s services did not start.', 'gtmworks v1.3.1 was put back and is running.']],
  [failed({ stage: { name: 'check', done: null, total: null, unit: null, at }, recovery: 'unconfirmed', reason: 'interrupted' }),
   ['It stopped at: Checking it is ready.', 'The update stopped before it finished', 'Whether gtmworks v1.3.1 is running again could not be confirmed.', 'then gtmworks install if gtmworks does not answer.']],
  // An older host says nothing of how it ended: no stage, no reason, and no claim that the previous version is back.
  [{ button: true, state: 'failed', version: 'v1.3.1', changedAt: at },
   ['The server did not say why.', 'Whether gtmworks v1.3.1 is running again could not be confirmed.']],
 ];
 for (const [state, lines] of cases) {
  answering([state]);
  const screen = await render(shown('en'));
  await expect.element(screen.getByRole('heading', { name: 'The update failed' })).toBeVisible();
  for (const line of lines) await expect.poll(textOf(screen.getByRole('alert'))).toContain(line);
  await expect.element(screen.getByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  await screen.unmount();
 }
 answering([cases[1][0]]);
 const arabic = await render(shown('ar'));
 await expect.element(arabic.getByRole('heading', { name: 'التحديث منجحش' })).toBeVisible();
 await expect.poll(textOf(arabic.getByRole('alert'))).toContain('رجّعنا gtmworks v1.3.1 وهو شغّال.');
 await expect.poll(textOf(arabic.getByRole('alert'))).toContain('وقف عند: بنشغّل الخدمات.');
});

test('an older host\'s update reads without steps or a measure, in Arabic too, and nobody else sees anything', async () => {
 answering([{ button: true, state: 'updating', version: null, changedAt: at }]);
 const older = await render(shown('ar'));
 await expect.element(older.getByRole('heading', { name: 'بنحدّث gtmworks' })).toBeVisible();
 await expect.element(older.getByText('السيرفر ده مش بيقول خطوات التحديث. الشباك ده هيفضل متابعه لحد ما يخلص.')).toBeVisible();
 expect(older.container.querySelector('.update-steps')).toBeNull();
 expect(older.getByRole('progressbar').element().getAttribute('aria-valuenow')).toBeNull();
 await older.unmount();
 answering([null]);
 const nobody = await render(shown('en'));
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(nobody.container.querySelector('.update-dock')).toBeNull();
});
