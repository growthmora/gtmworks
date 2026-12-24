import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// A name cut short with "…" was hidden from top to bottom as well as at its side, in a line only as tall as Latin letters
// need: the dots under ي and ب were cut off, so علي read على ("on"), and the feet of ج and م with them. A name in one line
// is cut at its side alone. A name in two or three lines must hide the lines after its last, so its line holds the letters.
const root = fileURLToPath(new URL('..', import.meta.url));
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app/**.css', 'components/**.css', 'addons/**.css'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
const rules = files.flatMap(file => {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    name: `${file}: ${selector.trim().replace(/\s+/g, ' ')}`,
    says: Object.fromEntries(body.split(';').map(line => line.split(/:(.*)/s).slice(0, 2).map(part => part?.trim())).filter(([prop, value]) => prop && value)),
  }));
});

test('a name cut short in one line keeps the letters\' feet: it is cut at its side alone', () => {
  const cut = rules.filter(({ says }) => says['text-overflow'] === 'ellipsis' && !says['-webkit-line-clamp']);
  assert.ok(cut.length > 50, 'the stylesheets are read');
  assert.deepEqual(cut.filter(({ says }) => /hidden/.test(says.overflow ?? '')).map(({ name }) => name), [], 'write `overflow: clip visible; min-width: 0` beside `text-overflow: ellipsis`');
});

test('a name cut after two or three lines hides the rest itself, in lines that hold Arabic letters whole', () => {
  const cut = rules.filter(({ says }) => says['-webkit-line-clamp'] && says.display === '-webkit-box');
  assert.ok(cut.length > 5, 'the stylesheets are read');
  assert.deepEqual(cut.filter(({ says }) => says.overflow !== 'hidden').map(({ name }) => name), [], 'write `overflow: hidden` in the rule that sets the lines');
  // Room of its own under the last line (a padding) does as well as a taller line.
  assert.deepEqual(cut.filter(({ says }) => !says.padding && /^[\d.]+$/.test(says['line-height'] ?? '') && Number(says['line-height']) < 1.5).map(({ name }) => name), [], 'a line of at least 1.5');
});
