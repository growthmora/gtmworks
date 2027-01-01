// What a release carries of the Desktop program (#5798): `node scripts/desktop-release.mjs <dist> <X.Y.Z> <tree> <out>` puts its
// Windows installer in <out> beside gtmworks-desktop.json, the file an installed program reads to know of a newer one
// (desktop/src/release.mjs). <tree> is the git tree of desktop/ it was built from: the next release whose desktop/ is the same
// builds none (.github/workflows/release.yml, desktop-source).
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { programFile } from '../desktop/src/release.mjs';

const [dist, version, tree, out] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !/^[0-9a-f]{40}$/.test(tree ?? '') || !out) { console.error('usage: node scripts/desktop-release.mjs <dist> <X.Y.Z> <tree> <out>'); process.exit(2); }
const file = `gtmworks-setup-${version}.exe`, bytes = readFileSync(join(dist, file));
mkdirSync(out, { recursive: true });
copyFileSync(join(dist, file), join(out, file));
writeFileSync(join(out, programFile), `${JSON.stringify({ version, file, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('hex'), tree }, null, 1)}\n`);
console.log(`${file}: ${bytes.length} bytes, from desktop/ ${tree}`);
