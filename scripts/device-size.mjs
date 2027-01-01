#!/usr/bin/env node
// The size of the Device app's first load (#5783, ADR 0115): every script and stylesheet that starts it, packed as the web
// server sends them (scripts/pack-files.mjs). `./ci.sh fast` builds the files into a folder of its own and holds them to the budget; with a folder
// given, it measures the files built there.
//
//   node scripts/device-size.mjs                 builds the Device app and measures it
//   node scripts/device-size.mjs .next/static/device
//
// The start script names every later file by the hash of its content, so a change to any screen changes how well it packs
// (380 bytes in #5946, with no code added to it). Before measuring, each hash is replaced by a stable stand-in of the same length,
// made from the file's name and, where files share a name, the order the first load mentions them in (never the folder's order,
// which the hashes decide). The build made here has no NEXT_DEPLOYMENT_ID, a random name the app carries in its code: a folder
// that scripts/build.sh built has one, and measures up to about 300 bytes apart from one build to the next.
//
// A change that passes the budget either loads the new part when it is asked for (`apart`, device/apart.ts) or raises the
// budget here and says why in its pull request.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { startFile } from '../lib/device-files.mjs';

const budget = { scripts: 379_000, styles: 78_000 };

const given = process.argv[2];
const folder = given ?? mkdtempSync(join(tmpdir(), 'device-size-'));
try {
  if (!given) {
    const build = spawnSync('npx', ['--no-install', 'vite', 'build', '--config', 'device/vite.config.mts', '--logLevel', 'warn', '--outDir', folder], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, NEXT_DEPLOYMENT_ID: '' } });
    if (build.status !== 0) throw new Error('The Device app does not build');
  }
  const { script, modules, styles } = JSON.parse(readFileSync(join(folder, startFile), 'utf8'));
  const hashedName = /^(.+)-([\w-]{8})(\.\w+)$/;
  const names = readdirSync(folder).filter(name => hashedName.test(name));
  const mentioned = new RegExp(names.map(name => name.replace(/[^\w-]/g, '\\$&')).join('|'), 'g');
  const metOfName = new Map(), standIns = new Map();
  const standIn = name => {
    if (!standIns.has(name)) {
      const [, stem, hash, kind] = name.match(hashedName), nth = metOfName.get(stem + kind) ?? 0;
      metOfName.set(stem + kind, nth + 1);
      standIns.set(name, `${stem}-${createHash('sha256').update(`${stem}${kind} ${nth}`).digest('base64url').slice(0, hash.length)}${kind}`);
    }
    return standIns.get(name);
  };
  const sent = files => files.reduce((sum, file) => sum + brotliCompressSync(readFileSync(join(folder, basename(file)), 'utf8').replace(mentioned, standIn)).length, 0);
  const size = { scripts: sent([script, ...modules]), styles: sent(styles) };
  console.log(`The Device app's first load: ${size.scripts + size.styles} bytes packed (${Object.entries(size).map(([kind, bytes]) => `${kind} ${bytes} of ${budget[kind]}`).join(', ')})`);
  for (const kind of Object.keys(budget)) if (size[kind] > budget[kind]) { console.error(`Its ${kind} are ${size[kind] - budget[kind]} bytes over the budget in scripts/device-size.mjs.`); process.exitCode = 1; }
} finally {
  if (!given) rmSync(folder, { recursive: true, force: true });
}
