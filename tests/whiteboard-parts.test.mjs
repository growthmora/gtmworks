import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { colors } from '../lib/whiteboards/colors.mjs';
import { kinds } from '../lib/whiteboards/kinds.mjs';
import { gaps } from '../lib/whiteboards/layout.mjs';
import { readPart } from '../lib/design-parts.mjs';
import { tokensFile, whiteboardTokens } from '../scripts/whiteboard-tokens.mjs';

// The parts a whiteboard is put together from (#5050, ADR 0091): each kind and each button a file of its own on one list, and
// the map's colours and sizes in one place.
const root = new URL('..', import.meta.url).pathname; const read = (/** @type {string} */ file) => readFileSync(`${root}/${file}`, 'utf8');
const page = 'app/c/[slug]/work/whiteboards/canvas';
const names = (/** @type {string} */ folder) => readdirSync(`${root}/${folder}`).map(file => file.replace(/\.\w+$/, '')).sort();

test('every kind is a file that is on the list, says what it holds, and has its drawing', () => {
  assert.deepEqual(kinds.map(one => one.kind).sort(), names('lib/whiteboards/kinds'));
  const drawn = read(`${page}/kinds.ts`);
  for (const { kind } of kinds) assert.match(drawn, new RegExp(`from './kinds/${kind}'[\\s\\S]*\\n ${kind}: `), `${kind} is drawn`);
  assert.deepEqual(names(`${page}/kinds`), kinds.map(one => one.kind).sort());
});

test('every button of a whiteboard is a file that is on the list', () => {
  const list = read(`${page}/actions.ts`); const files = names(`${page}/actions`);
  const taken = [...list.matchAll(/^import \{ (\w+) \} from '\.\/actions\/([\w-]+)';$/gm)].map(([, name, file]) => ({ name, file }));
  assert.deepEqual(taken.map(one => one.file).sort(), files);
  for (const { name } of taken) assert.match(list, new RegExp(`^ ${name},$`, 'm'), `${name} is shown`);
});

test('the map\'s colours, sizes and room are the design part\'s, and its stylesheet is written from it', () => {
  const { colors: values, spacing } = readPart(root, 'whiteboard');
  assert.equal(read(tokensFile), whiteboardTokens());
  assert.deepEqual(colors.filter(name => !(`wb-${name}` in values)), []);
  assert.deepEqual([spacing['wb-gap-root-across'], spacing['wb-gap-across'], spacing['wb-gap-root-down'], spacing['wb-gap-down']], [gaps.rootAcross, gaps.across, gaps.rootDown, gaps.down].map(gap => `${gap}px`));
  // The canvas names each colour a branch can have, and every token it reads is one of these.
  const css = read(`${page}/canvas.css`); for (const name of colors) assert.ok(css.includes(`[data-color="${name}"] { --wb-c: var(--wb-${name}); }`), name);
  const known = new Set(Object.keys({ ...values, ...spacing })); assert.deepEqual([...css.matchAll(/var\(--(wb-[\w-]+)/g)].map(([, name]) => name).filter(name => name !== 'wb-c' && !known.has(name)), []);
});

test('the canvas library is asked for by an open whiteboard\'s own files alone', () => {
  const folders = ['app', 'components', 'lib']; /** @type {string[]} */ const found = [];
  const walk = (/** @type {string} */ folder) => { for (const entry of readdirSync(`${root}/${folder}`, { withFileTypes: true })) { const path = `${folder}/${entry.name}`; if (entry.isDirectory()) walk(path); else if (/\.(tsx?|mjs|css)$/.test(entry.name) && /['"]@xyflow\/|\/canvas\/canvas'/.test(read(path))) found.push(path); } };
  folders.forEach(walk);
  assert.deepEqual(found.filter(path => !path.startsWith(`${page}/`)), ['app/c/[slug]/work/whiteboards/open-board.tsx']);
  assert.match(read('app/c/[slug]/work/whiteboards/open-board.tsx'), /later\(\(\) => import\('\.\/canvas\/canvas'\), file => file\.default\)/);
});
