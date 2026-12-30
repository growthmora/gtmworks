import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadLatestRelease } from '../scripts/latest-release.mjs';
import { repository } from '../lib/repository.mjs';

// #483: the install proof's release-update area installs the latest stable release from its own two published files.
const source = { api: 'https://api.test' };
const image = `ghcr.io/${repository}:1.3.0@sha256:${'a'.repeat(64)}`;
const asset = (tag, name) => ({ name, browser_download_url: `https://download.test/${tag}/${name}` });
const release = (tag, extra = {}) => ({ tag_name: tag, published_at: '2026-11-18T00:00:00Z', assets: [asset(tag, 'docker-compose.install.yml'), asset(tag, 'install.sh')], ...extra });
const served = (list, files) => {
 const asked = [];
 const fetch = async (url, init) => {
  asked.push([url, init?.headers?.authorization]);
  if (url.startsWith('https://api.test/releases?')) return new Response(JSON.stringify(list), { status: 200 });
  return url in files ? new Response(files[url], { status: 200 }) : new Response('not found', { status: 404 });
 };
 return { fetch, asked };
};
const good = {
 'https://download.test/v1.3.0/docker-compose.install.yml': `services:\n  web:\n    image: ${image}\n`,
 'https://download.test/v1.3.0/install.sh': `#!/bin/sh\nrelease_image=${image}\n`,
};

test('the latest stable release\'s two files are written to the folder, and its tag is the answer', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'latest-release-'));
 const { fetch, asked } = served([release('v1.2.1'), release('v1.3.0'), release('v1.4.0', { prerelease: true })], good);
 assert.equal(await downloadLatestRelease(dir, { fetch, source, token: 't' }), 'v1.3.0');
 assert.equal(readFileSync(join(dir, 'install.sh'), 'utf8'), good['https://download.test/v1.3.0/install.sh']);
 assert.equal(readFileSync(join(dir, 'docker-compose.install.yml'), 'utf8'), good['https://download.test/v1.3.0/docker-compose.install.yml']);
 // The token reaches the API's list only, never a download.
 assert.deepEqual(asked, [['https://api.test/releases?per_page=100&page=1', 'Bearer t'], ['https://download.test/v1.3.0/docker-compose.install.yml', undefined], ['https://download.test/v1.3.0/install.sh', undefined]]);
});

test('no release, a missing file, or two files of different releases write nothing', async () => {
 const cases = [
  [[], good, /no stable gtmworks release/],
  [[release('v1.3.0', { assets: [asset('v1.3.0', 'install.sh')] })], good, /publishes no docker-compose\.install\.yml/],
  [[release('v1.3.0')], { ...good, 'https://download.test/v1.3.0/install.sh': `#!/bin/sh\nrelease_image=ghcr.io/${repository}:1.3.0\n` }, /names no one image by digest/],
  [[release('v1.3.0')], { ...good, 'https://download.test/v1.3.0/docker-compose.install.yml': `services:\n  web:\n    image: ghcr.io/${repository}:1.2.0@sha256:${'b'.repeat(64)}\n` }, /does not run/],
  [[release('v1.3.0')], { 'https://download.test/v1.3.0/install.sh': good['https://download.test/v1.3.0/install.sh'] }, /answered 404/],
 ];
 for (const [list, files, error] of cases) {
  const dir = join(mkdtempSync(join(tmpdir(), 'latest-release-')), 'out');
  await assert.rejects(downloadLatestRelease(dir, { fetch: served(list, files).fetch, source, token: '' }), error);
  assert.equal(existsSync(dir), false, `nothing written: ${error}`);
 }
});

// #1296: the area also updates from v0.3.0, the last release before the old board's tables were dropped, whatever the
// latest is: the tag names one published stable release, read by its own address, with the same checks on its files.
test('a named release\'s two files are written from its own address, and a draft, a prerelease or a bad tag writes nothing', async () => {
 const byTag = (answer, files = good) => {
  const asked = [];
  const fetch = async (url, init) => {
   asked.push([url, init?.headers?.authorization]);
   if (url === 'https://api.test/releases/tags/v1.3.0') return answer ? new Response(JSON.stringify(answer), { status: 200 }) : new Response('not found', { status: 404 });
   return url in files ? new Response(files[url], { status: 200 }) : new Response('not found', { status: 404 });
  };
  return { fetch, asked };
 };
 const dir = mkdtempSync(join(tmpdir(), 'latest-release-'));
 const { fetch, asked } = byTag(release('v1.3.0'));
 assert.equal(await downloadLatestRelease(dir, { fetch, source, token: 't', tag: 'v1.3.0' }), 'v1.3.0');
 assert.equal(readFileSync(join(dir, 'install.sh'), 'utf8'), good['https://download.test/v1.3.0/install.sh']);
 assert.deepEqual(asked.map(([url]) => url), ['https://api.test/releases/tags/v1.3.0', 'https://download.test/v1.3.0/docker-compose.install.yml', 'https://download.test/v1.3.0/install.sh']);
 assert.equal(asked[0][1], 'Bearer t');
 const cases = [
  [release('v1.3.0', { draft: true }), 'v1.3.0', /not a published stable release/],
  [release('v1.3.0', { prerelease: true }), 'v1.3.0', /not a published stable release/],
  [null, 'v1.3.0', /answered 404/],
  [release('v1.3.0'), 'main', /not a release tag/],
 ];
 for (const [answer, tag, error] of cases) {
  const out = join(mkdtempSync(join(tmpdir(), 'latest-release-')), 'out');
  await assert.rejects(downloadLatestRelease(out, { fetch: byTag(answer).fetch, source, token: '', tag }), error);
  assert.equal(existsSync(out), false, `nothing written: ${error}`);
 }
});

// #5508: GitHub answered 503 to one download and the whole area failed; scripts/get.sh asks for the same files with
// `curl --retry 3`. A transient failure is asked again, and any other answer is the answer.
const compose = 'https://download.test/v1.3.0/docker-compose.install.yml';
const failing = (at, failures) => {
 const { fetch: answer, asked } = served([release('v1.3.0')], good);
 const signals = [];
 const fetch = async (url, init) => {
  if (!url.startsWith(at)) return answer(url, init);
  signals.push(init?.signal);
  if (!failures.length) return answer(url, init);
  asked.push([url]);
  const failure = failures.shift();
  if (typeof failure === 'number') return new Response('unavailable', { status: failure });
  if (failure === 'cut body') return new Response(new ReadableStream({ start: body => body.error(new TypeError('terminated')) }));
  throw failure;
 };
 return { fetch, signals, times: () => asked.filter(([url]) => url.startsWith(at)).length };
};

test('a list or a download GitHub fails for a moment is asked again, each time with its own minute', async () => {
 const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
 for (const at of ['https://api.test/releases?', compose]) {
  for (const failures of [[503], [500, 502, 504], [429, 408], [new TypeError('fetch failed'), timeout], ['cut body']]) {
   const dir = mkdtempSync(join(tmpdir(), 'latest-release-'));
   const expected = failures.length + 1;
   const { fetch, signals, times } = failing(at, [...failures]);
   assert.equal(await downloadLatestRelease(dir, { fetch, source, token: '', waits: [0, 0, 0] }), 'v1.3.0');
   assert.equal(readFileSync(join(dir, 'docker-compose.install.yml'), 'utf8'), good[compose]);
   assert.equal(times(), expected);
   assert.equal(new Set(signals).size, expected, 'an attempt that timed out does not end the next one');
  }
 }
});

test('a failure that does not pass is said after the last attempt, and a refusal is asked once', async () => {
 const cases = [
  [[503, 503, 503, 503], 4, /docker-compose\.install\.yml answered 503/],
  [[404], 1, /answered 404/],
  [[403], 1, /answered 403/],
 ];
 for (const [failures, asked, error] of cases) {
  const dir = join(mkdtempSync(join(tmpdir(), 'latest-release-')), 'out');
  const { fetch, times } = failing(compose, failures);
  await assert.rejects(downloadLatestRelease(dir, { fetch, source, token: '', waits: [0, 0, 0] }), error);
  assert.equal(times(), asked);
  assert.equal(existsSync(dir), false, `nothing written: ${error}`);
 }
});
