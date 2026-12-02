import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { entryFile, ordered } from './updates.mjs';

// What's new as this build ships it (#442, #1231), read on the server from the files the image carries (the Dockerfile
// copies lib/): each entry's own file in lib/whats-new/, and the closed list from before them, lib/whats-new.json. A
// page is given it by its server code (About, and Update ready through /api/update); it is read once a process.

/**
 * The shipped list, newest first, from a checkout or an image rooted at `root`.
 * @param {string} [root]
 * @returns {import('./updates.mjs').WhatsNewEntry[]}
 */
export function readWhatsNew(root = process.cwd()) {
 const lib = path.join(root, 'lib');
 const json = file => JSON.parse(readFileSync(file, 'utf8'));
 const files = readdirSync(path.join(lib, 'whats-new')).filter(name => entryFile.test(name)).map(name => json(path.join(lib, 'whats-new', name)));
 return ordered(files, json(path.join(lib, 'whats-new.json')));
}

/** @type {import('./updates.mjs').WhatsNewEntry[] | undefined} */
let shipped;
/** The shipped list, read once. */
export const shippedWhatsNew = () => shipped ??= readWhatsNew();
