// @ts-check
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * @typedef {{ id: string, origin: string, name: string, allowed: Record<string, boolean>, quiet?: boolean }} Install `id` names its storage; `quiet` is one whose waiting things are not notified
 * @typedef {{ installs: Install[], current: string | null, window: { x?: number, y?: number, width: number, height: number, maximized?: boolean } }} State
 */

/** What this computer keeps between starts: the installs, the one open and the window's place. Nothing an install said but its name. */
export function openStore(/** @type {string} */ file) {
  /** @type {State} */
  let state = { installs: [], current: null, window: { width: 1280, height: 860 } };
  try { state = { ...state, ...JSON.parse(readFileSync(file, 'utf8')) }; }
  catch (error) {
    // A file that cannot be read is set aside, never written over: it holds the names of the storages on this disk.
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') try { renameSync(file, `${file}.unread`); } catch { /* the program still opens */ }
  }
  return {
    state,
    /** Written whole beside the file and then put in its place, so a cut never leaves half of it. */
    save() {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, JSON.stringify(state, null, 1));
      renameSync(`${file}.new`, file);
    },
  };
}
