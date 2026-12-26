import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// The product's own motion, read from its stylesheets (#127, kept by #271 when the comparison with the frozen design
// reference retired): each keyframe is written once under app/. The six motion tokens on `.gw` are held to DESIGN.md's
// front matter by tests/design-values.test.mjs (#1293).
/** @param {string} dir @returns {string[]} every stylesheet under dir, its folders included */
const cssUnder = dir => readdirSync(dir, { withFileTypes: true })
  .flatMap(entry => (entry.isDirectory() ? cssUnder(join(dir, entry.name)) : entry.name.endsWith('.css') ? [join(dir, entry.name)] : []));
const stylesheets = cssUnder('app').sort();
// The Plan board draws in a page of its own (its frame), with a list of its own of what to style again.
const boardStylesheets = cssUnder(join('addons', 'plan-board', 'public')).sort();
/** @param {string} file */
const css = file => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('every keyframe under app/ is written once, under one name, and no two names hold the same frames', () => {
  /** @type {{ file: string, name: string, frames: string }[]} */
  const all = [];
  for (const file of stylesheets) {
    const text = css(file);
    for (const match of text.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
      let depth = 0, end = match.index + match[0].length - 1;
      for (; end < text.length; end++) {
        if (text[end] === '{') depth++;
        if (text[end] === '}' && --depth === 0) break;
      }
      all.push({ file, name: match[1], frames: text.slice(match.index + match[0].length, end).replace(/\s+/g, '') });
    }
  }
  assert.ok(all.some(keyframe => keyframe.name === 'gw-fade-in'), 'app/shell.css writes gw-fade-in');
  for (const [index, keyframe] of all.entries()) for (const other of all.slice(index + 1)) {
    assert.notEqual(other.name, keyframe.name, `@keyframes ${keyframe.name} is written in ${keyframe.file} and ${other.file}`);
    assert.notEqual(other.frames, keyframe.frames, `${other.file} @keyframes ${other.name} repeats ${keyframe.file} @keyframes ${keyframe.name}`);
  }
});

// No part names `transition: all` (#566). A stylesheet under app/ lists the properties each transition moves: a
// `transition` shorthand whose item names no property, or names `all`, would fade whatever a later rule changes (size,
// place, colour) on every part it reaches under `.gw`. `none` is allowed. The same holds for Tailwind's `transition-all`
// in our own components; the scoped Paperclip copies in components/paperclip/ keep their upstream classes.
// A property name is never a function, so every function (var(), calc(), min(), clamp(), cubic-bezier(), steps()) is a
// time, a curve or a value, never the property.
const timing = /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|normal|allow-discrete|[+-]?[\d.]+m?s|[\w-]+\(.*)$/;
/** @param {string} value @param {RegExp} separator */
const topLevel = (value, separator) => {
  /** @type {string[]} */
  const parts = [];
  let depth = 0, start = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (depth === 0 && separator.test(char)) { parts.push(value.slice(start, index)); start = index + 1; }
  }
  parts.push(value.slice(start));
  return parts.map(part => part.trim()).filter(Boolean);
};
/**
 * The problems in one stylesheet's transitions, each as `line <n>: reason`.
 * @param {string} text the stylesheet, comments removed and lower-cased
 */
const unlistedTransitions = text => {
  /** @type {string[]} */
  const problems = [];
  for (const match of text.matchAll(/(?<![\w-])(?:-webkit-)?transition(-property)?\s*:\s*([^;}]+)/g)) {
    const line = text.slice(0, match.index).split('\n').length;
    const value = match[2].replace(/!\s*important\s*$/, '').trim();
    if (match[1]) {
      if (topLevel(value, /,/).some(name => name === 'all')) problems.push(`line ${line}: transition-property: ${value} names all`);
      continue;
    }
    if (value === 'none') continue;
    for (const item of topLevel(value, /,/)) {
      // The property may stand anywhere in the item (`200ms ease opacity` is valid CSS): every token that is not a time,
      // a curve, a keyword or a var() names it.
      const properties = topLevel(item, /\s/).filter(token => !timing.test(token));
      if (properties.includes('all')) problems.push(`line ${line}: transition: ${item} moves all`);
      else if (properties.length === 0) problems.push(`line ${line}: transition: ${item} names no property`);
    }
  }
  return problems;
};

test('the guard catches transition: all, a shorthand with no property and transition-property: all', () => {
  assert.deepEqual(unlistedTransitions('.gw .a { transition: background-color 150ms ease-out, transform 200ms; }'), []);
  assert.deepEqual(unlistedTransitions('.gw .a { transition: none; }'), []);
  assert.deepEqual(unlistedTransitions('.gw .a { transition: 200ms ease opacity; }'), []);
  assert.equal(unlistedTransitions('.gw .a { transition: 200ms ease all; }').length, 1);
  assert.deepEqual(unlistedTransitions('.gw .a { transition: color var(--d, 160ms) var(--e); }'), []);
  assert.equal(unlistedTransitions('.gw .a { transition: all 150ms; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition: 150ms ease-out; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition: var(--gw-dur) var(--gw-ease-out); }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition: color 1s, all 1s; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a {\n  -webkit-transition: all 1s; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition-property: opacity, all; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition-property: all ! important; }').length, 1);
  assert.equal(unlistedTransitions('.gw .a { transition: 200ms ease ! important; }').length, 1);
  assert.deepEqual(unlistedTransitions('.gw .a { transition: opacity 200ms ! important; }'), []);
  assert.equal(unlistedTransitions('.gw .a { transition: min(150ms, 200ms) ease; }').length, 1);
  assert.deepEqual(unlistedTransitions('.gw .a { transition: min(150ms, 200ms) ease opacity; }'), []);
});

test('no stylesheet under app/ gives a part transition: all or a transition with no property', () => {
  for (const file of stylesheets) assert.deepEqual(unlistedTransitions(css(file).toLowerCase()), [], file);
});

/**
 * A selector list as the plain selectors it stands for, with no functional pseudo-class left: one for each alternative of
 * an `:is()` or `:where()`. A `:not()` that holds `aria-busy` reads as `[aria-busy]`, unless it stands in the part styled;
 * any other, and what stands in `:has()`, does not say what the part is and reads as `:x`.
 * @param {string} list
 * @param {boolean} [ends] whether the list's last part is the part styled
 * @returns {string[]}
 */
const plainSelectors = (list, ends = true) => topLevel(list, /,/).flatMap(one => {
  const call = /:([\w-]+)\(/.exec(one);
  if (!call) return [one];
  const open = call.index + call[0].length;
  let end = open;
  for (let depth = 1; depth && end < one.length; end++) depth += one[end] === '(' ? 1 : one[end] === ')' ? -1 : 0;
  const before = one.slice(0, call.index), inside = one.slice(open, end - 1), after = one.slice(end);
  const styled = ends && topLevel(`x${after}`, /[\s>+~]/).length === 1;
  if (call[1] !== 'is' && call[1] !== 'where') {
    const busy = call[1] === 'not' && !styled && plainSelectors(inside, false).some(inner => inner.includes('[aria-busy'));
    return plainSelectors(`${before}${busy ? '[aria-busy]' : ':x'}${after}`, ends);
  }
  // `.a:is(.b *)` is an `.a` inside a `.b`: only an alternative's last part is the part the `:is()` stands on.
  const lastPartAt = /** @param {string} selector */ selector => selector.search(/[^\s>+~]*$/);
  const own = before.slice(lastPartAt(before));
  return plainSelectors(inside, styled).flatMap(inner => {
    const part = inner.slice(lastPartAt(inner));
    const whole = /^\w/.test(part) ? part + own : own + part;
    return plainSelectors(before.slice(0, lastPartAt(before)) + inner.slice(0, lastPartAt(inner)) + whole + after, ends);
  });
});

/**
 * Rules that go from `aria-busy` to a part they do not name (`[aria-busy="true"] > :not(.x)`, `[aria-busy] *`). Chromium
 * then styles again all that is inside every element whose `aria-busy` changes, wherever it is: the sidebar's chats
 * change theirs twice at each poll (#4247). A part named by a class, an id, an attribute or a tag is found directly, and
 * what stands in `:has()` is not the part styled.
 * @param {string} text the stylesheet, comments removed
 */
const busyToAnyPart = text => [...text.matchAll(/(?<=^|[{};])([^{};]*\[aria-busy[^{};]*)\{/g)]
  // An attribute's value says nothing here, and may hold a comma, a bracket or a space.
  .flatMap(match => plainSelectors(match[1].replace(/\[\s*([\w-]+)[^\]]*\]/g, '[$1]')))
  .filter(one => /\[aria-busy\][^\s>+~]*[\s>+~]+(?:.*[\s>+~])?(?:\*|:)[^\s>+~.#[]*$/.test(one));

test('the guard catches a rule from aria-busy to a part it does not name', () => {
  assert.equal(busyToAnyPart('.gw .app-content[aria-busy="true"] > :not(.page-loading) { display: none; }').length, 1);
  assert.equal(busyToAnyPart('.gw .a { color: red; } .gw .b, .gw [aria-busy] * { opacity: 0; }').length, 1);
  assert.equal(busyToAnyPart('.gw [aria-busy] > :is(.part, *) { opacity: 0; }').length, 1);
  assert.equal(busyToAnyPart('.gw :not([aria-busy]) > * { opacity: 0; }').length, 1);
  assert.deepEqual(busyToAnyPart('.gw .switch[role="switch"][aria-busy="true"] { opacity: .6; }'), []);
  assert.deepEqual(busyToAnyPart('.gw .a[aria-busy="true"] > .part { opacity: .6; }'), []);
  assert.deepEqual(busyToAnyPart('.gw [aria-busy] > :is(.part, div:hover) { opacity: 0; }'), []);
  assert.deepEqual(busyToAnyPart('.gw .part:is([aria-busy] *) { opacity: 0; }'), []);
  assert.deepEqual(busyToAnyPart('.gw .list > :not([aria-busy]) { opacity: 0; }'), []);
  assert.deepEqual(busyToAnyPart('.gw .head:has(+ .a:not([aria-busy="true"]) .chat) { display: none; }'), []);
});

test('no stylesheet under app/ styles unnamed parts from aria-busy, so a poll does not style the sidebar again', () => {
  for (const file of stylesheets) assert.deepEqual(busyToAnyPart(css(file)), [], file);
});

/**
 * Rules that go from `:has()`, or from the document's `data-opening` (components/face-life), to a part they do not name.
 * Chromium keeps one list of what to style again for every `:has()` rule, and one for an attribute: a single rule that
 * ends in "any child" makes each change that any of them looks at style the whole page again (#4510). So does one that ends
 * in a bare tag or attribute, or in the icon every button has: each `span`, each `[type]` or each icon of a full board is
 * styled again at every step of a carried card (#5319). A class or an id names a part; a page has a frame or two.
 * @param {string} text the stylesheet, comments removed
 */
const wholePage = text => [...text.matchAll(/(?<=^|[{};])([^{};]*(?::has\(|\[data-opening)[^{};]*)\{/g)]
  .flatMap(match => topLevel(match[1], /,/))
  .filter(one => {
    const parts = topLevel(one, /[\s>+~]/), last = parts.at(-1) ?? '';
    /** @param {string} part @returns {boolean} */
    const named = part => {
      const list = part.match(/^:(?:is|where)\((.*)\)/);
      return list ? topLevel(list[1], /,/).every(inner => named(topLevel(inner, /[\s>+~]/).at(-1) ?? ''))
        : !part.startsWith('.gw-icon') && (/^(?:[\w-]+)?[.#]/.test(part) || /^iframe\b/.test(part));
    };
    return parts.slice(0, -1).some(part => /:has\(|\[data-opening/.test(part)) && !named(last);
  });

test('the guard catches a rule from :has() or data-opening to a part it does not name', () => {
  assert.equal(wholePage('.gw .card:has(.pick) > :nth-last-child(2) { padding: 0; }').length, 1);
  assert.equal(wholePage('.gw .a { color: red; } .gw .b, .gw .c:has(> .d) * { opacity: 0; }').length, 1);
  assert.equal(wholePage('.gw .card:has(.pick) > :is(.foot, :last-child) { padding: 0; }').length, 1);
  assert.equal(wholePage('.gw .app-content[data-opening] > :not(.page-loading) { display: none; }').length, 1);
  assert.deepEqual(wholePage('.gw .card > :is(.foot, .bar):has(+ .pick) { padding: 0; }'), []);
  assert.deepEqual(wholePage('.gw:has(.view > .window[open]) :is(.top, .head) { display: none; }'), []);
  assert.deepEqual(wholePage('html[data-opening] .gw .face .breath { animation-play-state: paused; }'), []);
  assert.equal(wholePage('.option:has(.chip) input[type="checkbox"] { order: 1; }').length, 1);
  assert.equal(wholePage('.gw .head:not(:has(.count)) .button > span { position: absolute; }').length, 1);
  assert.equal(wholePage('.gw .name:has(+ :popover-open) .gw-icon { opacity: 1; }').length, 1);
  assert.deepEqual(wholePage('body:has(#board) > main#board { max-width: none; }'), []);
});

test('no stylesheet of the app or of the Plan board styles unnamed parts from :has() or data-opening, so a press does not style the whole page', () => {
  for (const file of [...stylesheets, ...boardStylesheets]) assert.deepEqual(wholePage(css(file)), [], file);
});

test('no component of ours outside the Paperclip copies uses Tailwind transition-all', () => {
  /** @param {string} dir @returns {string[]} */
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === join('components', 'paperclip') || entry.name === 'node_modules' ? [] : walk(path);
    return /\.(?:tsx|ts|jsx|js)$/.test(entry.name) ? [path] : [];
  });
  for (const file of [...walk('app'), ...walk('components'), ...walk('lib')]) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /(?<![\w-])transition-(?:all|\[all)(?![\w-])/, file);
  }
});
