// @ts-check
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { app, net } from 'electron';
import { originOf } from './address.mjs';
import { newer, newestWithProgram, programFile, programSaid } from './release.mjs';

// The program updates itself (#5798): it looks for a newer one among gtmworks's releases, fetches it behind the window and
// runs its installer at the next start, or at once when the person asks. Nothing is run whose checksum is not its release's.

const dayMs = 24 * 60 * 60_000, againMs = 60 * 60_000, answerMs = 30_000, fetchMs = 30 * 60_000, settlesMs = 3 * 60_000, perPage = 100;
/** @typedef {{ kind: 'none' | 'looking' | 'fetching' | 'ready' | 'taken' | 'failed', version?: string, trouble?: 'unread' | 'refused' }} Update `trouble` is what the last look met */
/** What is kept between starts: the one fetched, when its installer was started, and one that did not go in. @typedef {{ version: string, file: string, sha512: string, tried?: number, failed?: true }} Kept */

/** Where releases are listed: GitHub, for the program a person installed on Windows. A test names an address on this computer. */
function sourceOf() {
  const named = originOf(process.env.GTMWORKS_DESKTOP_UPDATES ?? '');
  if ('origin' in named && named.origin.startsWith('http:')) return named.origin;
  if (!app.isPackaged || process.platform !== 'win32') return null;
  const { owner } = JSON.parse(readFileSync(join(process.resourcesPath, 'repository.json'), 'utf8'));
  return `https://api.github.com/repos/${owner}/gtmworks`;
}

/** @param {{ changed: () => void }} program */
export function openUpdates({ changed }) {
  const source = sourceOf(), version = app.getVersion();
  const folder = join(app.getPath('userData'), 'update'), record = `${folder}.json`;
  /** @type {Update} */
  let update = { kind: 'none' };
  /** @type {Kept | null} */
  let kept = null;
  let nextLook = 0, busy = false;
  const set = (/** @type {Update} */ to) => { update = to; changed(); };
  const keep = (/** @type {Kept | null} */ to) => { kept = to; if (to) { writeFileSync(`${record}.new`, JSON.stringify(to)); renameSync(`${record}.new`, record); } else rmSync(record, { force: true }); };
  // An installer that has just started this program may still hold its own file, which the next start clears.
  const clear = () => { try { rmSync(folder, { recursive: true, force: true }); } catch { /* the next start's */ } };
  const whole = async (/** @type {Kept} */ { file, sha512 }) => {
    const hash = createHash('sha512');
    try { for await (const part of createReadStream(join(folder, file))) hash.update(part); } catch { return false; }
    return hash.digest('hex') === sha512;
  };

  /** Starts the installer of the one fetched, which closes this program, puts itself in and starts it again; false when it cannot. */
  async function run() {
    if (!kept || kept.failed || !await whole(kept)) { keep(null); clear(); return false; }
    const at = kept;
    keep({ ...at, tried: Date.now() });
    const started = await new Promise(resolve => {
      const child = spawn(join(folder, at.file), ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
      child.once('spawn', () => { child.unref(); resolve(true); });
      child.once('error', () => resolve(false));
    });
    if (!started) { keep({ ...at, failed: true }); set({ kind: 'failed', version: at.version }); }
    return started;
  }

  const ask = async (/** @type {string} */ url) => {
    const answer = await net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(answerMs) });
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
    return answer.text();
  };
  async function newest() {
    for (let page = 1; ; page++) {
      const listed = JSON.parse(await ask(`${source}/releases?per_page=${perPage}&page=${page}`)), found = newestWithProgram(listed);
      if (found || !Array.isArray(listed) || listed.length < perPage) return found;
    }
  }
  /** Fetches a file whole beside its place and puts it there only when it is the release's; false when it is not. @param {NonNullable<ReturnType<typeof programSaid>>} program */
  async function fetched({ url, file, size, sha512 }) {
    clear(); mkdirSync(folder, { recursive: true });
    const answer = await net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(fetchMs) });
    if (!answer.ok || !answer.body) throw new Error(`${url} answered ${answer.status}`);
    const part = join(folder, `${file}.part`), hash = createHash('sha512'), to = await open(part, 'w', 0o700);
    let had = 0;
    try {
      for await (const bytes of /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (answer.body))) {
        had += bytes.length;
        if (had > size) break;
        hash.update(bytes); await to.write(bytes);
      }
    } finally { await to.close(); }
    if (had !== size || hash.digest('hex') !== sha512) { clear(); return false; }
    renameSync(part, join(folder, file));
    return true;
  }

  /** Whether the installer started last is still at work: it closes this program when it gets there. One that took too long did not go in. */
  function working() {
    if (!kept?.tried || kept.failed) return false;
    if (Date.now() - kept.tried < settlesMs) return true;
    keep({ ...kept, failed: true }); clear(); set({ kind: 'failed', version: kept.version });
    return false;
  }

  /** Looks for a newer program and fetches it. `asked`: by the person, who may want one again that did not go in. */
  async function look(asked = false) {
    if (!source || busy || update.kind === 'ready' || working()) return;
    busy = true;
    // What this start said stays until the person read it, or there is a newer one to fetch.
    const say = (/** @type {Update} */ to) => { if (asked || !['taken', 'failed'].includes(update.kind)) set(to); };
    say({ kind: 'looking' });
    try {
      const release = await newest();
      if (!release || !newer(release.version, version) || kept?.failed && kept.version === release.version && !asked) say({ kind: 'none' });
      else {
        const program = programSaid(await ask(release.files.get(programFile) ?? ''), release);
        if (program) set({ kind: 'fetching', version: program.version });
        if (program && await fetched(program)) {
          keep({ version: program.version, file: program.file, sha512: program.sha512 });
          set({ kind: 'ready', version: program.version });
        } else say({ kind: 'none', trouble: 'refused' });
      }
      nextLook = Date.now() + dayMs;
    } catch { nextLook = Date.now() + againMs; say({ kind: 'none', trouble: 'unread' }); }
    busy = false;
  }

  return {
    version, on: source !== null,
    get state() { return update; },
    look, run,
    /** Looks when a day has passed since it last could, or an hour since it could not. */
    daily() { if (Date.now() >= nextLook) void look(); },
    /** The person read the line. */
    read() { if (update.kind === 'taken' || update.kind === 'failed') set({ kind: 'none' }); },
    /** At a start, before the window: says what became of the one fetched, or puts it in. True when the installer has this program's place. */
    async begin() {
      try { kept = JSON.parse(readFileSync(record, 'utf8')); } catch { /* nothing was fetched */ }
      if (!kept) { clear(); return false; }
      if (kept.version === version) { update = { kind: 'taken', version }; keep(null); clear(); return false; }
      if (!source || !newer(kept.version, version)) { keep(null); clear(); return false; }
      if (kept.failed) { update = { kind: 'failed', version: kept.version }; return false; }
      if (kept.tried) { working(); return false; }
      return run();
    },
  };
}
