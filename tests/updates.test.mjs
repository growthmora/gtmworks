import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { whatsNew, checkUpdate, latestStableRelease, unseenEntries, updateSource, installedVersion } from '../lib/updates.mjs';
import { repository, movingTo, mainImages } from '../lib/repository.mjs';

// The file as written, before the app leaves out an entry it cannot show.
const written = JSON.parse(readFileSync('lib/whats-new.json', 'utf8'));

// #442: an install tells its Owners when a newer gtmworks exists on its channel, and what it brings.
const entry = (issue, date = '2026-11-20') => ({ issue, date, en: { title: `T${issue}`, body: `B${issue}.` }, ar: { title: `ع${issue}`, body: `ج${issue}.` } });
const local = [entry(2), entry(1)];
const source = { api: 'https://api.test', raw: 'https://raw.test', registry: 'https://raw.test', images: mainImages };
// The path a main build is published under once the repository has moved (#1217).
const moved = `${movingTo}/gtmworks`;
// The commit the published :main image was built from; its what's-new file is read at that commit.
const sha = '365a3b75'.padEnd(40, '0');
// The published :main image, as an anonymous pull reads it: a token, then the index that records the commit it was built
// from (the same annotation the release workflow compares, #448).
const published = (built, image = repository) => ({
  [`https://raw.test/token?scope=repository:${image}:pull&service=ghcr.io`]: { token: 'pull' },
  [`https://raw.test/v2/${image}/manifests/main`]: { annotations: { 'org.opencontainers.image.revision': built } },
});
// A fetch that answers each address from a table; anything else is a 404.
const answering = table => async url => url in table
  ? new Response(JSON.stringify(table[url]), { status: 200 })
  : new Response('not found', { status: 404 });

test('every what\'s-new entry has an issue, a date, and a title and one sentence in English and Arabic', () => {
 assert.ok(written.length > 0);
 assert.equal(whatsNew.length, written.length, 'the app shows every entry written');
 const issues = new Set();
 for (const item of written) {
  assert.ok(Number.isInteger(item.issue) && item.issue > 0, JSON.stringify(item));
  assert.ok(!issues.has(item.issue), `#${item.issue} has one entry`); issues.add(item.issue);
  assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
  for (const language of ['en', 'ar']) {
   assert.ok(item[language]?.title?.trim(), `#${item.issue} ${language} title`);
   assert.ok(item[language]?.body?.trim(), `#${item.issue} ${language} sentence`);
  }
  assert.match(item.ar.title + item.ar.body, /[؀-ۿ]/, `#${item.issue} Arabic is Arabic`);
 }
 const dates = written.map(item => item.date);
 assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');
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
 assert.deepEqual(await checkUpdate({ installed: '1.2.0', local, source, fetch }),
  { version: 'v1.3.0', date: '2026-11-18T10:00:00Z', entries: [entry(3, '2026-11-18')] });
});

test('a newer release from before what\'s-new existed is still an update, with no lines', async () => {
 const fetch = answering({ 'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v2.0.0', published_at: '2026-11-19T00:00:00Z' }] });
 assert.deepEqual(await checkUpdate({ installed: 'v1.9.9', local, source, fetch }), { version: 'v2.0.0', date: '2026-11-19T00:00:00Z', entries: [] });
});

test('every page of releases is read: a newer stable release past a full page of prereleases is found', async () => {
 const prereleases = Array.from({ length: 100 }, (_, i) => ({ tag_name: `v3.0.${i}`, published_at: '2026-11-19T00:00:00Z', prerelease: true }));
 const fetch = answering({
  'https://api.test/releases?per_page=100&page=1': prereleases,
  'https://api.test/releases?per_page=100&page=2': [{ tag_name: 'v2.1.0', published_at: '2026-11-18T00:00:00Z' }],
 });
 assert.equal((await checkUpdate({ installed: '2.0.0', local, source, fetch }))?.version, 'v2.1.0');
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
 await assert.rejects(checkUpdate({ installed: '1.2.0', local, source, fetch }));
});

test('a main install gets what the published main image brings since its build, dated by the newest entry', async () => {
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), entry(3, '2026-11-19'), ...local] });
 const update = await checkUpdate({ installed: 'main', local, source, fetch });
 assert.deepEqual(update, { version: 'main', date: '2026-11-21', entries: [entry(4, '2026-11-21'), entry(3, '2026-11-19')] });
});

test('a merge the published main image does not carry yet offers nothing, whatever the branch holds', async () => {
 // The branch already has #4; its image was built before it, so `gtmworks update` has nothing to install.
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: local, 'https://raw.test/main/lib/whats-new.json': [entry(4, '2026-11-21'), ...local] });
 assert.equal(await checkUpdate({ installed: 'main', local, source, fetch }), null);
 // The same image once the merge is published: the entry is offered.
 const after = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), ...local] });
 assert.deepEqual((await checkUpdate({ installed: 'main', local, source, fetch: after }))?.entries, [entry(4, '2026-11-21')]);
});

test('a published main image that records no commit, or cannot be read, fails the check', async () => {
 const noCommit = answering({ ...published(sha), [`https://raw.test/v2/${repository}/manifests/main`]: { annotations: {} } });
 // A package the registry will not give a token for (missing, or private): the check fails and nothing is shown.
 const anonymous = answering({});
 for (const fetch of [noCommit, anonymous]) await assert.rejects(checkUpdate({ installed: 'main', local, source, fetch }));
});

test('up to date shows nothing: the same or an older release, or main with nothing new', async () => {
 const fetch = answering({
  'https://api.test/releases?per_page=100&page=1': [{ tag_name: 'v1.2.0', published_at: '2026-11-01T00:00:00Z' }],
  ...published(sha),
  [`https://raw.test/${sha}/lib/whats-new.json`]: local,
 });
 assert.equal(await checkUpdate({ installed: '1.2.0', local, source, fetch }), null);
 assert.equal(await checkUpdate({ installed: '1.10.0', local, source, fetch }), null);
 assert.equal(await checkUpdate({ installed: 'main', local, source, fetch }), null);
 // No release published yet.
 assert.equal(await checkUpdate({ installed: '1.0.0', local, source, fetch: answering({ 'https://api.test/releases?per_page=100&page=1': [] }) }), null);
});

test('a build with no version (a source checkout, a test image) checks nothing', async () => {
 const fetch = () => { throw new Error('must not be called'); };
 for (const installed of [undefined, '', 'gtmworks-local:237']) assert.equal(await checkUpdate({ installed, local, source, fetch }), null);
});

test('offline or a failing check is a failure the caller hides, never an update', async () => {
 const offline = async () => { throw new TypeError('fetch failed'); };
 const failing = async () => new Response('rate limited', { status: 403 });
 const garbage = async () => new Response('{"tag_name":42}', { status: 200 });
 for (const fetch of [offline, failing, garbage]) {
  await assert.rejects(checkUpdate({ installed: '1.0.0', local, source, fetch }));
  await assert.rejects(checkUpdate({ installed: 'main', local, source, fetch }));
 }
});

test('a remote entry without both languages is left out', async () => {
 const half = { issue: 9, date: '2026-11-21', en: { title: 'Only English', body: 'No Arabic.' } };
 const fetch = answering({ ...published(sha), [`https://raw.test/${sha}/lib/whats-new.json`]: [half, entry(5), ...local] });
 assert.deepEqual((await checkUpdate({ installed: 'main', local, source, fetch }))?.entries, [entry(5)]);
});

test('what\'s new after an update: the entries this person has not seen, or, with no record, those since they joined', () => {
 const list = [entry(3, '2026-11-20'), entry(2, '2026-11-10'), entry(1, '2026-11-01')];
 assert.deepEqual(unseenEntries(list, [1, 2], '2026-10-01T00:00:00Z'), [list[0]]);
 assert.deepEqual(unseenEntries(list, [1, 2, 3], '2026-10-01T00:00:00Z'), []);
 assert.deepEqual(unseenEntries(list, null, '2026-11-05T12:00:00Z'), [list[0], list[1]]);
 // Joined the day of the newest entry, as a fresh install's first Owner does: nothing arrived after them.
 assert.deepEqual(unseenEntries(list, null, '2026-11-20T08:00:00Z'), []);
 assert.deepEqual(unseenEntries(list, null, undefined), []);
});

test('the check reads this repository on GitHub unless the install names another source', () => {
 assert.deepEqual(updateSource(undefined), { api: `https://api.github.com/repos/${repository}`, raw: `https://raw.githubusercontent.com/${repository}`, registry: 'https://ghcr.io', images: mainImages });
 assert.deepEqual(updateSource('http://127.0.0.120:8643/'), { api: 'http://127.0.0.120:8643', raw: 'http://127.0.0.120:8643', registry: 'http://127.0.0.120:8643', images: mainImages });
 // A main build is looked for under the owner the repository is moving to first, then under the present one.
 assert.deepEqual(mainImages, [moved, repository]);
});

// #1217: after the move a main build is published under the new owner's path, and the present owner's :main stays on
// the last build before it. The registry stand-in answers each path as GitHub's does in the drill (#1216).
test('a main install reads the present path while the new owner has no main image, or only a private one, with no error', async () => {
 const brings = { [`https://raw.test/${sha}/lib/whats-new.json`]: [entry(4, '2026-11-21'), ...local] };
 const none = answering({ ...published(sha), ...brings });
 // A private package: the registry refuses an anonymous token for it (403 DENIED).
 const refused = async (url, init) => url.includes(`repository:${moved}:`) ? new Response('{"errors":[{"code":"DENIED"}]}', { status: 403 }) : none(url, init);
 for (const fetch of [none, refused]) {
  assert.deepEqual((await checkUpdate({ installed: 'main', local, source, fetch }))?.entries, [entry(4, '2026-11-21')]);
 }
});

test('a newer public main image under the new owner is the one offered', async () => {
 const after = '7'.repeat(40);
 const fetch = answering({ ...published(sha), ...published(after, moved),
  [`https://raw.test/${sha}/lib/whats-new.json`]: local,
  [`https://raw.test/${after}/lib/whats-new.json`]: [entry(5, '2026-12-03'), ...local] });
 assert.deepEqual(await checkUpdate({ installed: 'main', local, source, fetch }), { version: 'main', date: '2026-12-03', entries: [entry(5, '2026-12-03')] });
});

test('a main build older than the installed one is never offered, from either path', async () => {
 const older = '6'.repeat(40);
 // It lacks an entry this install has: nothing it carries is new here.
 const lacking = { [`https://raw.test/${older}/lib/whats-new.json`]: [entry(1)] };
 for (const image of [moved, repository]) {
  assert.equal(await checkUpdate({ installed: 'main', local, source, fetch: answering({ ...published(older, image), ...lacking }) }), null, image);
 }
});

// #616: About names the installed version as the image knows it: a release by its tag, a main build as main, and a
// source checkout or test image, which carries none, as built from source.
test('the installed version reads as a release tag, a main build or a source build', () => {
 assert.deepEqual(installedVersion('0.4.2'), { kind: 'release', name: 'v0.4.2' });
 assert.deepEqual(installedVersion('v1.10.0'), { kind: 'release', name: 'v1.10.0' });
 assert.deepEqual(installedVersion('main'), { kind: 'main', name: 'main' });
 for (const value of [undefined, '', ' ', 'main@sha256:abc', '1.2', 'latest']) assert.deepEqual(installedVersion(value), { kind: 'source', name: '' }, String(value));
});
