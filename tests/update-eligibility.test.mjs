import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { SECTION_NAMES, decideUpdate, publishedBuild, revalidateProof, designationCheck, presentationSourcePath, stableJson } from '../lib/update-eligibility.mjs';
import { repository } from '../lib/repository.mjs';

// #3503: the host Updater's eligibility decision, tested as bounded fixtures from the fixed seed 3503. Every material
// invariant has a passing control and a deliberately broken counterexample. The registry/GitHub fixture is a local
// in-process fetch table: no network, no secret, redacted observations only.
const SEED = 3503;
const REPO = repository;
const APP = `ghcr.io/${REPO}`;
const ADDON = `ghcr.io/${REPO}-plan-board`;
const DIR = '/srv/gtmworks';
const HOST = 'machine-3503';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const digest = n => `sha256:${String(n).repeat(64).slice(0, 64)}`;
const commit = c => c.repeat(40);
const marker = `schema=1\ninstall=${DIR}\nhost=${HOST}\n`;

function seeded(seed) {
  let state = seed | 0;
  return () => {
    state = state + 0x6d2b79f5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const random = seeded(SEED);
const token = prefix => `${prefix}-${Math.floor(random() * 1e9).toString(36)}`;

function appManifest({ planBoardImage, presentation = 'css', migrations = ['001.sql', '002.sql'], schema = 'schema-1', addonContract = 'contract-1' }) {
  const section = name => ({ name, value: `${name}-${token(name)}` });
  const sections = Object.fromEntries(SECTION_NAMES.map(name => [name, section(name)]));
  sections.presentation = { styles: { 'css/app.<hash>.css': sha256(presentation) } };
  return {
    schema: 1, kind: 'app', runtime: { node: 'v22.14.0', platform: 'linux', arch: 'x64', os: sha256('os') },
    facts: { migrations, cutovers: migrations.filter(name => /_cutover\.sql$/.test(name)), schema, addonContract, version: null, planBoardImage },
    release: { planBoardImage, sandboxImage: `ghcr.io/${REPO}-sandbox:main@${digest('9')}` },
    sections,
  };
}
function addonManifest({ presentation = 'board-css', version = '0.10.0', migrations = ['0001_boards.sql'], contract = 'contract-1' }) {
  const sections = Object.fromEntries(SECTION_NAMES.map(name => [name, { name, value: `addon-${name}-${token(name)}` }]));
  sections.presentation = { styles: { 'public/styles/base.css': sha256(presentation) } };
  return {
    schema: 1, kind: 'addon', runtime: { node: 'v22.14.0', platform: 'linux', arch: 'x64', os: sha256('os') },
    facts: { migrations, cutovers: [], schema: sha256(migrations.join(',')), addonContract: contract, version, planBoardImage: null },
    release: {},
    sections,
  };
}

function imageIndex(revision, addonRef, tree) {
  return {
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.index.v1+json',
    annotations: {
      'org.opencontainers.image.revision': revision,
      'io.gtmworks.plan-board.image': addonRef,
      ...(tree ? { 'io.gtmworks.plan-board.tree': tree } : {}),
    },
    manifests: [
      { digest: digest('1'), platform: { os: 'linux', architecture: 'amd64' } },
      { digest: digest('2'), platform: { os: 'linux', architecture: 'arm64' } },
    ],
  };
}

function world({ currentRevision = commit('a'), targetRevision = commit('b'), addonRevision = commit('c'), tree = commit('d'), appCurrent = digest('3'), appTarget = digest('4'), addonCurrent = digest('5'), addonTarget = digest('6'), sourceFiles = [{ filename: 'app/shell.css', status: 'modified' }], provenance = 'ok', addonTree = tree, addonCompare = 'ahead', config = { Cmd: ['node', 'scripts/web-server.mjs'], Env: ['NODE_ENV=production'], WorkingDir: '/app', User: 'node' } } = {}) {
  const raw = new Map();
  const platformManifest = configDigest => JSON.stringify({ schemaVersion: 2, config: { digest: configDigest }, layers: [] });
  const add = text => { const d = `sha256:${sha256(text)}`; raw.set(d, text); return d; };
  const addPlatform = configDigest => add(platformManifest(configDigest));
  // The platform entries of the add-on index point at its platform manifests.
  const addonIndex = imageIndex(addonRevision, null, addonTree);
  addonIndex.manifests = [
    { digest: addPlatform(addonCurrent), platform: { os: 'linux', architecture: 'amd64' } },
    { digest: addPlatform(digest('7')), platform: { os: 'linux', architecture: 'arm64' } },
  ];
  const addonIndexFinal = JSON.stringify(addonIndex);
  const addonDigest = add(addonIndexFinal);
  const addonRef = `${ADDON}:main@${addonDigest}`;
  const appIndex = imageIndex(targetRevision, addonRef);
  appIndex.manifests = [
    { digest: addPlatform(appTarget), platform: { os: 'linux', architecture: 'amd64' } },
    { digest: addPlatform(digest('8')), platform: { os: 'linux', architecture: 'arm64' } },
  ];
  const appIndexText = JSON.stringify(appIndex);
  const appDigest = add(appIndexText);
  const currentIndex = imageIndex(currentRevision, addonRef);
  currentIndex.manifests = [
    { digest: addPlatform(appCurrent), platform: { os: 'linux', architecture: 'amd64' } },
    { digest: addPlatform(digest('0')), platform: { os: 'linux', architecture: 'arm64' } },
  ];
  const currentText = JSON.stringify(currentIndex);
  const currentDigest = add(currentText);
  const addonCurrentRef = `${ADDON}:main@${addonDigest}`;
  const state = { appIndexText, appDigest, currentText, currentDigest, addonIndexFinal, addonDigest, addonRef, addonCurrentRef, raw, tree, addonTree, provenance, addonCompare, sourceFiles, currentRevision, targetRevision, addonRevision, appCurrent, appTarget, addonCurrent, addonTarget };
  const fetch = async url => {
    const u = String(url);
    if (u.includes('/token?')) return new Response(JSON.stringify({ token: 'fixture-token' }), { status: 200 });
    const manifestMatch = /\/v2\/([^/]+\/[^/]+)\/manifests\/(.+)$/.exec(u);
    if (manifestMatch) {
      const [, repoPath, ref] = manifestMatch;
      if (repoPath === REPO && ref === 'main') return new Response(state.appIndexText, { status: 200 });
      if (repoPath === REPO && ref === state.currentDigest) return new Response(state.currentText, { status: 200 });
      if (repoPath === `${REPO}-plan-board` && ref === state.addonDigest) return new Response(state.addonIndexFinal, { status: 200 });
      if (state.raw.has(ref)) return new Response(state.raw.get(ref), { status: 200 });
      return new Response('not found', { status: 404 });
    }
    if (u.includes('/actions/workflows/ci.yml/runs')) {
      const sha = new URL(u).searchParams.get('head_sha');
      if (state.provenance === 'none') return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
      if (state.provenance === 'red') return new Response(JSON.stringify({ workflow_runs: [{ id: 7, run_number: 7, head_sha: sha, event: 'push', head_branch: 'main', head_repository: { full_name: REPO }, status: 'completed', conclusion: 'failure' }] }), { status: 200 });
      return new Response(JSON.stringify({ workflow_runs: [{ id: 7, run_number: 7, head_sha: sha, event: 'push', head_branch: 'main', head_repository: { full_name: REPO }, status: 'completed', conclusion: 'success' }] }), { status: 200 });
    }
    if (u.includes('/actions/runs/7/jobs')) {
      if (state.provenance === 'check-red') return new Response(JSON.stringify({ jobs: [{ id: 8, name: 'check', conclusion: 'failure' }] }), { status: 200 });
      return new Response(JSON.stringify({ jobs: [{ id: 8, name: 'check', conclusion: 'success' }] }), { status: 200 });
    }
    if (u.includes('/git/trees/')) {
      const ref = decodeURIComponent(u.split('/git/trees/')[1].split(':')[0]);
      if (ref === state.targetRevision) return new Response(JSON.stringify({ sha: state.tree }), { status: 200 });
      if (ref === state.addonRevision) return new Response(JSON.stringify({ sha: state.addonTree }), { status: 200 });
      return new Response(JSON.stringify({ sha: commit('f') }), { status: 200 });
    }
    if (u.includes('/compare/')) {
      const spec = u.split('/compare/')[1];
      if (spec === `${state.addonRevision}...${state.targetRevision}`) return new Response(JSON.stringify({ status: state.addonCompare, files: [] }), { status: 200 });
      if (spec === `${state.currentRevision}...${state.targetRevision}`) {
        if (state.currentRevision === state.targetRevision) return new Response(JSON.stringify({ status: 'identical', files: [] }), { status: 200 });
        return new Response(JSON.stringify({ status: 'ahead', files: state.sourceFiles }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: 'ahead', files: [] }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  return {
    state,
    remote: { repository: REPO, api: 'https://api.test', raw: 'https://raw.test', registry: 'https://registry.test', image: APP },
    currentRef: `${APP}:main@${currentDigest}`,
    targetDigest: appDigest,
    addonRef,
    config,
    fetch,
    input(overrides = {}) {
      const currentArtifacts = appManifest({ planBoardImage: addonRef });
      const targetArtifacts = structuredClone(currentArtifacts);
      const currentAddonArtifacts = addonManifest({});
      const targetAddonArtifacts = structuredClone(currentAddonArtifacts);
      const base = {
        designation: { markerText: marker, installDir: DIR, machineId: HOST },
        platform: 'linux/amd64',
        remote: this.remote,
        attempt: 12,
        generation: 4,
        current: {
          release: this.currentRef,
          composePin: addonRef,
          imageId: appCurrent,
          imageConfig: { osArch: 'linux/amd64', config },
          addonImageConfig: { osArch: 'linux/amd64', config: { Cmd: ['node', 'server.mjs'], WorkingDir: '/addon', User: 'node' } },
          artifacts: currentArtifacts,
          addonArtifacts: currentAddonArtifacts,
          running: {
            web: { known: true, imageId: appCurrent, configImage: this.currentRef, status: 'running', health: 'healthy' },
            worker: { known: true, imageId: appCurrent, configImage: this.currentRef, status: 'running', health: '' },
            'plan-board': { known: true, imageId: addonCurrent, configImage: addonRef, status: 'running', health: 'healthy' },
          },
        },
        target: {
          expectedDigest: appDigest,
          reference: 'main',
          tagChecked: true,
          imageId: appTarget,
          imageConfig: { osArch: 'linux/amd64', config },
          addonImageId: addonCurrent,
          addonImageConfig: { osArch: 'linux/amd64', config: { Cmd: ['node', 'server.mjs'], WorkingDir: '/addon', User: 'node' } },
          artifacts: targetArtifacts,
          addonArtifacts: targetAddonArtifacts,
        },
        fetch,
      };
      return { ...base, ...overrides, current: { ...base.current, ...(overrides.current ?? {}) }, target: { ...base.target, ...(overrides.target ?? {}) } };
    },
  };
}

test('a presentation-only CSS delta with unchanged Add-on reuse is eligible in both directions (control, seed 3503)', async () => {
  const w = world();
  const input = w.input();
  // The target changes only the compiled stylesheet; source delta changes only CSS; Add-on is reused unchanged.
  input.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  const result = await decideUpdate(input);
  assert.equal(result.eligible, true, result.reason);
  assert.equal(result.decision, 'eligible');
  assert.equal(result.observations.presentationChanged, true);
  assert.equal(result.observations.rollbackCompatible, true);
  assert.equal(result.observations.addonReuse.unchangedReuse, true);
  assert.equal(result.observations.target.revision, w.state.targetRevision);
  assert.match(result.proof, /^sha256:[0-9a-f]{64}$/);
  assert.equal(result.target.addon.ref, w.addonRef);
  // Revalidation passes with the live pair and tag still naming the proof.
  const live = {
    proofId: result.proof, platform: 'linux/amd64', tagDigest: w.targetDigest, targetImageId: w.state.appTarget,
    targetPin: w.addonRef, currentRelease: w.currentRef, attempt: 12, generation: 4, running: input.current.running,
  };
  assert.deepEqual(revalidateProof({ proof: result, live }), { ok: true, code: 'ok', reason: 'the proof still matches the running pair and target artifacts' });
});

test('an unchanged rebuild control (no runtime delta) is eligible; a changed source path outside presentation holds', async () => {
  const w = world({ targetRevision: commit('a') });
  const result = await decideUpdate(w.input());
  assert.equal(result.eligible, true, result.reason);
  assert.equal(result.observations.presentationChanged, false);
  const bad = world({ sourceFiles: [{ filename: 'lib/plan-board-gate.mjs', status: 'modified' }] });
  const held = await decideUpdate(bad.input());
  assert.equal(held.eligible, false);
  assert.equal(held.code, 'unsafe-source-delta');
});

test('provenance, platform, moved reference and pin checks reject missing or mismatched evidence', async () => {
  const red = await decideUpdate(world({ provenance: 'red' }).input());
  assert.equal(red.eligible, false); assert.equal(red.code, 'provenance-missing');
  const checkRed = await decideUpdate(world({ provenance: 'check-red' }).input());
  assert.equal(checkRed.eligible, false); assert.equal(checkRed.code, 'provenance-missing');
  const none = await decideUpdate(world({ provenance: 'none' }).input());
  assert.equal(none.eligible, false); assert.equal(none.code, 'provenance-missing');
  const wrongPlatform = await decideUpdate(world().input({ platform: 'linux/riscv64' }));
  assert.equal(wrongPlatform.eligible, false); assert.equal(wrongPlatform.code, 'wrong-platform');
  const moved = await decideUpdate(world().input({ target: { expectedDigest: digest('e') } }));
  assert.equal(moved.eligible, false); assert.equal(moved.code, 'moved-reference');
  const pin = await decideUpdate(world().input({ current: { composePin: `${ADDON}:main@${digest('f')}` } }));
  assert.equal(pin.eligible, false); assert.equal(pin.code, 'mismatched-pin');
  const tree = await decideUpdate(world({ addonTree: commit('e') }).input());
  assert.equal(tree.eligible, false); assert.equal(tree.code, 'addon-reuse-unproven');
  const ancestor = await decideUpdate(world({ addonCompare: 'behind' }).input());
  assert.equal(ancestor.eligible, false); assert.equal(ancestor.code, 'addon-reuse-unproven');
});

test('the running components including the worker must match the recorded pair and be known', async () => {
  const w = world();
  const missing = w.input();
  missing.current.running.worker = null;
  const held = await decideUpdate(missing);
  assert.equal(held.eligible, false); assert.equal(held.code, 'unknown-running-state');
  const wrong = w.input();
  wrong.current.running.worker = { ...wrong.current.running.worker, imageId: w.state.addonCurrent };
  assert.equal((await decideUpdate(wrong)).code, 'unknown-running-state');
  const unhealthy = w.input();
  unhealthy.current.running.web = { ...unhealthy.current.running.web, health: 'unhealthy' };
  assert.equal((await decideUpdate(unhealthy)).code, 'unknown-running-state');
  const addon = w.input();
  addon.current.running['plan-board'] = { ...addon.current.running['plan-board'], imageId: w.state.appCurrent };
  assert.equal((await decideUpdate(addon)).code, 'unknown-running-state');
});

test('each material artifact section has a broken counterexample that holds the update', async () => {
  const cases = [
    ['base-runtime', 'base-runtime-changed'],
    ['dependencies', 'dependencies-changed'],
    ['startup', 'startup-changed'],
    ['build-outputs', 'build-output-changed'],
    ['server-components-actions', 'server-changed'],
    ['clients', 'client-changed'],
    ['authorization', 'authorization-changed'],
    ['protocol', 'protocol-changed'],
    ['jobs', 'jobs-changed'],
    ['streams', 'streams-changed'],
    ['engine', 'engine-changed'],
    ['worker', 'worker-changed'],
    ['addon', 'addon-contract-changed'],
  ];
  for (const [section, code] of cases) {
    const w = world();
    const input = w.input();
    input.target.artifacts.sections[section] = { ...input.target.artifacts.sections[section], changed: true };
    const result = await decideUpdate(input);
    assert.equal(result.eligible, false, section);
    assert.equal(result.code, code, `${section}: ${result.reason}`);
  }
  const addon = world();
  const addonInput = addon.input();
  addonInput.target.addonArtifacts.sections.protocol = { ...addonInput.target.addonArtifacts.sections.protocol, changed: true };
  const addonResult = await decideUpdate(addonInput);
  assert.equal(addonResult.eligible, false); assert.equal(addonResult.code, 'protocol-changed');
  // An Add-on presentation-only change is allowed beside the app CSS.
  const presentationAddon = world();
  const pInput = presentationAddon.input();
  pInput.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  pInput.target.addonArtifacts.sections.presentation = { styles: { 'public/styles/base.css': sha256('board-css-target') } };
  assert.equal((await decideUpdate(pInput)).eligible, true);
});

test('migration, cutover and schema changes are rejected, including a skipped cutover followed by cosmetics', async () => {
  const w = world();
  const input = w.input();
  input.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  input.target.artifacts.facts.migrations = ['001.sql', '002.sql', '003.sql'];
  input.target.artifacts.sections.data = { migrations: ['001.sql', '002.sql', '003.sql'], schemaFiles: { 'install-db.sql': 's' } };
  assert.equal((await decideUpdate(input)).code, 'migration-changed');
  const cut = world();
  const cutInput = cut.input();
  cutInput.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  cutInput.target.artifacts.facts.migrations = ['001.sql', '002.sql', '003_cutover.sql'];
  cutInput.target.artifacts.sections.data = { migrations: ['001.sql', '002.sql', '003_cutover.sql'], schemaFiles: { 'install-db.sql': 's' } };
  assert.equal((await decideUpdate(cutInput)).code, 'cutover-changed');
  const schema = world();
  const schemaInput = schema.input();
  schemaInput.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  schemaInput.target.artifacts.facts.schema = 'schema-2';
  schemaInput.target.artifacts.sections.data = { migrations: ['001.sql', '002.sql'], schemaFiles: { 'install-db.sql': 'schema-2' } };
  assert.equal((await decideUpdate(schemaInput)).code, 'schema-changed');
  // The cutover happened in a skipped revision; the target commit only touches cosmetics.
  const skipped = world({ currentRevision: commit('1'), targetRevision: commit('2'), sourceFiles: [{ filename: 'app/shell.css', status: 'modified' }, { filename: 'supabase/migrations/003_cutover.sql', status: 'added' }] });
  const skippedInput = skipped.input();
  skippedInput.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  skippedInput.target.artifacts.facts.migrations = ['001.sql', '002.sql', '003_cutover.sql'];
  skippedInput.target.artifacts.sections.data = { migrations: ['001.sql', '002.sql', '003_cutover.sql'], schemaFiles: { 'install-db.sql': 's' } };
  assert.equal((await decideUpdate(skippedInput)).code, 'cutover-changed');
});

test('a missing artifact section is missing evidence, never a pass', async () => {
  const w = world();
  const input = w.input();
  delete input.target.artifacts.sections.streams;
  const result = await decideUpdate(input);
  assert.equal(result.eligible, false);
  assert.equal(result.code, 'missing-evidence');
  const noAddon = w.input();
  noAddon.target.addonArtifacts = null;
  assert.equal((await decideUpdate(noAddon)).code, 'missing-evidence');
});

test('aged fallback and repair never bypass an unsafe delta', async () => {
  const w = world();
  const input = w.input({ fallback: true, repair: true });
  input.target.artifacts.sections.worker = { changed: true };
  const result = await decideUpdate(input);
  assert.equal(result.eligible, false);
  assert.equal(result.code, 'worker-changed');
});

test('revalidation rejects moved references, stale callbacks, superseded proofs, wrong platform, pins and unknown state', async () => {
  const w = world();
  const input = w.input();
  input.target.artifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  const proof = await decideUpdate(input);
  const live = () => ({
    proofId: proof.proof, platform: 'linux/amd64', tagDigest: w.targetDigest, targetImageId: w.state.appTarget,
    targetPin: w.addonRef, currentRelease: w.currentRef, attempt: 12, generation: 4, running: input.current.running,
  });
  assert.equal(revalidateProof({ proof, live: live() }).ok, true);
  assert.equal(revalidateProof({ proof, live: { ...live(), tagDigest: digest('9'), tagRevision: commit('e') } }).code, 'superseded-proof');
  assert.equal(revalidateProof({ proof, live: { ...live(), tagDigest: digest('9') } }).code, 'moved-reference');
  assert.equal(revalidateProof({ proof, live: { ...live(), proofId: '0'.repeat(64) } }).code, 'stale-callback');
  assert.equal(revalidateProof({ proof, live: { ...live(), attempt: 13 } }).code, 'stale-callback');
  assert.equal(revalidateProof({ proof, live: { ...live(), generation: 5 } }).code, 'stale-callback');
  assert.equal(revalidateProof({ proof: { ...proof, reason: 'tampered' }, live: live() }).code, 'stale-callback');
  assert.equal(revalidateProof({ proof: null, live: live() }).code, 'missing-evidence');
  assert.equal(revalidateProof({ proof, live: { ...live(), platform: 'linux/arm64' } }).code, 'wrong-platform');
  assert.equal(revalidateProof({ proof, live: { ...live(), targetPin: `${ADDON}:main@${digest('f')}` } }).code, 'mismatched-pin');
  assert.equal(revalidateProof({ proof, live: { ...live(), targetImageId: digest('f') } }).code, 'mismatched-pin');
  assert.equal(revalidateProof({ proof, live: { ...live(), currentRelease: `${APP}:main@${digest('f')}` } }).code, 'unknown-running-state');
  assert.equal(revalidateProof({ proof, live: { ...live(), running: { ...live().running, worker: null } } }).code, 'unknown-running-state');
});

test('designation is trusted host-side only: spoofed headers and identical builds on another install are denied', () => {
  assert.equal(designationCheck({ markerText: marker, installDir: DIR, machineId: HOST }).designated, true);
  assert.equal(designationCheck({ markerText: '', installDir: DIR, machineId: HOST }).code, 'not-designated');
  assert.equal(designationCheck({ markerText: marker, installDir: '/srv/other', machineId: HOST }).code, 'designation-mismatch');
  assert.equal(designationCheck({ markerText: marker, installDir: DIR, machineId: 'other-host' }).code, 'designation-host-mismatch');
  // A spoofed header or client scope is ignored by construction; the same build on another install is denied.
  const spoof = designationCheck({ markerText: marker, installDir: DIR, machineId: HOST, headers: { 'x-gtmworks-designated-install': 'yes', 'x-forwarded-host': DIR } });
  assert.equal(spoof.designated, true);
  const other = designationCheck({ markerText: marker, installDir: '/srv/other', machineId: HOST, headers: { 'x-gtmworks-designated-install': 'yes' } });
  assert.equal(other.designated, false);
});

test('an invalid decision input is denied by the CLI and its output is redacted JSON', () => {
  const run = spawnSync(process.execPath, ['scripts/update-decision.mjs', 'decide'], { input: '{}', encoding: 'utf8' });
  assert.equal(run.status, 0);
  const result = JSON.parse(run.stdout);
  assert.equal(result.eligible, false);
  assert.equal(result.code, 'not-designated');
  assert.equal(JSON.stringify(result).includes('fixture-token'), false);
});

test('the artifact verifier normalises a rebuild and changes only presentation for a CSS-only delta', () => {
  const root = mkdtempSync(join(tmpdir(), 'gtmworks-artifacts-3503-'));
  try {
    const write = (path, text) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
    const build = ({ identity, action, key, css, chunkHash }) => {
      write('package.json', JSON.stringify({ name: 'x', scripts: { start: 'node scripts/web-server.mjs' } }));
      write('node_modules/.package-lock.json', '{"lockfileVersion":3}');
      write('lib/a.mjs', 'export const a=1;\n');
      write('worker/index.mjs', 'console.log("worker");\n');
      write('scripts/web-server.mjs', 'console.log("web");\n');
      write('scripts/web-requests.mjs', 'export {};\n');
      write('install/supabase/migrations/001.sql', 'select 1;\n');
      write('install/scripts/install-db.sql', 'select 1;\n');
      write('addons/plan-board/contract.mjs', 'export const gateHeaders={};\n');
      write('addons/plan-board/contract-hash.mjs', "export const contractHash='x';\n");
      write('addons/plan-board/mail-in.mjs', 'export {};\n');
      write('public/icon.svg', '<svg/>');
      write('release-source/plan-board-image', `${ADDON}:main@${digest('5')}\n`);
      write('.next/BUILD_ID', 'build-1');
      write('.next/required-server-files.json', JSON.stringify({ config: { deploymentId: identity } }));
      write('.next/server/server-reference-manifest.json', JSON.stringify({ encryptionKey: key, node: { [action]: { filename: 'a.js', exportedName: 'a' } }, edge: {} }));
      write('.next/server/app/page.js', `import "${'/_next/static/chunks/main-' + chunkHash + '.js'}"; const id="${action}"; console.log(id);`);
      write(`.next/static/chunks/main-${chunkHash}.js`, `const id="${action}"; export default id;`);
      write('.next/static/css/app-abc.css', css);
      // The packed copies the build leaves beside them (#4510) hold the build's own values where nobody can read them.
      write(`.next/static/chunks/main-${chunkHash}.js.br`, `packed ${identity} ${action}`);
      write('.next/static/css/app-abc.css.br', `packed ${identity} ${css}`);
    };
    build({ identity: 'gAAA', action: 'a'.repeat(40), key: 'key-one', css: '.a{color:red}', chunkHash: '1111aaaa' });
    const first = JSON.parse(execFileSync(process.execPath, ['scripts/update-artifacts.mjs'], { env: { ...process.env, ARTIFACT_ROOT: root }, encoding: 'utf8' }));
    // Same source rebuilt: a fresh identity, action id, key and content-hashed chunk name.
    build({ identity: 'gBBB', action: 'b'.repeat(40), key: 'key-two', css: '.a{color:red}', chunkHash: '2222bbbb' });
    const rebuilt = JSON.parse(execFileSync(process.execPath, ['scripts/update-artifacts.mjs'], { env: { ...process.env, ARTIFACT_ROOT: root }, encoding: 'utf8' }));
    for (const name of SECTION_NAMES) assert.deepEqual(rebuilt.sections[name], first.sections[name], `unchanged rebuild keeps ${name}`);
    // Presentation-only CSS delta: only presentation changes.
    build({ identity: 'gCCC', action: 'c'.repeat(40), key: 'key-three', css: '.a{color:blue}', chunkHash: '3333cccc' });
    const changed = JSON.parse(execFileSync(process.execPath, ['scripts/update-artifacts.mjs'], { env: { ...process.env, ARTIFACT_ROOT: root }, encoding: 'utf8' }));
    assert.notDeepEqual(changed.sections.presentation, first.sections.presentation);
    for (const name of SECTION_NAMES.filter(item => item !== 'presentation')) assert.deepEqual(changed.sections[name], first.sections[name], `CSS delta keeps ${name}`);
    // A runtime source change is not presentation-only.
    write('lib/a.mjs', 'export const a=2;\n');
    const runtime = JSON.parse(execFileSync(process.execPath, ['scripts/update-artifacts.mjs'], { env: { ...process.env, ARTIFACT_ROOT: root }, encoding: 'utf8' }));
    assert.notDeepEqual(runtime.sections.authorization, first.sections.authorization);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('presentation source allowlist accepts CSS and non-runtime documents and refuses runtime paths', () => {
  for (const path of ['app/shell.css', 'addons/plan-board/public/board.css', 'docs/notes.md', 'tests/x.test.mjs', 'design/foo.md']) assert.equal(presentationSourcePath(path), true, path);
  for (const path of ['lib/a.mjs', 'app/page.tsx', 'scripts/install.sh', '../x.css', '']) assert.equal(presentationSourcePath(path), false, path);
  assert.equal(stableJson({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
});

test('a build is the published one only by its digest, the image held, its Plan board pin and a green check of its commit on main (#4495)', async () => {
  const asked = (of, more = {}) => ({ platform: 'linux/amd64', digest: of.targetDigest, imageId: digest('4'), pin: of.addonRef, fetch: of.fetch, remote: of.remote, ...more });
  const good = world();
  const found = await publishedBuild(asked(good));
  assert.deepEqual([found.ok, found.code, found.revision], [true, 'ok', commit('b')], found.reason);
  // Docker's containerd store names an image by its index, which is the digest itself.
  assert.equal((await publishedBuild(asked(good, { imageId: good.targetDigest }))).ok, true);
  for (const [why, input, code] of [
    ['another image held', asked(good, { imageId: digest('5') }), 'mismatched-pin'],
    ['another Plan board pinned', asked(good, { pin: `${ADDON}:main@${digest('5')}` }), 'mismatched-pin'],
    ['no digest', asked(good, { digest: 'main' }), 'missing-evidence'],
    ['an unknown platform', asked(good, { platform: '' }), 'wrong-platform'],
    ['a digest the registry does not have', asked(good, { digest: digest('6') }), null],
    ['no run of main published it', asked(world({ provenance: 'none' })), 'provenance-missing'],
    ['its check was red', asked(world({ provenance: 'check-red' })), 'provenance-missing'],
    ['GitHub does not answer', asked(good, { fetch: async () => { throw new Error('no network'); } }), null],
  ]) {
    const refused = await publishedBuild(input);
    assert.equal(refused.ok, false, why); assert.ok(refused.reason, why); if (code) assert.equal(refused.code, code, why);
  }
});
