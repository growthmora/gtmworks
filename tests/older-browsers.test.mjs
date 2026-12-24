import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// gtmworks runs from Safari 17.5 (package.json, browserslist), which knows anchor() only from 26. A declaration holding a
// function the browser does not know is dropped whole, its fallback with it: the Kanban Task's window lost its place and
// lay over the board's start, beside an empty gap. So one is written inside `@supports`, over a place that always holds.
const root = fileURLToPath(new URL('..', import.meta.url));
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app/**.css', 'components/**.css', 'addons/**.css'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
/** The declarations that use anchor() outside every `@supports`. */
function bare(css) {
  const open = [], found = [];
  let from = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let at = 0; at < text.length; at++) {
    if (!'{};'.includes(text[at])) continue;
    const said = text.slice(from, at).trim();
    if (text[at] === '{') open.push(said);
    else if (/\banchor(?:-size)?\(/.test(said) && !open.some(rule => rule.startsWith('@supports'))) found.push(said);
    if (text[at] === '}') open.pop();
    from = at + 1;
  }
  return found;
}

test('a place given by anchor() is written over one every supported browser knows', () => {
  assert.deepEqual(bare('.a { top: anchor(--x top, 0px); }'), ['top: anchor(--x top, 0px)']);
  assert.deepEqual(bare('.a { top: 0; } @supports (top: anchor(--x top)) { .a { top: anchor(--x top) } }'), []);
  assert.ok(files.some(file => readFileSync(`${root}${file}`, 'utf8').includes('anchor(')), 'the stylesheets are read');
  assert.deepEqual(files.flatMap(file => bare(readFileSync(`${root}${file}`, 'utf8')).map(said => `${file}: ${said}`)), []);
});
