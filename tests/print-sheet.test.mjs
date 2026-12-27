import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// #5419: app/print.css says how a page looks on paper. The app loads it, and nothing of it reaches the screen.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the app loads the sheet for paper, and every rule of it is inside @media print', () => {
  assert.match(read('app/layout.tsx'), /^import '\.\/print\.css';$/m);
  const css = read('app/print.css').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.ok(css.startsWith('@media print {'), 'the sheet opens with @media print');
  let depth = 0;
  for (const [at, mark] of [...css].entries()) {
    if (mark === '{') depth += 1;
    if (mark === '}' && --depth === 0) assert.equal(at, css.length - 1, `the @media print block closes early, before: ${css.slice(at + 1, at + 80).trim()}`);
  }
  assert.equal(depth, 0);
});
