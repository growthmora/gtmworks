import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { owner, repository, repositoryUrl } from '../lib/repository.mjs';
import { NAMED, GET, stampGet, readNamed } from '../scripts/repository.mjs';

// #1217: the repository names its owner in one place (lib/repository.json), so a move changes one line and not 23
// files. Since the move (#1218) it names the organization alone (#1222). Markdown and the records under docs/ say what happened and are not read by code.
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const read = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
// GitHub's issue chooser reads this file itself and cannot take the owner from lib/repository.json, so its two links name
// the owner; the test below holds them to the one place.
const TEMPLATE = '.github/ISSUE_TEMPLATE/config.yml';
// The plugin cannot read the app's modules, so it ships a copy (#4561); the test below holds it to the one place.
const PLUGIN = 'lib/engine/gtmworks-plugin/repository.json';
const code = tracked.filter(path => !path.endsWith('.md') && !path.startsWith('docs/') && path !== NAMED && path !== TEMPLATE && path !== PLUGIN);
// The owner the one place must hold since the move (#1218), on this one line, which the scan below leaves out.
const movedTo = 'growthmora';
const THIS = 'tests/repository.test.mjs';

test('the owner is the organization the repository moved to, written in lib/repository.json and nowhere else in code or tests', () => {
 assert.deepEqual(readNamed(), { owner: movedTo }, 'the one place names the owner and no owner to move to');
 assert.equal(owner, movedTo);
 assert.equal(repository, `${owner}/gtmworks`);
 const word = new RegExp(`\\b${owner}\\b`, 'i');
 // get.sh runs alone from a pipe: it holds the one copy scripts/repository.mjs writes, on its own line.
 const text = path => path === GET ? read(path).replace(/^repository_owner=.*$/gm, '') : path === THIS ? read(path).replace(/^const movedTo = .*$/m, '') : read(path);
 const found = code.filter(path => word.test(text(path)));
 assert.deepEqual(found, [], `${owner} is written out in ${found.join(', ')}: take it from lib/repository.mjs`);
 assert.deepEqual(JSON.parse(read(PLUGIN)), { owner }, `run node scripts/plugin-settings.mjs write`);
 const template = read(TEMPLATE);
 for (const path of ['/discussions', '/security/advisories/new']) {
  assert.ok(template.includes(`url: ${repositoryUrl}${path}`), `${TEMPLATE} links ${repositoryUrl}${path}`);
 }
});

test('get.sh names the owner lib/repository.json names, as scripts/repository.mjs writes it', () => {
 assert.equal(readFileSync(GET, 'utf8'), stampGet(readFileSync(GET, 'utf8'), readNamed()), 'run: node scripts/repository.mjs write');
 // Pointed at another owner, the copy names it, with no move or with one.
 const text = readFileSync(GET, 'utf8');
 assert.match(stampGet(text, { owner: 'another-owner' }), /^repository_owner=another-owner$/m);
 for (const named of [{ owner: '' }, { owner: 'a b' }, { owner: 'x;rm' }]) assert.throws(() => stampGet(text, named));
 assert.throws(() => stampGet('#!/bin/sh\n', { owner: 'x' }), /exactly one repository_owner=/);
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
 writeFileSync(join(other, NAMED), JSON.stringify({ owner: 'another-owner' }, null, 2));
 assert.equal(reading(other), 'another-owner/gtmworks');
});
