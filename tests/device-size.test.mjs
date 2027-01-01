import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { startFile } from '../lib/device-files.mjs';

// The Device app's first load is held to a budget in packed bytes, and its start script names every later file by the hash of
// that file's content, so a change to any screen changes those hashes (#5947).
const run = promisify(execFile);

/** A build whose start script names 200 later files, two to a name, and what `scripts/device-size.mjs` says of it. */
async function measured(t, build, added = '') {
  const folder = mkdtempSync(join(tmpdir(), 'device-size-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const hashed = (name, at, kind) => `${name}-${createHash('sha256').update(`${build} ${name} ${at}`).digest('base64url').slice(0, 8)}.${kind}`;
  const later = Array.from({ length: 200 }, (_, at) => hashed(`screen-${at >> 1}`, at, 'js'));
  const [script, start, style, font] = [hashed('main', 0, 'js'), hashed('start', 0, 'js'), hashed('start', 0, 'css'), hashed('Inter', 0, 'woff2')];
  const files = {
    [script]: `import "./${start}";`,
    [start]: later.map((name, at) => `open(${at},()=>import("./${name}"));`).join('') + added,
    [style]: `@font-face{src:url(/_next/static/device/${font})}`,
    [font]: '', ...Object.fromEntries(later.map(name => [name, ''])),
    [startFile]: JSON.stringify({ script: `/_next/static/device/${script}`, modules: [`/_next/static/device/${start}`], styles: [`/_next/static/device/${style}`] }),
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return (await run(process.execPath, ['scripts/device-size.mjs', folder])).stdout;
}

test('the first load measures the same when only the hashes in its files\' names differ, and more when code is added', async t => {
  const [one, ...others] = await Promise.all(['one', 'two', 'three', 'four'].map(build => measured(t, build)));
  for (const other of others) assert.equal(other, one);
  const scripts = said => Number(said.match(/scripts (\d+) of/)[1]);
  assert.ok(scripts(await measured(t, 'one', 'const added="a line of code nobody wrote before";')) > scripts(one));
});
