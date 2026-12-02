import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { owner, movingTo, repository, mainImages } from '../lib/repository.mjs';
import { NAMED, GET, stampGet, readNamed } from '../scripts/repository.mjs';

// #1217: the repository names its owner, and the owner it is moving to, in one place (lib/repository.json), so a move
// changes one line and not 23 files. Markdown and the records under docs/ say what happened and are not read by code.
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const read = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
const code = tracked.filter(path => !path.endsWith('.md') && !path.startsWith('docs/') && path !== NAMED);

test('the owner and the owner it moves to are written in lib/repository.json and nowhere else in code or tests', () => {
 assert.match(owner, /^[a-z0-9-]+$/i);
 assert.equal(repository, `${owner}/gtmworks`);
 for (const name of [owner, movingTo].filter(Boolean)) {
  const word = new RegExp(`\\b${name}\\b`, 'i');
  // get.sh runs alone from a pipe: it holds the one copy scripts/repository.mjs writes, on its own line.
  const found = code.filter(path => word.test(path === GET ? read(path).replace(/^(owner|moving_to)=.*$/gm, '') : read(path)));
  assert.deepEqual(found, [], `${name} is written out in ${found.join(', ')}: take it from lib/repository.mjs`);
 }
});

test('get.sh names the owner lib/repository.json names, as scripts/repository.mjs writes it', () => {
 assert.equal(readFileSync(GET, 'utf8'), stampGet(readFileSync(GET, 'utf8'), readNamed()), 'run: node scripts/repository.mjs write');
 const check = spawnSync(process.execPath, ['scripts/repository.mjs', 'check'], { encoding: 'utf8' });
 assert.equal(check.status, 0, check.stderr);
 // Pointed at another owner, the copy names it, with no move or with one.
 const text = readFileSync(GET, 'utf8');
 assert.match(stampGet(text, { owner: 'another-owner' }), /^owner=another-owner\nmoving_to=$/m);
 assert.match(stampGet(text, { owner: 'another-owner', movingTo: 'another-org' }), /^owner=another-owner\nmoving_to=another-org$/m);
 for (const named of [{ owner: '' }, { owner: 'a b' }, { owner: 'x', movingTo: 'y;rm' }]) assert.throws(() => stampGet(text, named));
 assert.throws(() => stampGet('#!/bin/sh\n', { owner: 'x' }), /exactly one owner=/);
});

test('a main build is looked for under the owner the repository moves to first, then under the present one', () => {
 assert.deepEqual(mainImages, movingTo ? [`${movingTo}/gtmworks`, repository] : [repository]);
});

test('the installer of a source checkout downloads its update from the owner lib/repository.json names', t => {
 // The line install.sh reads it with, run on the file as written and on one pointed at another owner.
 const line = readFileSync('scripts/install.sh', 'utf8').split('\n').find(text => text.includes('lib/repository.json 2>'));
 assert.ok(line, 'install.sh reads lib/repository.json');
 const reading = json => spawnSync('sh', ['-c', `cd "$1" && ${line.trim()} && printf %s "$repository"`, 'sh', json], { encoding: 'utf8' }).stdout;
 assert.equal(reading(process.cwd()), repository);
 const other = mkdtempSync(join(tmpdir(), 'gtmworks-repository-'));
 t.after(() => rmSync(other, { recursive: true, force: true }));
 mkdirSync(join(other, 'lib'));
 writeFileSync(join(other, NAMED), JSON.stringify({ owner: 'another-owner', movingTo: 'another-org' }, null, 2));
 assert.equal(reading(other), 'another-owner/gtmworks');
});
