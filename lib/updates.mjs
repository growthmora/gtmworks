import { repository } from './repository.mjs';

// Update ready (#442): what's new is one entry per change a person can see, newest first, in English (ADR 0070), shipped
// in the image. Each entry is a file of its own, lib/whats-new/<issue>.json, so two pull requests never write the same file
// to add theirs (#1231); lib/whats-new.json holds the entries from before, closed, and is still read, since an install of
// a build from before #1231 reads only it to learn of a newer one. The server reads the shipped list (lib/whats-new.mjs).
// The image knows its own version from the release that built it (GTMWORKS_VERSION:
// X.Y.Z for a release, main for a main build, nothing for a source checkout or a test image, which check nothing).
const semver = version => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version || '')?.slice(1).map(Number);
const newer = (a, b) => { const [x, y] = [semver(a), semver(b)]; const i = x && y ? x.findIndex((n, j) => n !== y[j]) : -1; return i >= 0 && x[i] > y[i]; };
const text = part => typeof part?.title === 'string' && !!part.title.trim() && typeof part.body === 'string' && !!part.body.trim();
// The closed list and 3700.json also carry an `ar` half, their English again, for an install that asks for one
// (lib/whats-new/README.md). Nothing here reads it.
const valid = item => Number.isInteger(item?.issue) && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && text(item.en);
// The remote file is read from the network: only well-formed entries, with only their own fields, reach the page.
const clean = list => Array.isArray(list) ? list.filter(valid).map(({ issue, date, en }) => ({ issue, date, en: { title: en.title, body: en.body } })) : [];

/** @typedef {{ issue: number, date: string, en: { title: string, body: string } }} WhatsNewEntry */

/** The name an entry's own file has in lib/whats-new/: its issue. */
export const entryFile = /^(\d+)\.json$/;

/**
 * The what's-new list, newest first, from the entries' own files (lib/whats-new/<issue>.json) and the closed list from
 * before them (lib/whats-new.json, already newest first, its order kept). Newest is the later date; on one day an entry
 * of its own file comes before the closed list, and the higher issue first. An issue is listed once, and an entry that
 * cannot be shown is left out.
 * @param {unknown[]} files
 * @param {unknown} closed
 * @returns {WhatsNewEntry[]}
 */
export function ordered(files, closed) {
 const own = clean(files).sort((a, b) => b.issue - a.issue);
 const seen = new Set();
 return [...own, ...clean(closed)].filter(item => !seen.has(item.issue) && seen.add(item.issue))
  .sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
}

/**
 * The installed version as About names it (#616), from the image's GTMWORKS_VERSION: a release by its vX.Y.Z tag, a
 * main build as main, and anything else (a source checkout or a test image, which carry none) as built from source.
 */
export const installedVersion = value => {
 const version = (value || '').trim();
 if (version === 'main') return { kind: 'main', name: 'main' };
 return semver(version) ? { kind: 'release', name: version.startsWith('v') ? version : `v${version}` } : { kind: 'source', name: '' };
};

/**
 * Where the newest version is read: GitHub, a public registry, or another source the install names (tests). `image` is
 * the path a main build is published under, the repository's own (lib/repository.mjs, #1222).
 */
export const updateSource = base => {
 const root = (base || '').replace(/\/+$/, '');
 const github = { api: `https://api.github.com/repos/${repository}`, raw: `https://raw.githubusercontent.com/${repository}`, registry: 'https://ghcr.io' };
 return { ...(root ? { api: root, raw: root, registry: root } : github), image: repository };
};

/**
 * The latest stable release, as GitHub lists it (its `tag_name`, `published_at` and `assets`), or null when none is
 * published. Stable is the highest vX.Y.Z GitHub does not mark as a prerelease or a draft, as gtmworks update picks it
 * (scripts/get.sh latest_release), not GitHub's latest, which is the last published and may be a hotfix of an older
 * line. Every page is read, 100 releases a page, up to one with fewer. Update ready reads it (checkUpdate), and so does
 * the install proof's release-update area, which installs it (scripts/latest-release.mjs, #483). It throws when the
 * list cannot be read.
 */
export async function latestStableRelease({ source = updateSource(), fetch = globalThis.fetch, headers = {}, signal } = {}) {
 const list = [];
 for (let page = 1; ; page++) {
  const url = `${source.api}/releases?per_page=100&page=${page}`;
  const response = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal });
  if (!response.ok) throw Object.assign(new Error(`${url} answered ${response.status}`), { status: response.status });
  const one = await response.json();
  if (!Array.isArray(one)) throw new Error('the list of releases is unreadable');
  list.push(...one);
  if (one.length < 100) break;
 }
 // A tag without its v is not a release by this rule, as scripts/get.sh reads only vX.Y.Z.
 return list.filter(item => !item?.draft && !item?.prerelease && /^v\d+\.\d+\.\d+$/.test(item?.tag_name ?? '') && typeof item.published_at === 'string')
  .reduce((best, item) => !best || newer(item.tag_name, best.tag_name) ? item : best, null);
}

/** @typedef {{ version: string, changed: boolean | null }} CarriedAddon */

/** The digest of an image reference (name:tag@sha256:…), or '' for anything else. */
const digestOf = image => /@(sha256:[a-f0-9]{64})$/.exec(typeof image === 'string' ? image.trim() : '')?.[1] ?? '';

/**
 * The newest version on this install's channel, when it is newer than the installed one: `{version, date, entries}`
 * with the entries the installed build lacks. A release is newer by its tag; main is newer when the published `:main`
 * image, the one `gtmworks update` installs, brings at least one entry, or pins another Plan board Add-on than this
 * build's own (`addon`, the image this build pins; #3410): a main build ships the Add-on of its own commit, so a merged
 * Plan board change with no entry is still something new a person uses. Such an update names that Add-on (`addon`) and,
 * with no entry to date it, is dated by its commit. A main build with neither has nothing to tell anyone. null when up
 * to date or when nothing is installed from a release; it throws when the check fails (offline, refused, unreadable),
 * which the caller hides.
 *
 * It is answered as `update`, beside `addon`: the Plan board Add-on that newest version carries, for Settings › Add-ons
 * (#4535, addonNext in lib/addons.mjs), or null when the check cannot tell. `version` is named as the install names the
 * one it runs (public.install_addons.version: X.Y.Z, and on main its build after it), or '' when it was not read;
 * `changed` whether it is another Add-on than this build pins, null on a newer release, where only the version can tell.
 * @returns {Promise<{ update: { version: string, date: string, entries: WhatsNewEntry[], addon?: string } | null, addon: CarriedAddon | null }>}
 */
export async function checkUpdate({ installed, local, source = updateSource(), fetch = globalThis.fetch, addon = '' }) {
 if (installed !== 'main' && !semver(installed)) return { update: null, addon: null };
 // One deadline for the whole check: a main check makes several reads (token, index, what's-new) and the page should not
 // wait each time over for a registry that does not answer.
 const signal = AbortSignal.timeout(8000);
 const read = async (url, headers = { accept: 'application/json' }) => {
  const response = await fetch(url, { headers, signal });
  if (!response.ok) throw Object.assign(new Error(`${url} answered ${response.status}`), { status: response.status });
  return response.json();
 };
 const known = new Set(local.map(item => item.issue));
 // An image's published index, read with an anonymous pull token, and the commit it records it was built from.
 const publishedIndex = async (image, reference) => {
  const token = await read(`${source.registry}/token?scope=repository:${image}:pull&service=ghcr.io`).then(body => body?.token);
  if (typeof token !== 'string' || !token) throw new Error('the registry gave no pull token');
  const index = await read(`${source.registry}/v2/${image}/manifests/${reference}`, {
   accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
   authorization: `Bearer ${token}`,
  });
  const revision = index?.annotations?.['org.opencontainers.image.revision'];
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error(`the published ${image} image records no commit`);
  // The Plan board Add-on a gtmworks build pins (#3410); an index from before then names none.
  const pinned = index?.annotations?.['io.gtmworks.plan-board.image'];
  return { revision, addon: digestOf(pinned) ? pinned : '' };
 };
 // The Add-on's own version at a commit or a tag, or '' when it cannot be read: a name that was not read never fails the
 // check of gtmworks itself (#4535).
 const addonVersionAt = async ref => {
  const version = (await read(`${source.raw}/${ref}/addons/plan-board/package.json`))?.version;
  return /^\d+\.\d+\.\d+$/.test(version) ? version : '';
 };
 // A main build of the Add-on is named by the commit its own image was built from, which an unchanged Add-on keeps while
 // gtmworks moves on (.github/workflows/release.yml, plan-board-main): X.Y.Z (main abcdefg).
 const mainAddonVersion = async image => {
  const { revision } = await publishedIndex(`${source.image}-plan-board`, digestOf(image));
  const version = await addonVersionAt(revision);
  return version && `${version} (main ${revision.slice(0, 7)})`;
 };
 // What a build brings that this one lacks: its closed list, and the entries' own files it holds that this one does not.
 // GitHub's raw files do not list a folder, so the folder's names are read from its tree, which lists every file at once;
 // a build from before #1231 has no folder (404). Only the files of issues this build lacks are read. A release from before
 // #442 has no what's-new file at all (404, `release`): it is still an update, with no lines. Any other failure, an
 // entry's file the folder lists included, fails the check.
 const since = async (ref, release = false) => {
  const closed = await read(`${source.raw}/${ref}/lib/whats-new.json`).catch(error => { if (release && error?.status === 404) return []; throw error; });
  if (!Array.isArray(closed)) throw new Error('the what\'s-new file is unreadable');
  const folder = await read(`${source.api}/git/trees/${ref}:lib/whats-new`).catch(error => { if (error?.status === 404) return { tree: [] }; throw error; });
  if (!Array.isArray(folder?.tree)) throw new Error('the what\'s-new folder is unreadable');
  const issues = folder.tree.map(item => item?.type === 'blob' && entryFile.exec(item.path ?? '')?.[1]).filter(Boolean).map(Number).filter(issue => !known.has(issue));
  const files = await Promise.all(issues.map(issue => read(`${source.raw}/${ref}/lib/whats-new/${issue}.json`)));
  return ordered(files, closed).filter(item => !known.has(item.issue));
 };
 if (installed === 'main') {
  // The branch can be ahead of the published image for a whole CI and release run, and stays ahead forever for a commit
  // whose CI failed: an offer read from the branch names a version the updater cannot install, and Update now does
  // nothing (#468). The image records the commit it was built from in its index annotations, the value the release
  // workflow reads back (#448): an anonymous pull token for the public package, then the index at its revision.
  const { revision, addon: published } = await publishedIndex(source.image, 'main');
  const [entries, version] = await Promise.all([since(revision), published ? mainAddonVersion(published).catch(() => '') : '']);
  // Another Add-on only when both builds name theirs: a build that cannot name its own is not offered one blind.
  const bothNamed = !!digestOf(addon) && !!published;
  const changed = bothNamed && digestOf(published) !== digestOf(addon);
  const carried = bothNamed ? { version, changed } : null;
  const named = changed ? { addon: published } : {};
  if (entries.length) return { update: { version: 'main', date: entries.map(item => item.date).sort().at(-1), entries, ...named }, addon: carried };
  if (!changed) return { update: null, addon: carried };
  const date = (await read(`${source.api}/commits/${revision}`))?.commit?.committer?.date;
  if (typeof date !== 'string' || Number.isNaN(Date.parse(date))) throw new Error('the published main commit has no date');
  return { update: { version: 'main', date, entries: [], ...named }, addon: carried };
 }
 const release = await latestStableRelease({ source, fetch, signal });
 // No newer release: the Add-on this one pins, by its version's tag, is the newest published for it.
 if (!release || !newer(release.tag_name, installed)) return { update: null, addon: { version: /:(\d+\.\d+\.\d+)@/.exec(addon)?.[1] ?? '', changed: false } };
 const [entries, version] = await Promise.all([since(release.tag_name, true), addonVersionAt(release.tag_name).catch(() => '')]);
 // A newer release may carry the same Add-on, so one whose version was not read is not known to bring another.
 return { update: { version: release.tag_name, date: release.published_at, entries }, addon: version ? { version, changed: null } : null };
}

/**
 * The name an offered update is hidden under until a newer one (app/update-ready.tsx, #442): a release by its tag, a
 * main build by what it brings, so each newer merge with an entry, or with another Plan board Add-on (#3410), is a newer
 * version.
 * @param {{ version: string, entries: { issue: number }[], addon?: string }} update
 */
export const updateKey = update => update.version === 'main'
 ? `main:${update.entries.map(item => item.issue).join(',')}${update.addon ? `:${update.addon}` : ''}`
 : update.version;

// An entry is dated by the Cairo day it merged on (lib/whats-new/README.md), so the join is read in that same day: an
// Owner who joins late in the UTC evening is already on the next Cairo day, and an entry dated that day did not arrive
// after them (#2235). A date's day is its own, whatever the reader's zone.
const cairoDay = value => {
 if (typeof value !== 'string') return '';
 const time = Date.parse(value);
 if (Number.isNaN(time)) return '';
 const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(time));
 const part = type => parts.find(item => item.type === type)?.value;
 return `${part('year')}-${part('month')}-${part('day')}`;
};

/**
 * What's new after an update, for one person in one browser: the shipped entries they have not seen (`seen`, the issues
 * recorded when they last saw it), or with no record the entries dated after the Cairo day they joined, so a fresh
 * install's first Owner is shown nothing and an Owner from before the update is shown what arrived.
 */
export function unseenEntries(local, seen, joined) {
 if (Array.isArray(seen)) { const shown = new Set(seen); return local.filter(item => !shown.has(item.issue)); }
 const day = cairoDay(joined);
 return day ? local.filter(item => item.date > day) : [];
}
