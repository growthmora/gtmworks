import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import nextConfig from '../next.config.mjs';

// #2751: the React Compiler memoises the whole app, in Next's build and in the component tests' build alike, so a callback
// or a value keeps its identity between renders with no hand-written useCallback and a store fed from an effect cannot
// loop on a new one each render (#2225). It rewrites code a person wrote for plain React, and two forms it rewrites wrongly
// (babel-plugin-react-compiler 1.0) are barred here, each with the line that does the same safely:
//  - a read whose value nothing uses is dropped as dead code, so `void el.offsetWidth` no longer forces the layout an
//    animation restart needs: call `reflow(el)` (lib/motion.ts);
//  - a postfix update of a member used as a value (`next(ref.current++)`) is made a prefix one, so the value is one
//    too many: take the value in its own statement first.
const roots = ['app', 'components', 'lib'];
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = `${dir}/${entry.name}`;
 return entry.isDirectory() ? files(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
}).sort();
const sources = roots.flatMap(files);

/** Every line the compiler would rewrite wrongly, as `file:line: what`. */
const rewrittenWrongly = (read, list = sources) => {
 const found = [];
 for (const file of list) for (const [index, line] of read(file).split('\n').entries()) {
  const at = `${file}:${index + 1}`;
  if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
  if (/\bvoid\s+[\w$.?!]+\.(?:offset|client|scroll)(?:Width|Height|Top|Left)\b/.test(line)) found.push(`${at}: a layout read the compiler drops (call reflow)`);
  // A member updated as a statement of its own follows the start of a line, a `;`, a `{`, a `}`, an `)` of an `if` or an `else`; any
  // other place it stands (after `return`, `=`, `(`, `,`, an operator) uses the value the update gives.
  for (const update of line.matchAll(/[\w$\]\[?!]*\.\w+(?:\+\+|--)(?![\w-])/g)) {
   if (!/(?:^|[;{}]|\)|\belse)\s*$/.test(line.slice(0, update.index))) { found.push(`${at}: a postfix update of a member used as a value`); break; }
  }
 }
 return found;
};

test('a dropped layout read and a postfix update used as a value are named, and the safe forms pass', () => {
 const sample = {
  'app/a.tsx': [
   'region.classList.remove(\'on\'); void region.offsetWidth; region.classList.add(\'on\');',
   'const added=freshRow(nextRow.current++);',
   'retry=setTimeout(go,5000*2**failures.current++);',
   'return ref.current++;',
   'const id=count.current--;',
  ].join('\n'),
  'app/b.tsx': [
   'reflow(region);',
   'const id=nextRow.current; nextRow.current=id+1;',
   'count.current++;',
   'if(go) tries.current--; else rest();',
   'if(a) { b.current++; } else b.current--;',
   'const turn=++latest.current;',
  ].join('\n'),
 };
 assert.deepEqual(rewrittenWrongly(file => sample[file], Object.keys(sample)), [
  'app/a.tsx:1: a layout read the compiler drops (call reflow)',
  'app/a.tsx:2: a postfix update of a member used as a value',
  'app/a.tsx:3: a postfix update of a member used as a value',
  'app/a.tsx:4: a postfix update of a member used as a value',
  'app/a.tsx:5: a postfix update of a member used as a value',
 ]);
});

test('no file of the app holds a form the compiler rewrites wrongly', () => {
 assert.deepEqual(rewrittenWrongly(file => readFileSync(file, 'utf8')), []);
});

test('the compiler is on in the Next.js config and in the component tests\' build', () => {
 assert.equal(nextConfig.experimental.reactCompiler, true);
 const vitest = readFileSync('vitest.config.mts', 'utf8');
 assert.match(vitest, /reactCompilerPreset\(\)/);
 assert.match(vitest, /plugins:\s*\[react\(\),\s*babel\(/);
});
