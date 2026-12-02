#!/usr/bin/env node
// scripts/get.sh runs alone, piped from its raw address, so it cannot read lib/repository.json, the one place that names
// the repository's owner (#1217). This copies the owner, and the owner it is moving to, into get.sh's two lines;
// tests/repository.test.mjs fails while they differ.
//
// Usage: node scripts/repository.mjs write
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NAMED = 'lib/repository.json';
export const GET = 'scripts/get.sh';
const lines = { owner: /^repository_owner=.*$/m, movingTo: /^moving_to=.*$/m };
// A GitHub account's name: letters, digits and hyphens.
const account = /^[a-z0-9][a-z0-9-]*$/i;

/** @param {string} text get.sh @param {{owner:string,movingTo?:string}} named @returns {string} get.sh naming them */
export function stampGet(text, named) {
 if (!account.test(named.owner || '')) throw new Error(`${NAMED} names no owner: ${named.owner}`);
 if (named.movingTo && !account.test(named.movingTo)) throw new Error(`${NAMED} names no owner to move to: ${named.movingTo}`);
 for (const [key, line] of Object.entries(lines)) {
  const found = text.match(new RegExp(line.source, 'gm'))?.length ?? 0;
  if (found !== 1) throw new Error(`${GET} must hold exactly one ${key === 'owner' ? 'repository_owner=' : 'moving_to='} line (found ${found}).`);
 }
 return text.replace(lines.owner, `repository_owner=${named.owner}`).replace(lines.movingTo, `moving_to=${named.movingTo || ''}`);
}

/** @returns {{owner:string,movingTo?:string}} */
export const readNamed = () => JSON.parse(readFileSync(NAMED, 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const mode = process.argv[2];
 const text = readFileSync(GET, 'utf8');
 const stamped = stampGet(text, readNamed());
 if (mode !== 'write') { console.error('Usage: node scripts/repository.mjs write'); process.exit(2); }
 if (stamped !== text) writeFileSync(GET, stamped);
}
