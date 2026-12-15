import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builtIdentity, freshIdentity } from '../lib/build-identity.mjs';

// #3525: each build of the app names itself with an identity of its own (Next's deploymentId), so every request an open
// document makes (its lazily loaded files `?dpl=<id>`, its RSC reads and Server Actions `x-deployment-id`) says which
// build drew it, and a gateway serving two builds can keep that document on its own build.

test('two builds never share an identity, and an identity is safe in a query string and a header', () => {
  const ids = new Set(Array.from({ length: 50 }, () => freshIdentity()));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^g[0-9a-f]{24}$/);
});

test('a production server started from a checkout reads back the identity its build was given', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-identity-'));
  assert.equal(builtIdentity(dir), null, 'no build yet');
  mkdirSync(join(dir, '.next'));
  writeFileSync(join(dir, '.next/required-server-files.json'), JSON.stringify({ config: { deploymentId: 'g0123456789abcdef01234567' } }));
  assert.equal(builtIdentity(dir), 'g0123456789abcdef01234567');
  writeFileSync(join(dir, '.next/required-server-files.json'), JSON.stringify({ config: {} }));
  assert.equal(builtIdentity(dir), null, 'a build with no identity');
});
