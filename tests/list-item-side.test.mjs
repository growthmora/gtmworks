import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Safari's own stylesheet gives a list item the side of its page (`text-align: -webkit-match-parent`), and every Arabic
// text inside took it: a reply, a message or a point of a list stood at the left on every iPhone. No browser this suite
// runs does that, so the rule that undoes it is held here, in each of the two looks a page can load.
for (const [look, file] of [['the app', 'app/globals.css'], ['the Plan board', 'addons/plan-board/public/styles/base.css']]) {
  test(`a list item in ${look} hands its texts the side it was given, so each starts on its own words' side in Safari too`, () => {
    const css = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(css, /(?:^|\})\s*:where\(li\)\s*\{\s*text-align:\s*inherit;?\s*\}/);
  });
}
