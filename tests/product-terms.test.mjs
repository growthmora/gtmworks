import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// PRODUCT.md is the product's own summary, read first by a session or a person; the terms its "Terms follow
// `GLOSSARY.md`" line names are the glossary's own words, so a word a removed feature took with it (Version and
// Approval left with the old board, #846) cannot stay in it (#3677).

/** The English name of each GLOSSARY.md entry, lower-cased: the part of its bold heading before " / ". @param {string} glossary */
export const glossaryTerms = glossary =>
  new Set([...glossary.matchAll(/^\*\*([^*]+?)\*\*/gm)].map(([, heading]) => heading.split(' / ')[0].trim().toLowerCase()));

/** The terms PRODUCT.md's "Terms follow `GLOSSARY.md`" line names. @param {string} product */
export const productTerms = product => {
  const line = product.match(/^- Terms follow `GLOSSARY\.md`: ([^.]+)\./m);
  if (!line) throw new Error('PRODUCT.md has no "Terms follow `GLOSSARY.md`" line');
  return line[1].split(/,\s*|\s+and\s+/).map(term => term.trim()).filter(Boolean);
};

test('every term PRODUCT.md names as following GLOSSARY.md has its own entry there', () => {
  const entries = glossaryTerms(readFileSync('GLOSSARY.md', 'utf8'));
  const terms = productTerms(readFileSync('PRODUCT.md', 'utf8'));
  assert.ok(terms.length > 0);
  const missing = terms.filter(term => !entries.has(term.toLowerCase()));
  assert.deepEqual(missing, [], `PRODUCT.md names terms GLOSSARY.md has no entry for: ${missing.join(', ')}`);
});

test('the reading finds a term with no entry, whatever its case', () => {
  const glossary = '**Task / مهمة**:\nA thing.\n\n**Review / مراجعة**:\nA check.\n';
  assert.deepEqual(productTerms('- Terms follow `GLOSSARY.md`: Task, Version and Approval. More.'), ['Task', 'Version', 'Approval']);
  const entries = glossaryTerms(glossary);
  assert.ok(entries.has('task') && entries.has('review'));
  assert.ok(!entries.has('version'));
});
