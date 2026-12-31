#!/usr/bin/env node
// The size of the Device app's first load (#5783, ADR 0115): every script and stylesheet that starts it, packed as the web
// server sends them (scripts/pack-files.mjs). `./ci.sh fast` builds the files into a folder of its own and holds them to the budget; with a folder
// given, it measures the files built there.
//
//   node scripts/device-size.mjs                 builds the Device app and measures it
//   node scripts/device-size.mjs .next/static/device
//
// A change that passes the budget either loads the new part when it is asked for (`lazy`, device/screens.tsx) or raises the
// budget here and says why in its pull request.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { startFile } from '../lib/device-files.mjs';

const budget = { scripts: 375_000, styles: 78_000 };

const given = process.argv[2];
const folder = given ?? mkdtempSync(join(tmpdir(), 'device-size-'));
try {
  if (!given) {
    const build = spawnSync('npx', ['--no-install', 'vite', 'build', '--config', 'device/vite.config.mts', '--logLevel', 'warn', '--outDir', folder], { stdio: ['ignore', 'inherit', 'inherit'] });
    if (build.status !== 0) throw new Error('The Device app does not build');
  }
  const { script, modules, styles } = JSON.parse(readFileSync(join(folder, startFile), 'utf8'));
  const sent = files => files.reduce((sum, file) => sum + brotliCompressSync(readFileSync(join(folder, basename(file)))).length, 0);
  const size = { scripts: sent([script, ...modules]), styles: sent(styles) };
  console.log(`The Device app's first load: ${size.scripts + size.styles} bytes packed (${Object.entries(size).map(([kind, bytes]) => `${kind} ${bytes} of ${budget[kind]}`).join(', ')})`);
  for (const kind of Object.keys(budget)) if (size[kind] > budget[kind]) { console.error(`Its ${kind} are ${size[kind] - budget[kind]} bytes over the budget in scripts/device-size.mjs.`); process.exitCode = 1; }
} finally {
  if (!given) rmSync(folder, { recursive: true, force: true });
}
