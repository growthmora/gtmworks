// What an app or Plan board image is, as the host Updater's eligibility decision compares it (#3503). Standalone (Node
// built-ins alone) so the updater can pipe it into a running container or a pulled image without trusting its files:
//   docker run --rm -i --entrypoint node <image> --input-type=module - < scripts/update-artifacts.mjs
// It reads the working directory (/app or /addon), never a secret, and prints one JSON manifest. Build-specific values
// (deployment id, build id, action ids, encryption key, content-hashed static names) are normalised so two builds of
// one source compare equal; compiled stylesheets are kept in the presentation section alone.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.env.ARTIFACT_ROOT || process.cwd();
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFileSync(path);
const readText = path => readFileSync(path, 'utf8');
const digestText = text => sha256(Buffer.from(text));
const digestJson = value => digestText(stableJson(value));
function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}
function filesUnder(dir) {
  const out = [];
  const walk = current => {
    let names = [];
    try { names = readdirSync(current); } catch { return; }
    for (const name of names) {
      const path = join(current, name);
      let stat;
      try { stat = statSync(path); } catch { continue; }
      if (stat.isDirectory()) walk(path);
      else if (stat.isFile()) out.push(relative(dir, path).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}
function treeMap(dir) {
  if (!existsSync(dir)) return null;
  const map = {};
  for (const file of filesUnder(dir)) map[file] = sha256(read(join(dir, file)));
  return map;
}
function pickTree(dir, files) {
  const map = {};
  for (const file of files) {
    const path = join(dir, file);
    if (existsSync(path)) map[file] = sha256(read(path));
  }
  return map;
}
function normalizeStaticPath(path) {
  return String(path)
    .replace(/([A-Za-z0-9_./-]+)-[0-9a-f]{8,}\.(js|mjs|css|woff2?|ttf|otf|png|jpe?g|gif|svg|webp|ico|map)/g, '$1.<hash>.$2')
    .replace(/(^|\/)([0-9a-f]{12,})\.(js|mjs|css|woff2?|ttf|otf|png|jpe?g|gif|svg|webp|ico|map)$/g, '$1<hash>.$3');
}

function buildTokens(next) {
  const tokens = new Map();
  try {
    const serverFiles = JSON.parse(readText(join(next, 'required-server-files.json')));
    const identity = serverFiles?.config?.deploymentId;
    if (typeof identity === 'string' && identity) tokens.set(identity, '<dpl>');
  } catch { /* none */ }
  try {
    const manifest = JSON.parse(readText(join(next, 'server/server-reference-manifest.json')));
    if (typeof manifest?.encryptionKey === 'string' && manifest.encryptionKey) tokens.set(manifest.encryptionKey, '<key>');
    const entries = [];
    for (const [id, value] of Object.entries(manifest?.node ?? {})) entries.push({ id, value });
    for (const [id, value] of Object.entries(manifest?.edge ?? {})) entries.push({ id, value });
    entries.sort((a, b) => stableJson(a.value).localeCompare(stableJson(b.value)) || a.id.localeCompare(b.id));
    entries.forEach((entry, index) => { if (typeof entry.id === 'string' && entry.id) tokens.set(entry.id, `<action:${index}>`); });
  } catch { /* none */ }
  return tokens;
}
function normalizer(tokens) {
  const pairs = [...tokens.entries()].sort((a, b) => b[0].length - a[0].length);
  return text => {
    let out = String(text);
    for (const [from, to] of pairs) out = out.split(from).join(to);
    out = normalizeStaticPath(out);
    return out;
  };
}
function normalizeJson(value, normalize, tokens) {
  if (typeof value === 'string') return normalize(value);
  if (Array.isArray(value)) return value.map(item => normalizeJson(item, normalize, tokens));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === 'deploymentId' || key === 'encryptionKey') { out[key] = key === 'deploymentId' ? '<dpl>' : '<key>'; continue; }
      const renamed = tokens.has(key) ? tokens.get(key) : normalize(key);
      out[renamed] = normalizeJson(value[key], normalize, tokens);
    }
    return out;
  }
  return value;
}

function runtimeFacts() {
  let os = '';
  try { os = digestText(readText('/etc/os-release')); } catch { /* none */ }
  return { node: process.version, platform: process.platform, arch: process.arch, os };
}

function appManifest() {
  const runtime = runtimeFacts();
  const packageJson = readText(join(root, 'package.json'));
  const installedLock = existsSync(join(root, 'node_modules/.package-lock.json')) ? sha256(read(join(root, 'node_modules/.package-lock.json'))) : null;
  const packageLock = existsSync(join(root, 'package-lock.json')) ? sha256(read(join(root, 'package-lock.json'))) : null;
  const dependencies = { packageJson: digestText(packageJson), lock: installedLock ?? packageLock, installed: installedLock };
  const startupFiles = pickTree(root, ['scripts/web-server.mjs', 'scripts/web-requests.mjs', 'worker/index.mjs', 'server.js']);
  let startScript = null;
  try { startScript = JSON.parse(packageJson)?.scripts?.start ?? null; } catch { /* none */ }
  const scripts = treeMap(join(root, 'scripts')) ?? {};
  const startup = { files: startupFiles, start: startScript, scripts };

  const next = join(root, '.next');
  const tokens = buildTokens(next);
  const normalize = normalizer(tokens);
  const server = {}, client = {}, manifests = {}, styles = {}, media = {};
  const actionDescriptors = [];
  try {
    const reference = JSON.parse(readText(join(next, 'server/server-reference-manifest.json')));
    const descriptors = [];
    for (const [id, value] of Object.entries(reference?.node ?? {})) descriptors.push({ id, value });
    for (const [id, value] of Object.entries(reference?.edge ?? {})) descriptors.push({ id, value });
    descriptors.sort((a, b) => stableJson(a.value).localeCompare(stableJson(b.value)) || a.id.localeCompare(b.id));
    for (const entry of descriptors) actionDescriptors.push(normalizeJson(entry.value, normalize, tokens));
  } catch { /* none */ }
  for (const file of filesUnder(next)) {
    // A script's or a stylesheet's packed copy (scripts/pack-files.mjs, #4510) is the file beside it, which is compared: packed,
    // the build's own values cannot be told from the code, and no two builds would compare equal.
    if (file === 'BUILD_ID' || (file.startsWith('static/') && /\.(?:js|css)\.br$/.test(file))) continue;
    const path = join(next, file);
    const rel = normalizeStaticPath(file);
    const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase() ?? '';
    if (ext === 'css') {
      styles[rel] = sha256(read(path));
    } else if (ext === 'js' || ext === 'mjs') {
      const normalized = normalize(readText(path));
      const hash = digestText(normalized);
      if (file.startsWith('static/')) client[rel] = hash;
      else server[rel] = hash;
    } else if (ext === 'json') {
      let value;
      try { value = JSON.parse(readText(path)); } catch { value = normalize(readText(path)); }
      manifests[rel] = digestJson(normalizeJson(value, normalize, tokens));
    } else {
      media[rel] = sha256(read(path));
    }
  }
  const publicDir = join(root, 'public');
  const publicFiles = {}, publicStyles = {};
  for (const file of filesUnder(publicDir)) {
    if (file.endsWith('.css')) publicStyles[file] = sha256(read(join(publicDir, file)));
    else publicFiles[file] = sha256(read(join(publicDir, file)));
  }
  const build = { server, client, manifests, styles: { ...styles, ...publicStyles }, media, public: publicFiles };

  const lib = treeMap(join(root, 'lib')) ?? {};
  const worker = treeMap(join(root, 'worker')) ?? {};
  const install = treeMap(join(root, 'install')) ?? {};
  const addonContractFiles = pickTree(join(root, 'addons/plan-board'), ['contract.mjs', 'contract-hash.mjs', 'mail-in.mjs']);
  const addonContract = digestJson(addonContractFiles);
  const migrationsDir = join(root, 'install/supabase/migrations');
  const migrations = {};
  for (const file of filesUnder(migrationsDir)) migrations[file] = sha256(read(join(migrationsDir, file)));
  const schemaFiles = pickTree(join(root, 'install/scripts'), ['install-db.sql', 'local-default-privileges.sql', 'install-before-company-engine.sh']);
  const schema = digestJson(schemaFiles);
  const migrationNames = Object.keys(migrations).sort();
  const cutovers = migrationNames.filter(name => /_cutover\.sql$/.test(name));
  const planBoardImage = existsSync(join(root, 'release-source/plan-board-image')) ? readText(join(root, 'release-source/plan-board-image')).trim() : null;
  const sandboxImage = existsSync(join(root, 'release-source/sandbox-image')) ? readText(join(root, 'release-source/sandbox-image')).trim() : null;
  const facts = { migrations: migrationNames, cutovers, schema, addonContract, version: null, planBoardImage };

  return {
    schema: 1,
    kind: 'app',
    runtime,
    facts,
    release: { planBoardImage, sandboxImage },
    sections: {
      'base-runtime': { runtime },
      dependencies,
      startup,
      'build-outputs': { server, client, manifests, media },
      'server-components-actions': { server, manifests, actions: actionDescriptors },
      clients: { client, public: publicFiles },
      presentation: { styles: build.styles },
      authorization: { lib },
      protocol: { lib, addonContract },
      jobs: { worker, lib },
      streams: { worker, lib, webServer: startupFiles },
      engine: { install, addonContract },
      worker: { worker, lib },
      data: { migrations, schemaFiles },
      addon: { addonContract },
    },
  };
}

function addonManifest() {
  const runtime = runtimeFacts();
  const packageJsonText = readText(join(root, 'package.json'));
  let packageJson = {};
  try { packageJson = JSON.parse(packageJsonText); } catch { /* none */ }
  const installedLock = existsSync(join(root, 'node_modules/.package-lock.json')) ? sha256(read(join(root, 'node_modules/.package-lock.json'))) : null;
  const packageLock = existsSync(join(root, 'package-lock.json')) ? sha256(read(join(root, 'package-lock.json'))) : null;
  const dependencies = { packageJson: digestText(packageJsonText), lock: installedLock ?? packageLock, installed: installedLock };
  const startup = { server: existsSync(join(root, 'server.mjs')) ? sha256(read(join(root, 'server.mjs'))) : null, start: packageJson?.scripts?.start ?? null };
  const ignored = /^(node_modules|design|tests|\.git)(\/|$)/;
  const code = {}, publicFiles = {}, styles = {}, migrations = {};
  for (const file of filesUnder(root)) {
    if (ignored.test(file)) continue;
    const path = join(root, file);
    if (file.startsWith('public/')) {
      if (file.endsWith('.css')) styles[file] = sha256(read(path));
      else publicFiles[file] = sha256(read(path));
    } else if (/\.(mjs|js|json)$/.test(file)) {
      code[file] = sha256(read(path));
    }
  }
  const migrationsDir = join(root, 'migrations');
  for (const file of filesUnder(migrationsDir)) migrations[file] = sha256(read(join(migrationsDir, file)));
  const contractFiles = pickTree(root, ['contract.mjs', 'contract-hash.mjs', 'mail-in.mjs']);
  const contract = digestJson(contractFiles);
  const routes = Object.fromEntries(Object.entries(code).filter(([file]) => file.startsWith('routes/') || file.startsWith('store/')));
  const live = Object.fromEntries(Object.entries(code).filter(([file]) => /^(live|push|push-out|timings|refused)\.mjs$/.test(file) || file.startsWith('routes/')));
  const migrationNames = Object.keys(migrations).sort();
  const facts = { migrations: migrationNames, cutovers: [], schema: digestJson(migrations), addonContract: contract, version: packageJson?.version ?? null, planBoardImage: null };

  return {
    schema: 1,
    kind: 'addon',
    runtime,
    facts,
    release: {},
    sections: {
      'base-runtime': { runtime },
      dependencies,
      startup,
      'build-outputs': { code },
      'server-components-actions': { code, routes },
      clients: { public: publicFiles },
      presentation: { styles },
      authorization: { contract: contractFiles, routes },
      protocol: { contract: contractFiles, routes },
      jobs: { code, routes },
      streams: { code, live },
      engine: {},
      worker: {},
      data: { migrations },
      addon: { contract: contractFiles, package: digestText(packageJsonText) },
    },
  };
}

const isApp = existsSync(join(root, '.next'));
const manifest = isApp ? appManifest() : addonManifest();
process.stdout.write(`${JSON.stringify(manifest)}\n`);
