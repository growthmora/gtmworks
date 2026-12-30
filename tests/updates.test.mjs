import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkUpdate, latestStableRelease, unseenEntries, updateSource, installedVersion, ordered, updateKey } from '../lib/updates.mjs';
import { readWhatsNew } from '../lib/whats-new.mjs';
import { repository } from '../lib/repository.mjs';
import { decisionNumber } from '../scripts/check-i18n.mjs';

// The files as written, before the app leaves out an entry it cannot show: each entry's own file (#1231) and the closed
// list from before them.
const json = file => JSON.parse(readFileSync(file, 'utf8'));
// Every JSON file, not only those named as an entry, so one misnamed is caught below, not left out unseen.
const names = readdirSync('lib/whats-new').filter(name => name.endsWith('.json'));
const own = names.map(name => ({ name, item: json(`lib/whats-new/${name}`) }));
const closed = json('lib/whats-new.json');
const written = [...own.map(file => file.item), ...closed];
const whatsNew = readWhatsNew();

// #442: an install tells its Owners when a newer gtmworks exists on its channel, and what it brings.
// The interface is English only (ADR 0070): an entry is read by its English words.
const entry = (issue, date = '2026-11-20') => ({ issue, date, en: { title: `T${issue}`, body: `B${issue}.` } });
const local = [entry(2), entry(1)];
const source = { api: 'https://api.test', raw: 'https://raw.test', registry: 'https://raw.test', image: repository };
// The commit the published :main image was built from; its what's-new file is read at that commit.
const sha = '365a3b75'.padEnd(40, '0');
// The published :main image, as an anonymous pull reads it: a token, then the index that records the commit it was built
// from (the same annotation the release workflow compares, #448).
const published = (built, image = repository) => ({
  [`https://raw.test/token?scope=repository:${image}:pull&service=ghcr.io`]: { token: 'pull' },
  [`https://raw.test/v2/${image}/manifests/main`]: { annotations: { 'org.opencontainers.image.revision': built } },
});
// A fetch that answers each address from a table; anything else is a 404.
const offered = async options => (await checkUpdate(options)).update;
const answering = table => async url => url in table
  ? new Response(JSON.stringify(table[url]), { status: 200 })
  : new Response('not found', { status: 404 });

test('every what\'s-new entry has an issue, a date, and a title and one sentence in English', () => {
 assert.ok(written.length > 0);
 assert.equal(whatsNew.length, written.length, 'the app shows every entry written');
 const issues = new Set();
 for (const item of written) {
  assert.ok(Number.isInteger(item.issue) && item.issue > 0, JSON.stringify(item));
  assert.ok(!issues.has(item.issue), `#${item.issue} has one entry`); issues.add(item.issue);
  assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(item.en?.title?.trim(), `#${item.issue} title`);
  assert.ok(item.en?.body?.trim(), `#${item.issue} sentence`);
 }
 for (const { name, item } of own) assert.equal(name, `${item.issue}.json`, `${name} is named after its issue`);
 // A decision's number means nothing to the install owner who reads the entry, as in the interface's words (#4555, #4586).
 assert.deepEqual(own.filter(({ item }) => decisionNumber.test(`${item.en.title} ${item.en.body}`)).map(({ name }) => name), [], 'an entry names an ADR: say the fact');
 // Newest first: the closed list as written (the next test); an entry's own file has no place to keep, the list orders
 // the files by date and issue (the test after).
});

// #1231: an install of a build from before the folder reads only lib/whats-new.json. Its last entry, #1231, is the one
// it lacks, so it is offered the build that reads the folder; any entry added to it after would conflict again.
test('the closed list ends at #1231 and nothing is added to it: a new entry is a file of its own', () => {
 assert.equal(closed[0]?.issue, 1231, 'lib/whats-new.json is closed: add lib/whats-new/<issue>.json instead');
 const dates = closed.map(item => item.date);
 assert.deepEqual(dates, [...dates].sort().reverse(), 'the closed list stays newest first');
 // About and Update ready keep its entries in its own order, after the newer files.
 assert.deepEqual(whatsNew.slice(whatsNew.length - closed.length).map(item => item.issue), closed.map(item => item.issue));
});

// #5601: an install from before #3700 keeps an entry only when it has both halves, and one from before #1231 reads only
// the closed list, so the `ar` half stays in those two places and says the English again (lib/whats-new/README.md).
test('only #3700\'s entry and the closed list have an `ar` half, their English word for word', () => {
 assert.deepEqual(own.filter(({ item }) => 'ar' in item).map(({ name }) => name), ['3700.json']);
 for (const item of [json('lib/whats-new/3700.json'), ...closed]) assert.deepEqual(item.ar, item.en, `#${item.issue}`);
});

test('the list is newest first by date: on one day an entry\'s own file before the closed list, the higher issue first', () => {
 const closedList = [entry(5, '2026-12-02'), entry(3, '2026-12-01'), entry(4, '2026-12-01')];
 const files = [entry(7, '2026-12-01'), entry(9, '2026-12-03'), entry(8, '2026-12-01'), { issue: 10, date: '2026-12-04' }];
 assert.deepEqual(ordered(files, closedList).map(item => item.issue), [9, 5, 8, 7, 3, 4], 'one that cannot be shown is left out');
 assert.deepEqual(ordered([entry(5, '2026-12-09')], closedList).map(item => item.issue), [5, 3, 4], 'an issue is listed once');
 assert.deepEqual(ordered([], 'not a list'), []);
});

// #1231's first acceptance: two pull requests that each add an entry, the way docs/agents/pull-requests.md says, merge one
// after the other with no conflict, and the list then holds both.
test('two pull requests that each add a what\'s-new entry merge one after the other with no conflict', () => {
 const root = mkdtempSync(path.join(tmpdir(), 'whats-new-'));
 try {
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  mkdirSync(path.join(root, 'lib/whats-new'), { recursive: true });
  writeFileSync(path.join(root, 'lib/whats-new.json'), readFileSync('lib/whats-new.json'));
  writeFileSync(path.join(root, 'lib/whats-new/README.md'), readFileSync('lib/whats-new/README.md'));
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'base');
  const add = (branch, item) => {
   git('checkout', '-q', '-b', branch, 'main');
   writeFileSync(path.join(root, `lib/whats-new/${item.issue}.json`), `${JSON.stringify(item, null, 1)}\n`);
   git('add', '.'); git('commit', '-qm', branch);
  };
  add('first', entry(5001, '2026-12-03')); add('second', entry(5002, '2026-12-03'));
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-edit', 'first');
  git('merge', '-q', '--no-edit', 'second');
  assert.equal(git('status', '--porcelain'), '', 'merged clean');
  assert.deepEqual(readWhatsNew(root).slice(0, 3).map(item => item.issue), [5002, 5001, 1231]);
 } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a stable install on an older release gets the newest release, its date and the entries it lacks', async () => {
 const fetch = answering({
  // A hotfix of an older line published last, a prerelease and a draft are not the newest.
  'https://api.test/releases?per_page=100&page=1': [
   { tag_name: 'v1.2.1', published_at: '2026-11-19T10:00:00Z' },
   { tag_name: 'v1.4.0', published_at: '2026-11-19T11:00:00Z', prerelease: true },
   { tag_name: 'v1.5.0', published_at: '2026-11-19T12:00:00Z', draft: true },
   { tag_name: 'v1.3.0', published_at: '2026-11-18T10:00:00Z' },
  ],
  'https://raw.test/v1.3.0/lib/whats-new.json': [entry(3, '2026-11-18'), ...local],
 });
 assert.deepEqual(await offered({ installed: '1.2.0', local, source, fetch }),
  { version: 'v1.3.0', date: '2026-11-18T10:00:00Z', entries: [entry(3, '2026-11-18')] });
});

test('a newer release from before what\'s-new existed is still an update, with no lines', async () => {
 const fetch = answering({ 'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v2.0.0', published_at: '2026-11-19T00:00:00Z' }] });
 assert.deepEqual(await offered({ installed: 'v1.9.9', local, source, fetch }), { version: 'v2.0.0', date: '2026-11-19T00:00:00Z', entries: [] });
});

test('every page of releases is read: a newer stable release past a full page of prereleases is found', async () => {
 const prereleases = Array.from({ length: 100 }, (_, i) => ({ tag_name: `v3.0.${i}`, published_at: '2026-11-19T00:00:00Z', prerelease: true }));
 const fetch = answering({
  'https://api.test/releases?per_page=100&page=1': prereleases,
  'https://api.test/releases?per_page=100&page=2': [{ tag_name: 'v2.1.0', published_at: '2026-11-18T00:00:00Z' }],
 });
 assert.equal((await offered({ installed: '2.0.0', local, source, fetch }))?.version, 'v2.1.0');
});

// #483: the install proof's release-update area installs the release a stable install runs, picked by this same rule.
test('the latest stable release is the highest vX.Y.Z on every page, never a draft, a prerelease or another tag', async () => {
 const seen = [];
 const fetch = async (url, init) => { seen.push([url, init?.headers?.authorization]); return answering({
  'https://api.test/releases?per_page=100&page=1': [
   ...Array.from({ length: 98 }, (_, i) => ({ tag_name: `v9.0.${i}`, published_at: '2026-11-19T00:00:00Z', prerelease: true })),
   { tag_name: 'v1.10.0', published_at: '2026-11-17T00:00:00Z', draft: true },
   { tag_name: 'nightly', published_at: '2026-11-20T00:00:00Z' },
  ],
  'https://api.test/releases?per_page=100&page=2': [
   { tag_name: 'v1.2.1', published_at: '2026-11-19T10:00:00Z' },
   { tag_name: 'v1.9.0', published_at: '2026-11-18T10:00:00Z' },
   { tag_name: 'v1.10.0-rc.1', published_at: '2026-11-19T10:00:00Z' },
   { tag_name: '2.0.0', published_at: '2026-11-19T10:00:00Z' },
  ],
 })(url); };
 const release = await latestStableRelease({ source, fetch, headers: { authorization: 'Bearer t' } });
 assert.equal(release?.tag_name, 'v1.9.0');
 assert.deepEqual(seen, [['https://api.test/releases?per_page=100&page=1', 'Bearer t'], ['https://api.test/releases?per_page=100&page=2', 'Bearer t']]);
 assert.equal(await latestStableRelease({ source, fetch: answering({ 'https://api.test/releases?per_page=100&page=1': [] }) }), null, 'none published yet');
 await assert.rejects(latestStableRelease({ source, fetch: answering({ 'https://api.test/releases?per_page=100&page=1': { message: 'rate limited' } }) }));
});

test('a newer release whose what\'s-new file cannot be read for another reason fails the check', async () => {
 const fetch = async url => url.includes('/releases?')
  ? new Response(JSON.stringify([{ tag_name: 'v1.3.0', published_at: '2026-11-18T00:00:00Z' }]), { status: 200 })
  : new Response('busy', { status: 500 });
 await assert.rejects(offered({ installed: '1.2.0', local, source, fetch }));
});

test('a main install gets what the published main image brings since its build, dated by the newest entry', async () => {
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), entry(3, '2026-11-19'), ...local] });
 const update = await offered({ installed: 'main', local, source, fetch });
 assert.deepEqual(update, { version: 'main', date: '2026-11-21', entries: [entry(4, '2026-11-21'), entry(3, '2026-11-19')] });
});

// #1231: a newer build keeps each entry in a file of its own. Its folder's names are read from GitHub's tree of it, and
// only the files of issues this build lacks are read.
test('a main install reads the entries\' own files the published build holds, only those it lacks', async () => {
 const seen = [];
 const table = {
  ...published(sha),
  [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(3, '2026-11-19'), ...local],
  [`https://api.test/git/trees/${sha}:lib/whats-new`]: { tree: [
   { path: '2.json', type: 'blob' }, { path: '6.json', type: 'blob' }, { path: '5.json', type: 'blob' },
   { path: 'README.md', type: 'blob' }, { path: '7.json', type: 'tree' },
  ] },
  [`https://raw.test/${sha}/lib/whats-new/6.json`]: entry(6, '2026-11-22'),
  [`https://raw.test/${sha}/lib/whats-new/5.json`]: entry(5, '2026-11-22'),
 };
 const fetch = async url => { seen.push(url); return answering(table)(url); };
 assert.deepEqual(await offered({ installed: 'main', local, source, fetch }),
  { version: 'main', date: '2026-11-22', entries: [entry(6, '2026-11-22'), entry(5, '2026-11-22'), entry(3, '2026-11-19')] });
 assert.ok(!seen.some(url => /\/(2|7)\.json$|README/.test(url)), 'a file this build has, or no entry, is not read');
});

test('a newer release\'s entries\' own files come with it; a folder that cannot be read fails the check', async () => {
 const releases = { 'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v1.3.0', published_at: '2026-11-18T10:00:00Z' }] };
 const fetch = answering({ ...releases,
  'https://raw.test/v1.3.0/lib/whats-new.json': local,
  'https://api.test/git/trees/v1.3.0:lib/whats-new': { tree: [{ path: '4.json', type: 'blob' }] },
  'https://raw.test/v1.3.0/lib/whats-new/4.json': entry(4, '2026-11-18'),
 });
 assert.deepEqual((await offered({ installed: '1.2.0', local, source, fetch }))?.entries, [entry(4, '2026-11-18')]);
 const busy = async url => url.includes('/git/trees/') ? new Response('busy', { status: 500 }) : fetch(url);
 await assert.rejects(offered({ installed: '1.2.0', local, source, fetch: busy }));
 // A file the folder lists that cannot be read fails the check, not an update with no lines (a release from before #442
 // is that, for its missing what's-new file only).
 const lost = async url => url.endsWith('/lib/whats-new/4.json') ? new Response('not found', { status: 404 }) : fetch(url);
 await assert.rejects(offered({ installed: '1.2.0', local, source, fetch: lost }));
 const garbage = async url => url.includes('/git/trees/') ? new Response('{"message":"x"}', { status: 200 }) : fetch(url);
 await assert.rejects(offered({ installed: '1.2.0', local, source, fetch: garbage }));
});

test('a merge the published main image does not carry yet offers nothing, whatever the branch holds', async () => {
 // The branch already has #4; its image was built before it, so `gtmworks update` has nothing to install.
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: local, 'https://raw.test/main/lib/whats-new.json': [entry(4, '2026-11-21'), ...local] });
 assert.equal(await offered({ installed: 'main', local, source, fetch }), null);
 // The same image once the merge is published: the entry is offered.
 const after = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), ...local] });
 assert.deepEqual((await offered({ installed: 'main', local, source, fetch: after }))?.entries, [entry(4, '2026-11-21')]);
});

// #3410: a main build ships the Plan board Add-on of its own commit, and its index names the Add-on image it pins. A build
// whose only difference is that Add-on is still a newer version: it is offered with no lines, dated by its commit, and
// names the Add-on, so hiding one offer does not hide the next.
test('a main build that changes only the Plan board Add-on it pins is an update, with no lines', async () => {
 const addon = digit => `ghcr.io/${repository}-plan-board:main@sha256:${digit.repeat(64)}`;
 const pinning = image => ({ ...published(sha), [`https://raw.test/v2/${repository}/manifests/main`]: { annotations: { 'org.opencontainers.image.revision': sha, 'io.gtmworks.plan-board.image': image } },
  [`https://raw.test/${sha}/lib/whats-new.json`]: local, [`https://api.test/commits/${sha}`]: { commit: { committer: { date: '2026-12-15T09:00:00Z' } } } });
 assert.deepEqual(await offered({ installed: 'main', local, source, fetch: answering(pinning(addon('b'))), addon: addon('a') }),
  { version: 'main', date: '2026-12-15T09:00:00Z', entries: [], addon: addon('b') });
 // The same Add-on, or an install that cannot name its own: nothing new.
 assert.equal(await offered({ installed: 'main', local, source, fetch: answering(pinning(addon('a'))), addon: addon('a') }), null);
 assert.equal(await offered({ installed: 'main', local, source, fetch: answering(pinning(addon('b'))), addon: '' }), null);
 // A build that brings entries names its Add-on too when it differs.
 const both = answering({ ...pinning(addon('b')), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), ...local] });
 assert.deepEqual(await offered({ installed: 'main', local, source, fetch: both, addon: addon('a') }),
  { version: 'main', date: '2026-11-21', entries: [entry(4, '2026-11-21')], addon: addon('b') });
 // An index from before #3410 names no Add-on: as before, nothing without an entry.
 assert.equal(await offered({ installed: 'main', local, source, fetch: answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: local }), addon: addon('a') }), null);
 // A release is not touched by it.
 const releases = answering({ 'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v1.2.0', published_at: '2026-11-18T10:00:00Z' }] });
 assert.equal(await offered({ installed: '1.2.0', local, source, fetch: releases, addon: addon('a') }), null);
});

// #4535: Settings › Add-ons names the version the update would bring. It is read from its source: on main from the Add-on's
// own image, whose commit an unchanged Add-on keeps while gtmworks moves on; on a release from the newer release's tag.
const addonImage = digit => `ghcr.io/${repository}-plan-board:main@sha256:${digit.repeat(64)}`;
const addonBuilt = '2f437a0'.padEnd(40, '1');
const mainCarrying = (digit, version = '0.11.0') => ({ ...published(sha),
 [`https://raw.test/v2/${repository}/manifests/main`]: { annotations: { 'org.opencontainers.image.revision': sha, 'io.gtmworks.plan-board.image': addonImage(digit) } },
 [`https://raw.test/${sha}/lib/whats-new.json`]: local,
 [`https://api.test/commits/${sha}`]: { commit: { committer: { date: '2026-12-15T09:00:00Z' } } },
 [`https://raw.test/token?scope=repository:${repository}-plan-board:pull&service=ghcr.io`]: { token: 'pull' },
 [`https://raw.test/v2/${repository}-plan-board/manifests/sha256:${digit.repeat(64)}`]: { annotations: { 'org.opencontainers.image.revision': addonBuilt } },
 [`https://raw.test/${addonBuilt}/addons/plan-board/package.json`]: { version } });
const carried = async options => (await checkUpdate({ local, source, ...options })).addon;

test('on main, the newest Add-on is named by its version and the commit of its own image, newer or the same', async () => {
 assert.deepEqual(await carried({ installed: 'main', fetch: answering(mainCarrying('b')), addon: addonImage('a') }), { version: '0.11.0 (main 2f437a0)', changed: true });
 // A newer gtmworks with the same Add-on: an update, and no other Add-on.
 const same = answering({ ...mainCarrying('a'), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4), ...local] });
 const check = await checkUpdate({ installed: 'main', local, source, fetch: same, addon: addonImage('a') });
 assert.equal(check.update?.entries.length, 1);
 assert.deepEqual(check.addon, { version: '0.11.0 (main 2f437a0)', changed: false });
 // A build that cannot name its own Add-on cannot tell, as it is not offered another blind.
 assert.equal(await carried({ installed: 'main', fetch: answering(mainCarrying('b')) }), null);
});

test('an Add-on version that cannot be read is not guessed, and the update of gtmworks is still offered', async () => {
 const whole = mainCarrying('b');
 const without = part => answering(Object.fromEntries(Object.entries(whole).filter(([url]) => !url.includes(part))));
 for (const fetch of [without('/addons/plan-board/package.json'), without('-plan-board/manifests/'), without('-plan-board:pull'), answering(mainCarrying('b', 'latest'))]) {
  const check = await checkUpdate({ installed: 'main', local, source, fetch, addon: addonImage('a') });
  assert.equal(check.update?.addon, addonImage('b'));
  assert.deepEqual(check.addon, { version: '', changed: true });
 }
 // An index that names no Add-on tells nothing of it.
 assert.equal(await carried({ installed: 'main', fetch: answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: local }), addon: addonImage('a') }), null);
});

test('on a release, the Add-on is the one at the newer release\'s tag; with no newer release it is this one\'s', async () => {
 const releases = { 'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v1.3.0', published_at: '2026-11-18T10:00:00Z' }] };
 const named = answering({ ...releases, 'https://raw.test/v1.3.0/addons/plan-board/package.json': { version: '0.12.0' } });
 assert.deepEqual(await carried({ installed: '1.2.0', fetch: named }), { version: '0.12.0', changed: null });
 assert.deepEqual(await carried({ installed: '1.3.0', fetch: named }), { version: '', changed: false });
 assert.deepEqual(await carried({ installed: '1.3.0', fetch: named, addon: addonImage('a').replace(':main@', ':0.12.0@') }), { version: '0.12.0', changed: false });
 // Unread, a newer release may carry the same Add-on: nothing is said of it, and the release is still offered.
 const check = await checkUpdate({ installed: '1.2.0', local, source, fetch: answering(releases) });
 assert.equal(check.update?.version, 'v1.3.0');
 assert.equal(check.addon, null);
 // A source install has no channel to check.
 assert.deepEqual(await checkUpdate({ installed: '', local, source, fetch: named }), { update: null, addon: null });
});

test('a hidden update stays hidden until a newer one: a release by its tag, a main build by its entries and its Add-on (#3410)', () => {
 const addon = `ghcr.io/${repository}-plan-board:main@sha256:${'b'.repeat(64)}`;
 assert.equal(updateKey({ version: 'v1.2.3', entries: [entry(4)] }), 'v1.2.3');
 assert.equal(updateKey({ version: 'main', entries: [entry(4), entry(3)] }), 'main:4,3');
 assert.equal(updateKey({ version: 'main', entries: [], addon }), `main::${addon}`);
 // The same entries with another Add-on is another update, so hiding the first does not hide it.
 assert.notEqual(updateKey({ version: 'main', entries: [entry(4)], addon }), updateKey({ version: 'main', entries: [entry(4)], addon: addon.replace(/b{64}$/, 'c'.repeat(64)) }));
});

test('a published main image that records no commit, or cannot be read, fails the check', async () => {
 const noCommit = answering({ ...published(sha), [`https://raw.test/v2/${repository}/manifests/main`]: { annotations: {} } });
 // A package the registry will not give a token for (missing, or private): the check fails and nothing is shown.
 const anonymous = answering({});
 for (const fetch of [noCommit, anonymous]) await assert.rejects(offered({ installed: 'main', local, source, fetch }));
});

test('up to date shows nothing: the same or an older release, or main with nothing new', async () => {
 const fetch = answering({
  'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v1.2.0', published_at: '2026-11-01T00:00:00Z' }],
  ...published(sha),
  [`https://raw.test/${sha}/lib/whats-new.json`]: local,
 });
 assert.equal(await offered({ installed: '1.2.0', local, source, fetch }), null);
 assert.equal(await offered({ installed: '1.10.0', local, source, fetch }), null);
 assert.equal(await offered({ installed: 'main', local, source, fetch }), null);
 // No release published yet.
 assert.equal(await offered({ installed: '1.0.0', local, source, fetch: answering({ 'https://api.test/releases?per_page=100&page=1': [] }) }), null);
});

test('a build with no version (a source checkout, a test image) checks nothing', async () => {
 const fetch = () => { throw new Error('must not be called'); };
 for (const installed of [undefined, '', 'gtmworks-local:237']) assert.equal(await offered({ installed, local, source, fetch }), null);
});

test('offline or a failing check is a failure the caller hides, never an update', async () => {
 const offline = async () => { throw new TypeError('fetch failed'); };
 const failing = async () => new Response('rate limited', { status: 403 });
 const garbage = async () => new Response('{"tag_name":42}', { status: 200 });
 for (const fetch of [offline, failing, garbage]) {
  await assert.rejects(offered({ installed: '1.0.0', local, source, fetch }));
  await assert.rejects(offered({ installed: 'main', local, source, fetch }));
 }
});

test('a remote entry without English is left out, and the Arabic an older entry carries is not read', async () => {
 const half = { issue: 9, date: '2026-11-21', ar: { title: 'عربي بس', body: 'من غير إنجليزي.' } };
 const older = { ...entry(6), ar: { title: 'ع6', body: 'ج6.' } };
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [half, older, entry(5), ...local] });
 assert.deepEqual((await offered({ installed: 'main', local, source, fetch }))?.entries, [entry(6), entry(5)]);
});

test('what\'s new after an update: the entries this person has not seen, or, with no record, those since they joined', () => {
 const list = [entry(3, '2026-11-20'), entry(2, '2026-11-10'), entry(1, '2026-11-01')];
 assert.deepEqual(unseenEntries(list, [1, 2], '2026-10-01T00:00:00Z'), [list[0]]);
 assert.deepEqual(unseenEntries(list, [1, 2, 3], '2026-10-01T00:00:00Z'), []);
 assert.deepEqual(unseenEntries(list, null, '2026-11-05T12:00:00Z'), [list[0], list[1]]);
 // Joined the day of the newest entry, as a fresh install's first Owner does: nothing arrived after them.
 assert.deepEqual(unseenEntries(list, null, '2026-11-20T08:00:00Z'), []);
 // #2235: entries are dated by their Cairo day, and the join is read in that same day. At 23:30Z on the 19th the Owner
 // is already on the 20th in Cairo, so the entry dated the 20th did not arrive after them.
 assert.deepEqual(unseenEntries(list, null, '2026-11-19T23:30:00Z'), []);
 assert.deepEqual(unseenEntries(list, null, undefined), []);
});

test('the check reads this repository on GitHub unless the install names another source', () => {
 assert.deepEqual(updateSource(undefined), { api: `https://api.github.com/repos/${repository}`, raw: `https://raw.githubusercontent.com/${repository}`, registry: 'https://ghcr.io', image: repository });
 assert.deepEqual(updateSource('http://127.0.0.120:8643/'), { api: 'http://127.0.0.120:8643', raw: 'http://127.0.0.120:8643', registry: 'http://127.0.0.120:8643', image: repository });
});

// #1222: the move to the organization is done (#1218), so a main build is read from the repository's own image path alone,
// and no other owner's path is asked for, also when the repository's own has no image this machine can read.
test('a main install reads the repository\'s own image path and no other', async () => {
 const after = '7'.repeat(40);
 const asked = [];
 const table = answering({ ...published(sha), ...published(after, 'another-owner/gtmworks'),
  [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), ...local] });
 const fetch = async (url, init) => { asked.push(url); return table(url, init); };
 assert.deepEqual((await offered({ installed: 'main', local, source, fetch }))?.entries, [entry(4, '2026-11-21')]);
 const registry = asked.filter(url => /\/token\?|\/v2\//.test(url));
 assert.ok(registry.length > 0);
 for (const url of registry) assert.ok(url.includes(`${repository}`) && !url.includes('another-owner'), url);
 // A private package (403) or none at all (404) is an error the check reports, never a turn to another path.
 const refused = async url => url.includes(`repository:${repository}:`) ? new Response('{"errors":[{"code":"DENIED"}]}', { status: 403 }) : table(url);
 await assert.rejects(offered({ installed: 'main', local, source, fetch: refused }), /403/);
 await assert.rejects(offered({ installed: 'main', local, source, fetch: answering({ ...published(after, 'another-owner/gtmworks') }) }));
});

test('a main build older than the installed one is never offered', async () => {
 const older = '6'.repeat(40);
 // It lacks an entry this install has: nothing it carries is new here.
 const fetch = answering({ ...published(older), [`https://raw.test/${older}/lib/whats-new.json`]: [entry(1)] });
 assert.equal(await offered({ installed: 'main', local, source, fetch }), null);
});

// #616: About names the installed version as the image knows it: a release by its tag, a main build as main, and a
// source checkout or test image, which carries none, as built from source.
test('the installed version reads as a release tag, a main build or a source build', () => {
 assert.deepEqual(installedVersion('0.4.2'), { kind: 'release', name: 'v0.4.2' });
 assert.deepEqual(installedVersion('v1.10.0'), { kind: 'release', name: 'v1.10.0' });
 assert.deepEqual(installedVersion('main'), { kind: 'main', name: 'main' });
 for (const value of [undefined, '', ' ', 'main@sha256:abc', '1.2', 'latest']) assert.deepEqual(installedVersion(value), { kind: 'source', name: '' }, String(value));
});
