import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

// Two ADRs shared 0053 because nothing checked that a number is used once (#2581, found building #2561). Every file in
// docs/adr/ starts with its four-digit number, and no two share one. The numbers already shared when this check came were
// renumbered by #2561 and #3043, so no pair is known; a new ADR takes the next free number.
/** @type {Map<string,string[]>} */
const KNOWN_SHARED = new Map();

/** What is wrong with the ADR file names `files`, given the known shared numbers: one sentence a fault. @param {string[]} files @param {Map<string,string[]>} known */
function adrNumberFaults(files, known = KNOWN_SHARED) {
  const faults = [];
  const byNumber = new Map();
  for (const file of files.filter(name => name.endsWith('.md'))) {
    const number = /^(\d{4})-/.exec(file)?.[1];
    if (!number) { faults.push(`${file} does not start with a four-digit number`); continue; }
    byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
  }
  for (const [number, names] of byNumber) {
    if (names.length < 2) continue;
    const listed = known.get(number) ?? [];
    const unlisted = names.filter(name => !listed.includes(name));
    if (unlisted.length) faults.push(`ADR ${number} is used by ${names.length} files: ${names.sort().join(', ')}; give ${unlisted.sort().join(', ')} the next free number`);
  }
  for (const [number, listed] of known) {
    const present = listed.filter(name => (byNumber.get(number) ?? []).includes(name));
    if (present.length < 2) faults.push(`ADR ${number} is no longer shared: take its entry off KNOWN_SHARED in tests/adr-numbers.test.mjs`);
  }
  return faults;
}

test('no two ADRs share a number (#2581, #3043)', () => {
  assert.deepEqual(adrNumberFaults(readdirSync('docs/adr')), []);
});

test('a new ADR with a number in use fails naming both files, a known pair renumbered fails until its entry goes (#2581)', () => {
  const known = new Map([['0001', ['0001-a.md', '0001-b.md']]]);
  assert.deepEqual(adrNumberFaults(['0001-a.md', '0001-b.md', '0002-c.md'], known), []);
  assert.deepEqual(adrNumberFaults(['0001-a.md', '0001-b.md', '0002-c.md', '0002-d.md'], known),
    ['ADR 0002 is used by 2 files: 0002-c.md, 0002-d.md; give 0002-c.md, 0002-d.md the next free number']);
  // A third file under a known number is not known.
  assert.match(adrNumberFaults(['0001-a.md', '0001-b.md', '0001-e.md'], known).join('\n'), /ADR 0001 is used by 3 files.*give 0001-e\.md/);
  assert.deepEqual(adrNumberFaults(['0001-a.md', '0003-b.md'], known), ['ADR 0001 is no longer shared: take its entry off KNOWN_SHARED in tests/adr-numbers.test.mjs']);
  assert.deepEqual(adrNumberFaults(['README.txt', 'notes.md'], new Map()), ['notes.md does not start with a four-digit number']);
});
