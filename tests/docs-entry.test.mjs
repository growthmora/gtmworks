import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repositoryUrl } from '../lib/repository.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const links = (text) => [...text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)].map(match => ({
  text: match[1],
  target: match[2].replace(/^\.\//, ''),
  start: match.index,
  end: match.index + match[0].length,
}));

test('README opens with an outsider description linking GLOSSARY.md and PRODUCT.md, and every ADR mention links its file', () => {
  const readme = read('README.md');
  const beforeInstall = readme.split(/^## Install$/m)[0];
  assert.ok(beforeInstall.length < readme.length, 'README has an Install section');
  const opening = links(beforeInstall);
  assert.ok(opening.some(link => link.target === 'GLOSSARY.md'), 'the part before Install links GLOSSARY.md');
  assert.ok(opening.some(link => link.target === 'PRODUCT.md'), 'the part before Install links PRODUCT.md');

  const allLinks = links(readme);
  for (const match of readme.matchAll(/\bADR (\d{4})\b/g)) {
    const number = match[1];
    const inside = allLinks.some(link => link.start <= match.index && match.index < link.end
      && new RegExp(`^docs/adr/${number}-[^)]+\\.md$`).test(link.target)
      && existsSync(resolve(root, link.target)));
    assert.ok(inside, `README ADR ${number} is linked to its docs/adr file`);
  }
});

test('ROADMAP and README do not say "no release since" or wait for #572', () => {
  for (const file of ['ROADMAP.md', 'README.md']) {
    const text = read(file);
    assert.doesNotMatch(text, /no release since/i, `${file} says no release since`);
    for (const [index, line] of text.split('\n').entries()) {
      assert.doesNotMatch(line, /wait(?:ing|s)? for the release[^.\n]*#572|#572[^.\n]*wait(?:ing|s)? for the release/i,
        `${file}:${index + 1} names #572 as the release it waits for`);
    }
  }
});

test('the install guide\'s install and update examples use vX.Y.Z and link the Releases page', () => {
  const guide = read('docs/install.md');
  const concrete = guide.split('\n').map((line, index) => [index + 1, line]).filter(([, line]) => /--version v\d/.test(line));
  assert.deepEqual(concrete, [], 'docs/install.md holds a concrete version after --version v');
  assert.match(guide, /--version vX\.Y\.Z/);
  assert.ok(guide.includes(`${repositoryUrl}/releases`));
  assert.ok(links(read('README.md')).some(link => link.target === 'docs/install.md'), 'README links the install guide');
});

test('README stays under 120 lines, and every relative link and image in it opens', () => {
  const readme = read('README.md');
  const lines = readme.split('\n').length;
  assert.ok(lines < 120, `README is ${lines} lines`);
  const targets = [
    ...[...readme.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(match => match[1]),
    ...[...readme.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]),
  ];
  for (const target of targets) {
    if (/^[a-z]+:/i.test(target)) continue;
    const [path, anchor] = target.split('#');
    assert.ok(existsSync(resolve(root, path)), `README link ${target} opens`);
    if (!anchor) continue;
    const headings = read(path).split('\n')
      .map(line => line.match(/^#{1,6}\s+(.*)$/)?.[1])
      .filter(Boolean)
      .map(text => text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-'));
    assert.ok(headings.includes(anchor), `README anchor ${target} opens`);
  }
});

test('ROADMAP has no self-referential "Replaced with the Handover" line', () => {
  assert.doesNotMatch(read('ROADMAP.md'), /Replaced with the Handover/);
});

test('docs/README.md indexes every top-level file and folder of docs/, and README links it with GLOSSARY.md and PRODUCT.md', () => {
  assert.ok(existsSync(resolve(root, 'docs/README.md')), 'docs/README.md exists');
  const index = read('docs/README.md');
  const targets = links(index).map(link => link.target.replace(/\/$/, ''));
  for (const entry of readdirSync(resolve(root, 'docs'))) {
    if (entry === 'README.md') continue;
    assert.ok(targets.includes(entry.replace(/\/$/, '')), `docs/README.md links ${entry}`);
  }
  const readmeTargets = links(read('README.md')).map(link => link.target);
  for (const file of ['docs/README.md', 'GLOSSARY.md', 'PRODUCT.md']) {
    assert.ok(readmeTargets.includes(file), `README.md links ${file}`);
  }
});
