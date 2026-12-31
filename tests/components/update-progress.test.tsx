import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Fragment } from 'react';
import { render } from 'vitest-browser-react';
import UpdateReady, { seenKey as entriesSeenKey } from '@/app/update-ready';
import { type InstallUpdateState } from '@/app/install-update';
import { ToastHost } from '@/app/toast';
import { whatsNew } from './whats-new';

// An update's progress (#3098), moved into the updates window the sidebar item opens (#3409): drawn from the state the
// updater on the host writes, as /api/install-update answers it (stubbed here in turn). Nothing of it sits on the page:
// the item, its dot and a toast that leaves are all an update shows until the window is opened.
const person = '20000000-0000-0000-0000-000000000001';
const at = '2026-12-13T10:00:00Z';
const idle: InstallUpdateState = { button: true, state: 'idle', version: null, changedAt: at, attempt: 4, stage: null, recovery: null, reason: null };
const updating = (stage: NonNullable<InstallUpdateState['stage']>['name'], count?: [number, number, 'engines'|'checks']): InstallUpdateState =>
 ({ ...idle, state: 'updating', attempt: 5, changedAt: '2026-12-13T10:01:00Z', stage: { name: stage, done: count?.[0] ?? null, total: count?.[1] ?? null, unit: count?.[2] ?? null, at } });
const offer = { version: 'v1.4.0', date: new Date(Date.now() - 86400000).toISOString(), entries: [] };
const shown = (key = 0) => <Fragment key={key}>
 <div className="gw"><UpdateReady person={person} installOwner/></div><ToastHost/></Fragment>;
// The answers /api/install-update gives, one after another, the last kept; `lost` is gtmworks down (502), `refused` a
// network failure. /api/update offers a newer version when `offered` says so, with every entry of What's new seen.
const answering = (answers: (InstallUpdateState|null|'lost'|'refused')[], { post, offered = false }: { post?: object, offered?: boolean } = {}) => {
 const fetch = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === '/api/update') return Response.json({ joined: '2026-01-01T00:00:00Z', update: offered ? offer : null, shipped: whatsNew });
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
beforeEach(() => { localStorage.setItem(entriesSeenKey(person), JSON.stringify(whatsNew.map(item => item.issue))); });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
type Screen = Awaited<ReturnType<typeof render>>;
const item = (screen: Screen, name: RegExp) => screen.getByRole('button', { name });
const openWindow = async (screen: Screen, name: RegExp) => {
 await item(screen, name).click();
 return screen.getByRole('dialog');
};
// The sidebar item's words, read while the window over it hides it from the accessibility tree.
const itemText = (screen: Screen) => () => (screen.container.querySelector('.sb-update')?.textContent ?? '').replace(/[⁦-⁩]/g, '');

test('a confirmed request shows in the window, waiting for the server, with one request and no second', async () => {
 const fetch = answering([idle, { ...idle, state: 'requested', attempt: 5 }], { post: { state: 'requested', attempt: 5 }, offered: true });
 const screen = await render(shown());
 const window = await openWindow(screen, /^Update ready/);
 await window.getByRole('button', { name: 'Update now' }).click();
 await window.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.element(window.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
 await expect.poll(textOf(window.getByRole('status').first())).toContain('The server starts it within about a minute.');
 // Waiting has no measure: the bar has no value.
 expect(window.getByRole('progressbar').element().getAttribute('aria-valuenow')).toBeNull();
 expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
 await expect.element(window.getByRole('button', { name: 'Update now' })).not.toBeInTheDocument();
 // The sidebar item says it waits, and the toast said the update's turn.
 await expect.poll(itemText(screen)).toBe('Waiting for the server (new)');
 await expect.element(screen.getByText('gtmworks is updating')).toBeVisible();
});

test('a read sent before Update now and answered late never replaces the request, even when its answer has no attempt', async () => {
 let release: () => void = () => {};
 const held = new Promise<void>(resolve => { release = resolve; });
 let gets = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url === '/api/update') return Response.json({ joined: '2026-01-01T00:00:00Z', update: offer, shipped: whatsNew });
  if (init?.method === 'POST') return Response.json({ state: 'requested' });
  // The page's first read is held until the request is recorded, so its answer is certainly from before it; the window's
  // own read for Update now answers, and every read after it is lost (#3168).
  if (++gets === 1) { await held; return Response.json(idle); }
  if (gets === 2) return Response.json(idle);
  return new Response('', { status: 502 });
 }));
 const screen = await render(shown());
 await expect.poll(() => gets).toBe(1);
 const window = await openWindow(screen, /^Update ready/);
 await window.getByRole('button', { name: 'Update now' }).click();
 await window.getByRole('group').getByRole('button', { name: 'Update now' }).click();
 await expect.element(window.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
 // The held answer arrives after the request is recorded, and is dropped rather than taken. A macrotask runs after the
 // answer's continuation, so the check below sees what taking it would have drawn.
 release();
 await new Promise(resolve => setTimeout(resolve, 0));
 await expect.element(window.getByRole('heading', { name: 'Waiting for the server' })).toBeVisible();
}, 20000);

test('a first read that fails is tried again until the server answers', async () => {
 answering(['lost', updating('start', [1, 3, 'engines'])]);
 const screen = await render(shown());
 await expect.element(item(screen, /^Updating gtmworks/), { timeout: 20000 }).toBeVisible();
}, 30000);

test('the host\'s stage shows in the window with a bar measured from its count, or with no percentage when it has no total, and the steps done', async () => {
 answering([updating('start', [1, 3, 'engines'])]);
 const measured = await render(shown());
 const window = await openWindow(measured, /^Updating gtmworks/);
 await expect.element(window.getByRole('heading', { name: 'Updating gtmworks' })).toBeVisible();
 const bar = window.getByRole('progressbar');
 await expect.element(bar).toHaveAttribute('aria-valuenow', '1');
 await expect.element(bar).toHaveAttribute('aria-valuemax', '3');
 await expect.element(bar).toHaveAttribute('aria-valuetext', '1 of 3 Engines started');
 expect((window.element().querySelector('.update-bar__fill') as HTMLElement).style.inlineSize).toBe('33%');
 await expect.poll(textOf(window.getByRole('status').first())).toBe('Starting services · 1 of 3 Engines started');
 const steps = [...window.element().querySelectorAll('.update-steps__step')].map(step => step.textContent?.replace(/\s+/g, ' ').trim());
 expect(steps).toEqual(['Downloading the new version (done)', 'Backing up (done)', 'Installing (done)', 'Starting services (in progress)', 'Checking it is ready (not yet)']);
 await measured.unmount();
 answering([updating('backup')]);
 const unknown = await render(shown(1));
 const again = await openWindow(unknown, /^Updating gtmworks/);
 const band = again.getByRole('progressbar');
 await expect.element(band).toBeVisible();
 expect(again.element().textContent).not.toContain('%');
 expect(band.element().getAttribute('aria-valuenow')).toBeNull();
 await expect.element(band).toHaveAttribute('aria-valuetext', 'Backing up');
 expect(band.element().classList.contains('is-unknown')).toBe(true);
});

test('a lost read shows reconnecting and keeps the last stage, an earlier attempt\'s result is kept out, and the end shows in the window and as a toast', async () => {
 const updated: InstallUpdateState = { ...updating('check', [3, 3, 'checks']), state: 'updated', version: 'v1.4.0', changedAt: '2026-12-13T10:06:00Z' };
 // The first read is the earlier attempt's failure, read late; then gtmworks restarts (down, then a refused connection),
 // then the update has ended.
 answering([updating('start', [2, 3, 'engines']), { ...idle, attempt: 4, state: 'failed', recovery: 'kept', changedAt: '2026-12-13T09:00:00Z' }, 'lost', 'refused', updated]);
 const screen = await render(shown());
 const window = await openWindow(screen, /^Updating gtmworks/);
 await expect.element(window.getByText(/Reconnecting… gtmworks may be restarting/), { timeout: 12000 }).toBeVisible();
 await expect.element(window.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2 of 3 Engines started');
 // Never the earlier attempt's failure.
 await expect.element(window.getByRole('heading', { name: 'The update failed' })).not.toBeInTheDocument();
 await expect.element(window.getByRole('heading', { name: 'gtmworks is updated' }), { timeout: 25000 }).toBeVisible();
 await expect.poll(textOf(window.getByRole('status').first())).toContain('gtmworks v1.4.0 is running.');
 await expect.element(window.getByRole('button', { name: 'Reload' })).toBeVisible();
 await expect.element(screen.getByText('gtmworks was updated')).toBeInTheDocument();
 await window.getByRole('button', { name: 'Close' }).click();
 await expect.element(window).not.toBeInTheDocument();
 // Seen in the window, and nothing else to say: no item, so nothing sits in the sidebar.
 await expect.element(screen.getByRole('button', { name: /^gtmworks is updated|^Updating|^The update failed/ })).not.toBeInTheDocument();
 await screen.unmount();
 answering([updated]);
 const reloaded = await render(shown(1));
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(reloaded.container.querySelector('.sb-update')).toBeNull();
}, 45000);

test('a failure keeps its dot until the window was opened, and says where it stopped, why, how the previous version was left and what to do', async () => {
 const failed = (fields: Partial<InstallUpdateState>): InstallUpdateState => ({ ...idle, state: 'failed', version: 'v1.3.1', changedAt: '2026-12-13T10:04:00Z', ...fields });
 const cases: [InstallUpdateState, string[]][] = [
  [failed({ stage: { name: 'backup', done: null, total: null, unit: null, at }, recovery: 'kept', reason: 'space' }),
   ['It stopped at: Backing up.', 'The server did not have enough free disk space.', 'Nothing was switched: gtmworks v1.3.1 keeps running.', 'Try again in an hour.']],
  [failed({ stage: { name: 'start', done: null, total: null, unit: null, at }, recovery: 'restored' }),
   ['It stopped at: Starting services.', 'The new version\'s services did not start.', 'gtmworks v1.3.1 was put back and is running.']],
  [failed({ stage: { name: 'check', done: null, total: null, unit: null, at }, recovery: 'unconfirmed', reason: 'interrupted' }),
   ['It stopped at: Checking it is ready.', 'The update stopped before it finished', 'Whether gtmworks v1.3.1 is running again could not be confirmed.', 'then gtmworks install if gtmworks does not answer.']],
  // #3411: an update that stayed on its new release's files is finished by the updater, with no command on the server.
  [failed({ stage: { name: 'install', done: null, total: null, unit: null, at }, recovery: 'unconfirmed', reason: 'unfinished' }),
   ['It stopped at: Installing.', 'The new version is half installed', 'It finishes by itself in the next quiet hour']],
  // An older host says nothing of how it ended: no stage, no reason, and no claim that the previous version is back.
  [{ button: true, state: 'failed', version: 'v1.3.1', changedAt: at },
   ['The server did not say why.', 'Whether gtmworks v1.3.1 is running again could not be confirmed.']],
 ];
 for (const [index, [state, lines]] of cases.entries()) {
  localStorage.removeItem('gtmworks-update-seen');
  answering([state]);
  const screen = await render(shown(index));
  const window = await openWindow(screen, /^The update failed \(new\)$/);
  await expect.element(window).toHaveAccessibleName('Updates');
  await expect.element(window.getByRole('heading', { name: 'The update failed' })).toBeVisible();
  for (const line of lines) await expect.poll(textOf(window.getByRole('alert'))).toContain(line);
  await expect.element(window.getByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  await window.getByRole('button', { name: 'Close' }).click();
  if (state.reason === 'unfinished') {
   // #3411: an update that did not finish keeps its item, with no newer version offered too, but its dot went when the
   // window was opened; the window still says it waits, with Update now to finish it at once (CodeRabbit, #3434).
   const again = await openWindow(screen, /^The update failed$/);
   await expect.poll(textOf(again.getByRole('alert'))).toContain('The new version is half installed');
   await expect.element(again.getByRole('button', { name: 'Update now' })).toBeVisible();
   await again.getByRole('button', { name: 'Close' }).click();
  } else {
   // Opened once: its dot is gone.
   await expect.element(screen.getByRole('button', { name: /^The update failed/ })).not.toBeInTheDocument();
  }
  await screen.unmount();
 }
}, 30000);

test('an older host\'s update reads without steps or a measure, and nobody else sees anything', async () => {
 answering([{ button: true, state: 'updating', version: null, changedAt: at }]);
 const older = await render(shown());
 const window = await openWindow(older, /^Updating gtmworks/);
 await expect.element(window.getByRole('heading', { name: 'Updating gtmworks' })).toBeVisible();
 await expect.element(window.getByText('This server doesn’t report the steps.')).toBeVisible();
 expect(window.element().querySelector('.update-steps')).toBeNull();
 expect(window.getByRole('progressbar').element().getAttribute('aria-valuenow')).toBeNull();
 await older.unmount();
 const fetch = answering([null]);
 const nobody = await render(<><div className="gw"><UpdateReady person={person} installOwner={false}/></div></>);
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(nobody.container.querySelector('.sb-update')).toBeNull();
 expect(fetch).not.toHaveBeenCalled();
});

// #3505: the refresh choice is offered only after the host confirmed the update (its verified readiness), is the
// person's to press (no reload happens by itself), and is not offered when the host reports a failed or rolled-back one.
test('the Reload choice appears only while the host confirms the new version, and is absent when the host reports rollback', async () => {
 const updated: InstallUpdateState = { ...updating('check', [3, 3, 'checks']), state: 'updated', version: 'v1.4.0', changedAt: '2026-12-13T10:06:00Z' };
 const rolledBack: InstallUpdateState = { ...idle, state: 'failed', version: 'v1.3.0', changedAt: '2026-12-13T10:07:00Z', recovery: 'restored', stage: { name: 'check', done: null, total: null, unit: null, at } };
 answering([updated], { offered: true });
 const screen = await render(shown());
 const window = await openWindow(screen, /^Update ready/);
 await expect.element(window.getByRole('heading', { name: 'gtmworks is updated' })).toBeVisible();
 await expect.element(window.getByRole('button', { name: 'Reload' })).toBeVisible();
 await screen.unmount();
 answering([rolledBack], { offered: true });
 const rolled = await render(shown(1));
 const failed = await openWindow(rolled, /^The update failed/);
 await expect.element(failed.getByRole('heading', { name: 'The update failed' })).toBeVisible();
 await expect.element(failed.getByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
});

test('the Companies whose Agents wait for the new version are said in one line, with why, and need nobody (#4492)', async () => {
 answering([{ ...idle, agents: [{ company: 'Acme', why: 'working' }, { company: 'Globex', why: 'backup' }, { company: 'Third', why: 'a later word' }] }]);
 const screen = await render(shown());
 // The item is there to open, with no dot.
 await expect.poll(itemText(screen)).toBe('Updates');
 const window = await openWindow(screen, /^Updates/);
 const line = window.getByText(/^Agents still on the version before/);
 await expect.element(line).toBeVisible();
 expect(line.element().textContent).toBe('Agents still on the version before, which take the new one by themselves: Acme (an Agent is working), Globex (there is no full backup from the last 26 hours), Third (whether an Agent is working could not be read).');
 expect([...line.element().querySelectorAll('bdi')].map(name => name.textContent)).toEqual(['Acme', 'Globex', 'Third']);
 await window.getByRole('button', { name: 'Close' }).click();
 // The last one took it: nothing to say, so no item.
 answering([{ ...idle, agents: null }]);
 await screen.rerender(shown(1));
 await expect.element(item(screen, /Updates/)).not.toBeInTheDocument();
});

test('why the newest version waits is said in one line, whatever holds it, with no dot (#4495)', async () => {
 const said = async (why: string, key: number) => {
  answering([{ ...idle, pages: why }]);
  const screen = await render(shown(key));
  await expect.poll(itemText(screen)).toBe('Updates');
  const window = await openWindow(screen, /^Updates/);
  await expect.element(window.getByText(/^The newest version/)).toBeVisible();
  const line = window.getByText(/^The newest version/).element().textContent;
  await screen.unmount();
  return line;
 };
 expect(await said('cutover', 0)).toBe('The newest version waits for a quiet time: it changes the database in a way this version cannot run on.');
 expect(await said('memory', 1)).toBe('The newest version waits for a quiet time: the server has too little free memory to run two versions side by side.');
 expect(await said('alaterword', 2)).toBe('The newest version waits for a quiet time: what it changes could not be read.');
 expect(await said('open', 3)).toBe('The newest version waits until tabs opened before the last update are closed or loaded again.');
 expect(await said('failed', 4)).toBe('The newest version did not pass its checks, so this version stays. A newer one is tried after an hour.');
});

test('a nightly backup that failed is said in the updates window with the date of the last good one, until a full backup is made (#4493)', async () => {
 const backup = { failedAt: '2026-12-23T03:20:00Z', lastGoodAt: '2026-12-21T03:19:00Z' };
 const day = (when: string) => new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(when));
 answering([{ ...idle, backup }]);
 const screen = await render(shown());
 await expect.poll(itemText(screen)).toBe('The nightly backup failed (new)');
 const window = await openWindow(screen, /^The nightly backup failed/);
 await expect.element(window.getByRole('heading', { name: 'The nightly backup failed' })).toBeVisible();
 const section = () => (window.element().querySelector('[aria-labelledby="upd-backup"]')?.textContent ?? '').replace(/[⁦-⁩]/g, '');
 expect(section()).toContain(`It failed on ${day(backup.failedAt)}. The last good full backup is from ${day(backup.lastGoodAt)}.`);
 expect(section()).toContain('gtmworks backup');
 // Opening the window is seeing it: the dot goes, and the item stays while the failure stands.
 await window.getByRole('button', { name: 'Close' }).click();
 await expect.poll(itemText(screen)).toBe('The nightly backup failed');
 // Another night that failed is news again, here with no good backup left.
 answering([{ ...idle, backup: { failedAt: '2026-12-24T03:20:00Z', lastGoodAt: null } }]);
 await screen.rerender(shown(1));
 await expect.poll(itemText(screen)).toBe('The nightly backup failed (new)');
 await openWindow(screen, /^The nightly backup failed/);
 expect(section()).toContain('There is no good full backup on the server.');
 // A good one since: nothing to say, so no item.
 answering([{ ...idle, backup: null }]);
 await screen.rerender(shown(2));
 await expect.element(item(screen, /backup/)).not.toBeInTheDocument();
});

test('a disk that is nearly full and an updater that has stopped are each said in the updates window until it is so no more (#5766)', async () => {
 const day = (when: string) => new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(when));
 const disk = { freeMb: 1400, since: '2026-12-30T03:20:00Z' }, updaterStopped = '2026-12-28T09:00:00Z';
 answering([{ ...idle, disk }]);
 const screen = await render(shown());
 await expect.poll(itemText(screen)).toBe('The server\'s disk is nearly full (new)');
 let window = await openWindow(screen, /^The server's disk/);
 const section = (id: string) => (window.element().querySelector(`[aria-labelledby="${id}"]`)?.textContent ?? '').replace(/[⁦-⁩]/g, '');
 await expect.element(window.getByRole('heading', { name: 'The server\'s disk is nearly full' })).toBeVisible();
 expect(section('upd-disk')).toContain('1.4 GB are left.');
 expect(section('upd-disk')).toContain('gtmworks status');
 await expect.element(window.getByText('Nothing new: gtmworks is up to date.')).not.toBeInTheDocument();
 // Seen once the window was opened, and still there while the disk is short, also as less is left of it.
 await window.getByRole('button', { name: 'Close' }).click();
 await expect.poll(itemText(screen)).toBe('The server\'s disk is nearly full');
 answering([{ ...idle, disk: { ...disk, freeMb: 900 } }]);
 await screen.rerender(shown(1));
 await expect.poll(itemText(screen)).toBe('The server\'s disk is nearly full');
 // The updater stopped since: that is news.
 answering([{ ...idle, updaterStopped }]);
 await screen.rerender(shown(2));
 await expect.poll(itemText(screen)).toBe('The server\'s updater has stopped (new)');
 window = await openWindow(screen, /^The server's updater/);
 expect(section('upd-updater')).toContain(`It last ran on ${day(updaterStopped)}. Until it runs again there is no new version and no nightly backup.`);
 expect(section('upd-disk')).toBe('');
 await window.getByRole('button', { name: 'Close' }).click();
 // Both are over: nothing to say, so no item.
 answering([idle]);
 await screen.rerender(shown(3));
 await expect.element(item(screen, /server/)).not.toBeInTheDocument();
});
