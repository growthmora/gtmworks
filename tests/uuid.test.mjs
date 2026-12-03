import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isUuid } from '../lib/uuid.mjs';

// #1297: the uuid rule lives once, in lib/uuid.mjs, which imports nothing so the browser may load it too; every
// library, route and action that checks an id imports isUuid instead of writing the regular expression again.
test('isUuid takes a uuid in either case and nothing else', () => {
 assert.equal(isUuid('10000000-0000-0000-0000-000000000001'), true);
 assert.equal(isUuid('3B000000-ABCD-0000-0000-0000000000EF'), true);
 for (const value of ['', 'not-a-uuid', '10000000-0000-0000-0000-00000000000', '10000000-0000-0000-0000-0000000000011', ' 10000000-0000-0000-0000-000000000001', '10000000000000000000000000000001', 'g0000000-0000-0000-0000-000000000001'])
  assert.equal(isUuid(value), false, value);
});

test('isUuid refuses a value that is not a string, even one that reads as a uuid', () => {
 for (const value of [undefined, null, 1, true, {}, ['10000000-0000-0000-0000-000000000001'], { toString: () => '10000000-0000-0000-0000-000000000001' }])
  assert.equal(isUuid(value), false);
});

test('lib/uuid.mjs imports nothing', () => {
 assert.doesNotMatch(readFileSync(new URL('../lib/uuid.mjs', import.meta.url), 'utf8'), /\bimport\b/);
});

test('no file under lib/, app/ or components/ writes the uuid rule again', () => {
 const root = new URL('..', import.meta.url).pathname;
 const copies = [];
 const walk = dir => {
  for (const name of readdirSync(dir)) {
   const path = join(dir, name);
   if (statSync(path).isDirectory()) { if (name !== 'node_modules') walk(path); continue; }
   if (!/\.(m?js|tsx?)$/.test(name)) continue;
   const file = relative(root, path);
   if (file === join('lib', 'uuid.mjs')) continue;
   if (readFileSync(path, 'utf8').includes('[0-9a-f]{8}-[0-9a-f]{4}-')) copies.push(file);
  }
 };
 for (const dir of ['lib', 'app', 'components']) walk(join(root, dir));
 assert.deepEqual(copies, [], 'import isUuid from lib/uuid.mjs instead');
});
