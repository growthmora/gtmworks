import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { movedScreens } from '../lib/device-screens.mjs';
import * as screens from '../lib/device-screens/areas.mjs';
import * as specs from './fixtures/doors/areas.mjs';

// What a ticket writes to open a screen in the Device app is in its area's own files (#5865): the screen's address
// (lib/device-screens/), what draws it (device/screens/) and its specs (tests/fixtures/doors/), each joined where it is read.
const camel = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
const twice = list => list.filter((one, at) => list.indexOf(one) !== at);

test('every area\'s file has its line in its folder\'s list, under its name, and exports its area alone', () => {
  for (const folder of ['lib/device-screens', 'device/screens', 'tests/fixtures/doors']) {
    const [list] = globSync(`${folder}/areas.*`), files = globSync(`${folder}/*`).filter(path => path !== list);
    const under = Object.fromEntries(readFileSync(list, 'utf8').split('\n\n').slice(1).map(part => part.trim().split('\n')).map(([name, ...lines]) => [name.slice('// '.length), lines]));
    assert.deepEqual(Object.keys(under), Object.keys(under).sort(), `${list} is in the order of the names`);
    const lines = Object.fromEntries(files.map(path => { const name = basename(path, extname(path)); return [name, [`export { ${camel(name)} } from './${name}${extname(path) === '.mjs' ? '.mjs' : ''}';`]]; }));
    assert.deepEqual(Object.fromEntries(Object.entries(under).filter(([, own]) => own.length)), lines, list);
    for (const path of files) assert.deepEqual(readFileSync(path, 'utf8').match(/^export \S+ \w+/gm), [`export const ${camel(basename(path, extname(path)))}`], path);
  }
});

test('a screen, its address and a spec are each named in one area alone, and a spec named is there', () => {
  assert.deepEqual(twice(Object.values(screens).flatMap(Object.keys)), []);
  assert.deepEqual(twice(Object.values(movedScreens).map(({ path }) => path)), []);
  const named = Object.values(specs).flat();
  assert.deepEqual(twice(named), []);
  assert.deepEqual(named.filter(name => !existsSync(`tests/${name}`)), []);
});
