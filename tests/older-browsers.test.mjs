import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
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

// `AbortSignal.any` came in these versions, so Firefox 120 to 123, which the app is built for, throws on it: a part of
// Settings never showed there what was last read of it (#5022). Two ends are joined by one controller instead (lib/within-limit.ts).
const anySince = { chrome: 116, edge: 116, firefox: 124, safari: 17.4 };
const lacking = built => built.filter(browser => { const [name, version] = browser.split(' '); return !(Number(version) >= anySince[name]); });
/** A file's code without its comments, a string's own `/*` left as it is (`accept="image/*"`): a comment may name the call, or import a type from the server (JSDoc). */
const uncommented = source => source.replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1|\/\*[\s\S]*?\*\/|(?<!:)\/\/.*/g, found => found.startsWith('/') ? '' : found);
const calls = code => /\bAbortSignal\s*(?:\?\.|\.)\s*any\b/.test(code);
/** What a file loads, at once or later (`import('…')`), and none of the types it takes (`import type`, `import('…').Type`). */
const imports = code => [...code.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|(?<!typeof )\bimport\(\s*['"]([^'"]+)['"]\s*\)(?!\.[A-Z])/gm)].map(match => match[1] ?? match[2]);
const codeOf = file => uncommented(readFileSync(join(root, file), 'utf8'));
const isFile = path => existsSync(path) && statSync(path).isFile();
/** Every file the browser is given: each one that says 'use client', and what it imports. A 'use server' file stays on the server. */
function browserCode(tracked) {
  const seen = new Set(), next = tracked.filter(file => file.startsWith('addons/') || /^\s*['"]use client['"]/.test(codeOf(file)));
  while (next.length) {
    const file = next.pop();
    if (seen.has(file)) continue;
    const source = codeOf(file);
    if (/^\s*['"]use server['"]/.test(source)) continue;
    seen.add(file);
    for (const asked of imports(source)) {
      const base = asked.startsWith('@/') ? asked.slice(2) : asked.startsWith('.') ? join(dirname(file), asked) : null;
      const found = base && ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map(end => base + end).find(path => isFile(join(root, path)));
      if (found && /\.(?:tsx?|mjs|js)$/.test(found)) next.push(found);
    }
  }
  return [...seen].sort();
}

test('the browser is given no `AbortSignal.any` while the app is built for a browser without it', () => {
  assert.deepEqual(lacking(['chrome 123', 'firefox 123', 'firefox 124', 'safari 17.5']), ['firefox 123']);
  assert.ok(calls('fetch(url,{signal:AbortSignal.any([a,b])})'));
  assert.ok(!calls(uncommented('// AbortSignal.any came later\n/* AbortSignal.any */AbortSignal.timeout(5)')));
  assert.ok(calls(uncommented('<input accept="image/*"/>; AbortSignal.any([a,b]) /* joined */')));
  const built = lacking(JSON.parse(readFileSync(`${root}package.json`, 'utf8')).browserslist);
  if (!built.length) return;
  const code = browserCode(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app/**.ts', 'app/**.tsx', 'components/**.ts', 'components/**.tsx', 'device/**.ts', 'device/**.tsx', 'lib/**.ts', 'lib/**.tsx', 'lib/**.mjs', 'addons/*/public/**.js', 'addons/*/public/**.mjs'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(file => isFile(join(root, file))));
  for (const file of ['app/settings-part-read.tsx', 'app/screen-notes-layer.ts', 'lib/within-limit.ts', 'lib/together.mjs', 'addons/plan-board/public/sw.js']) assert.ok(code.includes(file), `${file} is read`);
  assert.deepEqual(code.filter(file => calls(codeOf(file))), [], `${built.join(', ')} has no AbortSignal.any: join the two ends with one AbortController, as lib/within-limit.ts does`);
});
