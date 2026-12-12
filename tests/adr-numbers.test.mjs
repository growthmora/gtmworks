import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

// Two ADRs shared 0053 because nothing checked that a number is used once (#2581, found building #2561). Every file in
// docs/adr/ starts with its four-digit number, and no two share one, except the pairs already shared when this check came;
// renumbering each is its own small ticket, as #2561 was. The list only shrinks: an entry no longer shared fails too.
const KNOWN_SHARED = new Map([
  ['0020', ['0020-full-power-first-limits-only-after-a-real-problem.md', '0020-the-work-sandbox-image.md', '0020-update-now-through-an-updater-on-the-host.md']],
  ['0029', ['0029-a-message-is-stored-before-its-run-starts.md', '0029-gtmworks-carries-the-screens-live-stream-on-its-own-web-server.md']],
  ['0038', ['0038-a-cards-business-line-is-its-engine-tenant.md', '0038-a-command-servers-keys-are-kept-in-the-engine-and-reach-the-sandbox-by-name.md']],
  ['0046', ['0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md', '0046-every-agent-learns-by-itself.md']],
  ['0055', ['0055-one-conversation-store-orders-every-read-and-an-older-answer-never-replaces-a-newer-one.md', '0055-the-merge-queue-runs-a-fast-gate-and-the-whole-suite-runs-after-the-merge.md']],
]);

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

test('no two ADRs share a number, beyond the pairs already shared when the check came (#2581)', () => {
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
