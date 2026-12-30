// The two files of the latest stable release, as GitHub Releases publishes them (#483): `node scripts/latest-release.mjs
// <dir>` writes docker-compose.install.yml and install.sh into <dir> and prints the release's tag. The release is the one
// Update ready offers and `gtmworks update` installs (lib/updates.mjs latestStableRelease), read from the releases list
// on every run, so the install proof's release-update area moves with each release. The files are checked against each
// other as scripts/get.sh checks a download: install.sh names one image by digest and the compose file runs it.
// `node scripts/latest-release.mjs <dir> <vX.Y.Z>` writes that one published release's files instead: the area also
// updates from v0.3.0, the last release before the old board's tables were dropped, whatever the latest is (#1296).
// GH_TOKEN, when set (CI), only reaches the GitHub API, so a shared runner is not held to the anonymous rate limit.
// A request GitHub fails for a moment is asked again (#5508); scripts/get.sh has `curl --retry` for the same files.
// It exits non-zero when no stable release is published, the named one is not, or its files cannot be read.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { latestStableRelease, updateSource } from '../lib/updates.mjs';

const files = ['docker-compose.install.yml', 'install.sh'];

// The answers curl's --retry counts as transient; any other (a 404, a 403) is GitHub's answer.
const transient = new Set([408, 429, 500, 502, 503, 504]);

// `fetch`, asked again after each of `waits` (milliseconds) when the answer is transient, the connection fails or the body is
// cut. An attempt that stalls fails within its own minute, not at the end of the install job.
const retrying = (fetch, waits) => async (url, init) => {
 for (let attempt = 0; ; attempt++) {
  const last = attempt === waits.length;
  let problem;
  try {
   const response = await fetch(url, { ...init, signal: AbortSignal.timeout(60000) });
   if (last || !transient.has(response.status)) return response.ok ? new Response(await response.text(), { status: response.status }) : response;
   problem = `answered ${response.status}`;
  } catch (error) {
   if (last) throw error;
   problem = `failed (${error.message})`;
  }
  console.error(`the latest release: ${url} ${problem}; asking again in ${waits[attempt] / 1000} s`);
  await pause(waits[attempt]);
 }
};

// The one published release a tag names, as GitHub lists it; never a draft or a prerelease.
async function namedRelease(tag, { source = updateSource(), fetch, headers }) {
 if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`${tag} is not a release tag (vX.Y.Z)`);
 const url = `${source.api}/releases/tags/${tag}`;
 const response = await fetch(url, { headers: { accept: 'application/json', ...headers } });
 if (!response.ok) throw new Error(`${url} answered ${response.status}`);
 const release = await response.json();
 if (release?.tag_name !== tag || release.draft || release.prerelease) throw new Error(`${tag} is not a published stable release`);
 return release;
}

export async function downloadLatestRelease(dir, { fetch: ask = globalThis.fetch, token = process.env.GH_TOKEN, source, tag, waits = [5000, 15000, 30000] } = {}) {
 const fetch = retrying(ask, waits);
 const headers = token ? { authorization: `Bearer ${token}` } : {};
 const release = tag ? await namedRelease(tag, { source, fetch, headers }) : await latestStableRelease({ source, fetch, headers });
 if (!release) throw new Error('no stable gtmworks release is published yet');
 const text = {};
 for (const name of files) {
  const url = release.assets?.find(asset => asset?.name === name)?.browser_download_url;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error(`${release.tag_name} publishes no ${name}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  text[name] = await response.text();
 }
 const images = [...text['install.sh'].matchAll(/^release_image=(.*)$/gm)].map(match => match[1]);
 if (images.length !== 1 || !/@sha256:[a-f0-9]{64}$/.test(images[0])) throw new Error(`${release.tag_name}'s install.sh names no one image by digest`);
 if (!text['docker-compose.install.yml'].split('\n').some(line => line.trim() === `image: ${images[0]}`)) {
  throw new Error(`${release.tag_name}'s docker-compose.install.yml does not run ${images[0]}`);
 }
 await mkdir(dir, { recursive: true });
 for (const name of files) await writeFile(join(dir, name), text[name]);
 return release.tag_name;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const [dir, tag] = process.argv.slice(2);
 if (!dir) { console.error('usage: node scripts/latest-release.mjs <dir> [vX.Y.Z]'); process.exit(2); }
 try { console.log(await downloadLatestRelease(dir, { tag })); } catch (error) { console.error(`the latest release: ${error.message}`); process.exit(1); }
}
