import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostIdentity, hostIdentityFrom, separatePlacement } from '../scripts/pair-placement.mjs';

// #3755: the pair handoff proof's browser and probes are separated from the four-CPU install it measures. A separation
// is claimed only for compute shown to be distinct: the kernel each side runs on, by its boot id. A container on the
// install's host, Docker-in-Docker on loopback included, reads its host's boot id, so it is never taken for another
// host; a side whose identity was not read leaves the claim inconclusive, never passed.

const one = { boot: '8cf8f245-bcc4-4817-bee4-59d9a3071f05', cpus: 4, cpu: 'AMD EPYC 7763 64-Core Processor', kernel: '6.8.0-1017-azure' };
const other = { boot: '0f1e2d3c-4b5a-4968-8776-655443322110', cpus: 4, cpu: 'AMD EPYC 7763 64-Core Processor', kernel: '6.8.0-1017-azure' };

test('the browser and probes on another kernel than the install are a separate placement', () => {
  const clock = { start: { offset: 3.2, trip: 0.8 }, end: { offset: 4.1, trip: 0.9 } };
  const judged = separatePlacement({ install: one, driver: other, clock });
  assert.equal(judged.verdict, 'pass');
  assert.equal(judged.where, 'another host');
  assert.match(judged.reason, /another kernel/);
  // Its samples' place on the run's clock must be shown too: a clock read once, drifting or over a slow trip is not.
  for (const untrusted of [null, { start: clock.start, end: null }, { ...clock, end: { offset: 80, trip: 0.9 } }, { ...clock, start: { offset: 3, trip: 120 } }]) {
    assert.equal(separatePlacement({ install: one, driver: other, clock: untrusted }).verdict, 'inconclusive');
  }
});

test('the same kernel is the same host, recorded as same host, whatever runs on it: inconclusive for the separation, never a pass', () => {
  // The broken control: the driver in a second container, or on Docker-in-Docker, on the install's own runner.
  const judged = separatePlacement({ install: one, driver: { ...one, cpus: 2 } });
  assert.equal(judged.verdict, 'inconclusive');
  assert.equal(judged.where, 'same host');
  assert.match(judged.reason, /same host/);
});

test('a side whose identity was not read leaves the separation inconclusive', () => {
  for (const placement of [{ install: one, driver: null }, { install: null, driver: other }, { install: { ...one, boot: 'unread' }, driver: other }, {}]) {
    const judged = separatePlacement(/** @type {any} */ (placement));
    assert.equal(judged.verdict, 'inconclusive');
    assert.equal(judged.where, 'not identified');
  }
});

test('a host\'s identity is read from its own kernel, and a missing file leaves it unread', () => {
  const proc = mkdtempSync(join(tmpdir(), 'placement-'));
  mkdirSync(join(proc, 'sys/kernel/random'), { recursive: true });
  writeFileSync(join(proc, 'sys/kernel/random/boot_id'), `${one.boot}\n`);
  writeFileSync(join(proc, 'cpuinfo'), `processor\t: 0\nmodel name\t: ${one.cpu}\n\nprocessor\t: 1\nmodel name\t: ${one.cpu}\n`);
  writeFileSync(join(proc, 'sys/kernel/osrelease'), `${one.kernel}\n`);
  assert.deepEqual(hostIdentity({ proc }), { boot: one.boot, cpus: 2, cpu: one.cpu, kernel: one.kernel });
  assert.equal(hostIdentity({ proc: join(proc, 'missing') }).boot, null);
});

test('the install\'s identity, printed from a container on its host, reads as that host\'s', () => {
  assert.deepEqual(hostIdentityFrom(`${one.boot}\n4\n${one.cpu}\n${one.kernel}\n`), one);
  assert.equal(hostIdentityFrom('').boot, null);
  assert.equal(hostIdentityFrom('not a boot id\n4\n').boot, null);
});
