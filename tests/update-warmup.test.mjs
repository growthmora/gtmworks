import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { SECTION_NAMES, decideUpdate } from '../lib/update-eligibility.mjs';
import { repository } from '../lib/repository.mjs';
import {
  activationCheck, advanceWarmup, beginWarmup, decideWarmup, headroomCheck, pairRouting,
  parseMarker, recoverRoute, retirementDecision, rollbackPlan, routeDigest, validateRouting,
} from '../lib/update-warmup.mjs';

// #3504: the host Updater's private warm-up and atomic paired rollback (spec #3498), exercised as bounded fixtures from
// the fixed seed 3504. Every material invariant has a passing control and a deliberately broken counterexample; a
// missing or unreadable fact holds, never passes.
const SEED = 3504;
const baseConf = readFileSync('scripts/install-nginx.conf', 'utf8');
const ownerBuild = 'gowner3504';
const candidateBuild = 'gcandidate3504';
const ownerImage = `sha256:${'1'.repeat(64)}`;
const candidateImage = `sha256:${'2'.repeat(64)}`;
const lastGoodDigest = `sha256:${'3'.repeat(64)}`;
const pairDigest = `sha256:${'4'.repeat(64)}`;
const owner = { release: `ghcr.io/${repository}:main@sha256:${'a'.repeat(64)}`, imageId: ownerImage, build: ownerBuild };
const candidate = { release: `ghcr.io/${repository}:main@sha256:${'b'.repeat(64)}`, imageId: candidateImage, build: candidateBuild };
const activationMarker = 'schema=1\ninstall=/srv/gtmworks\nhost=machine-3504\n';
const designationMarker = activationMarker;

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
const commit = letter => letter.repeat(40);
const digest = value => `sha256:${String(value).repeat(64).slice(0, 64)}`;
const sha256 = text => createHash('sha256').update(text).digest('hex');

function appManifest(planBoardImage) {
  const section = name => ({ name, value: `${name}-${token(name)}` });
  const sections = Object.fromEntries(SECTION_NAMES.map(name => [name, section(name)]));
  sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css') } };
  return {
    schema: 1, kind: 'app', runtime: { node: 'v22.14.0', platform: 'linux', arch: 'x64', os: sha256('os') },
    facts: { migrations: ['001.sql', '002.sql'], cutovers: [], schema: 'schema-1', addonContract: 'contract-1', version: null, planBoardImage },
    release: { planBoardImage, sandboxImage: `ghcr.io/${repository}-sandbox:main@${digest('9')}` },
    sections,
  };
}
function addonManifest() {
  const sections = Object.fromEntries(SECTION_NAMES.map(name => [name, { name, value: `addon-${name}-${token(name)}` }]));
  sections.presentation = { styles: { 'public/styles/base.css': sha256('board-css') } };
  return {
    schema: 1, kind: 'addon', runtime: { node: 'v22.14.0', platform: 'linux', arch: 'x64', os: sha256('os') },
    facts: { migrations: ['0001_boards.sql'], cutovers: [], schema: sha256('0001_boards.sql'), addonContract: 'contract-1', version: '0.10.0', planBoardImage: null },
    release: {}, sections,
  };
}

async function eligibleProof() {
  const repo = repository;
  const app = `ghcr.io/${repo}`;
  const addon = `ghcr.io/${repo}-plan-board`;
  const config = { Cmd: ['node', 'scripts/web-server.mjs'], Env: ['NODE_ENV=production'], WorkingDir: '/app', User: 'node' };
  const raw = new Map();
  const add = text => { const found = `sha256:${sha256(text)}`; raw.set(found, text); return found; };
  const addPlatform = configDigest => add(JSON.stringify({ schemaVersion: 2, config: { digest: configDigest }, layers: [] }));
  const targetRevision = commit('b');
  const currentRevision = commit('a');
  const addonIndex = {
    schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json',
    annotations: { 'org.opencontainers.image.revision': currentRevision, 'io.gtmworks.plan-board.tree': commit('d') },
    manifests: [
      { digest: addPlatform(digest('5')), platform: { os: 'linux', architecture: 'amd64' } },
      { digest: addPlatform(digest('7')), platform: { os: 'linux', architecture: 'arm64' } },
    ],
  };
  const addonText = JSON.stringify(addonIndex);
  const addonDigest = add(addonText);
  const addonRef = `${addon}:main@${addonDigest}`;
  const appIndex = {
    schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json',
    annotations: { 'org.opencontainers.image.revision': targetRevision, 'io.gtmworks.plan-board.image': addonRef },
    manifests: [
      { digest: addPlatform(digest('4')), platform: { os: 'linux', architecture: 'amd64' } },
      { digest: addPlatform(digest('8')), platform: { os: 'linux', architecture: 'arm64' } },
    ],
  };
  const appText = JSON.stringify(appIndex);
  const appDigest = add(appText);
  const currentIndex = {
    schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json',
    annotations: { 'org.opencontainers.image.revision': currentRevision, 'io.gtmworks.plan-board.image': addonRef },
    manifests: [
      { digest: addPlatform(digest('3')), platform: { os: 'linux', architecture: 'amd64' } },
      { digest: addPlatform(digest('0')), platform: { os: 'linux', architecture: 'arm64' } },
    ],
  };
  const currentText = JSON.stringify(currentIndex);
  const currentDigest = add(currentText);
  const fetchImpl = async url => {
    const text = String(url);
    if (text.includes('/token?')) return new Response(JSON.stringify({ token: 'fixture-token' }), { status: 200 });
    const manifest = /\/v2\/([^/]+\/[^/]+)\/manifests\/(.+)$/.exec(text);
    if (manifest) {
      const [, name, ref] = manifest;
      if (name === repo && ref === 'main') return new Response(appText, { status: 200 });
      if (name === repo && ref === currentDigest) return new Response(currentText, { status: 200 });
      if (name === `${repo}-plan-board` && ref === addonDigest) return new Response(addonText, { status: 200 });
      if (raw.has(ref)) return new Response(raw.get(ref), { status: 200 });
      return new Response('not found', { status: 404 });
    }
    if (text.includes('/actions/workflows/ci.yml/runs')) {
      const sha = new URL(text).searchParams.get('head_sha');
      if (![targetRevision, currentRevision].includes(sha)) return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
      return new Response(JSON.stringify({ workflow_runs: [{ id: sha === targetRevision ? 7 : 8, run_number: sha === targetRevision ? 7 : 8, head_sha: sha, event: 'push', head_branch: 'main', head_repository: { full_name: repo }, status: 'completed', conclusion: 'success' }] }), { status: 200 });
    }
    if (text.includes('/actions/runs/7/jobs') || text.includes('/actions/runs/8/jobs')) return new Response(JSON.stringify({ jobs: [{ id: 8, name: 'check', conclusion: 'success' }] }), { status: 200 });
    if (text.includes('/git/trees/')) return new Response(JSON.stringify({ sha: commit('d') }), { status: 200 });
    if (text.includes('/compare/')) return new Response(JSON.stringify({ status: 'ahead', files: [{ filename: 'app/shell.css', status: 'modified' }] }), { status: 200 });
    return new Response('not found', { status: 404 });
  };
  const currentArtifacts = appManifest(addonRef);
  const targetArtifacts = structuredClone(currentArtifacts);
  targetArtifacts.sections.presentation = { styles: { 'css/app.<hash>.css': sha256('css-target') } };
  const addonArtifacts = addonManifest();
  const targetAddonArtifacts = structuredClone(addonArtifacts);
  const input = {
    designation: { markerText: designationMarker, installDir: '/srv/gtmworks', machineId: 'machine-3504' },
    platform: 'linux/amd64', remote: { repository: repo, api: 'https://api.test', raw: 'https://raw.test', registry: 'https://registry.test', image: app },
    attempt: 12, generation: 4, fetch: fetchImpl,
    current: {
      release: `${app}:main@${currentDigest}`, composePin: addonRef, imageId: digest('3'),
      imageConfig: { osArch: 'linux/amd64', config },
      addonImageConfig: { osArch: 'linux/amd64', config: { Cmd: ['node', 'server.mjs'], WorkingDir: '/addon', User: 'node' } },
      artifacts: currentArtifacts, addonArtifacts,
      running: {
        web: { known: true, imageId: digest('3'), configImage: `${app}:main@${currentDigest}`, status: 'running', health: 'healthy' },
        worker: { known: true, imageId: digest('3'), configImage: `${app}:main@${currentDigest}`, status: 'running', health: '' },
        'plan-board': { known: true, imageId: digest('5'), configImage: addonRef, status: 'running', health: 'healthy' },
      },
    },
    target: {
      expectedDigest: appDigest, reference: 'main', tagChecked: true, imageId: digest('4'),
      imageConfig: { osArch: 'linux/amd64', config }, addonImageId: digest('5'),
      addonImageConfig: { osArch: 'linux/amd64', config: { Cmd: ['node', 'server.mjs'], WorkingDir: '/addon', User: 'node' } },
      artifacts: targetArtifacts, addonArtifacts: targetAddonArtifacts,
    },
  };
  const proof = await decideUpdate(input);
  assert.equal(proof.decision, 'eligible', proof.reason);
  const live = {
    proofId: proof.proof, platform: 'linux/amd64', tagDigest: appDigest, targetImageId: digest('4'),
    targetPin: addonRef, currentRelease: `${app}:main@${currentDigest}`, attempt: 12, generation: 4,
    running: input.current.running, currentImageId: digest('3'), ownerBuild,
    targetBuild: candidateBuild, currentArtifactsDigest: proof.current.artifactsDigest,
  };
  return { proof, live, input };
}

test('activation is bounded to the designated install and held until its private marker names this host (seed 3504)', () => {
  const designation = { markerText: designationMarker, installDir: '/srv/gtmworks', machineId: 'machine-3504' };
  const control = activationCheck({ designation, markerText: activationMarker, installDir: '/srv/gtmworks', machineId: 'machine-3504' });
  assert.equal(control.allowed, true, control.reason);
  assert.equal(control.code, 'activated');
  assert.deepEqual(parseMarker(activationMarker), { schema: '1', install: '/srv/gtmworks', host: 'machine-3504' });
  // The activation is held until the private marker is present; no web setting or header can turn it on.
  assert.equal(activationCheck({ designation, markerText: '', installDir: '/srv/gtmworks', machineId: 'machine-3504' }).code, 'activation-held');
  assert.equal(activationCheck({ designation: { markerText: '', installDir: '/srv/gtmworks', machineId: 'machine-3504' }, markerText: activationMarker, installDir: '/srv/gtmworks', machineId: 'machine-3504' }).code, 'not-designated');
  const otherDesignation = { markerText: 'schema=1\ninstall=/srv/other\nhost=machine-3504\n', installDir: '/srv/other', machineId: 'machine-3504' };
  assert.equal(activationCheck({ designation: otherDesignation, markerText: activationMarker, installDir: '/srv/other', machineId: 'machine-3504' }).code, 'activation-mismatch');
  const otherHostDesignation = { markerText: 'schema=1\ninstall=/srv/gtmworks\nhost=other-host\n', installDir: '/srv/gtmworks', machineId: 'other-host' };
  assert.equal(activationCheck({ designation: otherHostDesignation, markerText: activationMarker, installDir: '/srv/gtmworks', machineId: 'other-host' }).code, 'activation-host-mismatch');
  const spoofed = activationCheck({ designation: otherDesignation, markerText: activationMarker, installDir: '/srv/other', machineId: 'machine-3504', headers: { 'x-gtmworks-warm-switch': 'yes', 'x-forwarded-host': '/srv/gtmworks' } });
  assert.equal(spoofed.allowed, false);
  assert.equal(spoofed.code, 'activation-mismatch');
});

test('headroom admits one candidate only with resources and without a third version or retained clients', () => {
  const good = { availableMemMb: 2048, availableDiskMb: 4096, runningAppContainers: 1, candidateExists: false, retainedClients: 0 };
  assert.equal(headroomCheck(good).ok, true);
  assert.equal(headroomCheck({ ...good, availableMemMb: 256 }).code, 'headroom-unavailable');
  assert.equal(headroomCheck({ ...good, availableDiskMb: 512 }).code, 'headroom-unavailable');
  assert.equal(headroomCheck({ ...good, availableMemMb: null }).code, 'headroom-unknown');
  assert.equal(headroomCheck({ ...good, candidateExists: true }).code, 'third-version-blocked');
  assert.equal(headroomCheck({ ...good, runningAppContainers: 2 }).code, 'third-version-blocked');
  assert.equal(headroomCheck({ ...good, retainedClients: 2 }).code, 'retained-clients-blocked');
  assert.equal(headroomCheck({ ...good, minMemMb: 300, availableMemMb: 299 }).ok, false);
  assert.equal(headroomCheck({ ...good, minMemMb: 300, availableMemMb: 300 }).ok, true);
});

test('routing is a coherent pair: page parts follow the build, owner keeps the stateful routes, and validation catches mixed or partial routes', () => {
  const config = pairRouting(baseConf, { page: 'gtmworks-install-warm', owner: 'web', builds: { [ownerBuild]: 'web', [candidateBuild]: 'gtmworks-install-warm' } });
  assert.match(config, new RegExp(`map \\$pair_identity \\$pair_page \\{[\\s\\S]*"${ownerBuild}" web:3000;`));
  assert.match(config, new RegExp(`"${candidateBuild}" gtmworks-install-warm:3000;`));
  assert.match(config, /upstream pair_page \{ server gtmworks-install-warm:3000 max_fails=1 fail_timeout=10s; server web:3000 backup; \}/);
  assert.match(config, /if \(\$pair_page = refused\) \{ return 421; \}/);
  assert.match(config, /location \/api\/ \{ set \$web web:3000; proxy_pass http:\/\/\$web; \}/);
  assert.match(config, /proxy_next_upstream error timeout http_502 http_503 http_504;/);
  assert.doesNotMatch(config, /non_idempotent/);
  assert.ok(baseConf.includes('location ~ ^/c/[a-z0-9-]+/(hermes|plan/addon)(/|$) {'));
  const valid = validateRouting({ configured: config, base: baseConf, owner: 'web', candidate: 'gtmworks-install-warm', ownerBuild, candidateBuild });
  assert.equal(valid.ok, true, valid.reason);
  assert.equal(valid.digest, routeDigest(config));
  // Deliberately broken combinations, each caught for its own reason.
  const cases = [
    ['missing-candidate-build', config.replace(`"${candidateBuild}" gtmworks-install-warm:3000;`, `"${candidateBuild}" web:3000;`)],
    ['missing-owner-build', config.replace(`"${ownerBuild}" web:3000;`, `"${ownerBuild}" gtmworks-install-warm:3000;`)],
    ['missing-failover', config.replace('upstream pair_page { server gtmworks-install-warm:3000 max_fails=1 fail_timeout=10s; server web:3000 backup; }', 'upstream pair_page { server gtmworks-install-warm:3000 max_fails=1 fail_timeout=10s; }')],
    ['fail-open', config.replace('default refused;', 'default gtmworks-install-warm:3000;')],
    ['unsafe-resend', config.replace('http_504;', 'http_504 non_idempotent;')],
    ['owner-routes-changed', config.replace('location /api/ { set $web web:3000; proxy_pass http://$web; }', 'location /api/ { set $web gtmworks-install-warm:3000; proxy_pass http://$web; }')],
    ['owner-routes-changed', config.replace('proxy_buffering off;', 'proxy_buffering on;')],
    ['duplicate-route', `${config}\nupstream pair_page { server web:3000; }`],
    ['missing-route', ''],
  ];
  for (const [code, broken] of cases) {
    const result = validateRouting({ configured: broken, base: baseConf, owner: 'web', candidate: 'gtmworks-install-warm', ownerBuild, candidateBuild });
    assert.equal(result.ok, false, `${code} passed`);
    assert.equal(result.code, code, `${code}: ${result.reason}`);
  }
  assert.equal(validateRouting({ configured: config, base: baseConf, owner: 'web', candidate: 'gtmworks-install-warm', ownerBuild: candidateBuild, candidateBuild }).code, 'mixed-pair');
  assert.equal(validateRouting({ configured: config, base: 'server { listen 8080; }', owner: 'web', candidate: 'gtmworks-install-warm', ownerBuild, candidateBuild }).code, 'invalid-base-routing');
  assert.equal(validateRouting({ configured: config, base: baseConf, owner: 'web', candidate: 'bad/name', ownerBuild, candidateBuild }).code, 'invalid-candidate');
  assert.equal(validateRouting({ configured: config, base: baseConf, owner: 'other', candidate: 'gtmworks-install-warm', ownerBuild, candidateBuild }).code, 'owner-changed');
});

test('the journal moves only through validated switch steps and rejects stale callbacks and wrong digests', () => {
  const start = beginWarmup({ attempt: 12, generation: 4, owner, candidate, lastGoodDigest, pairDigest });
  assert.equal(start.ok, true, start.reason);
  assert.equal(start.state.phase, 'preparing');
  const committed = advanceWarmup({ state: start.state, event: 'commit-intent', observedDigest: lastGoodDigest });
  assert.equal(committed.ok, false);
  assert.equal(committed.code, 'missing-route');
  const committing = advanceWarmup({ state: start.state, event: 'commit-intent', observedDigest: pairDigest });
  assert.equal(committing.ok, true, committing.reason);
  assert.equal(committing.state.phase, 'committing');
  assert.equal(advanceWarmup({ state: committing.state, event: 'reload', observedDigest: pairDigest, reloaded: false }).code, 'reload-failed');
  const verifying = advanceWarmup({ state: committing.state, event: 'reload', observedDigest: pairDigest, reloaded: true });
  assert.equal(verifying.ok, true);
  assert.equal(verifying.state.phase, 'verifying');
  assert.equal(advanceWarmup({ state: verifying.state, event: 'verified', observedDigest: pairDigest, verified: false }).code, 'verification-failed');
  assert.equal(advanceWarmup({ state: verifying.state, event: 'verified', observedDigest: lastGoodDigest, verified: true }).code, 'verification-failed');
  const active = advanceWarmup({ state: verifying.state, event: 'verified', observedDigest: pairDigest, verified: true });
  assert.equal(active.ok, true);
  assert.equal(active.state.phase, 'active');
  // A stale callback changes nothing, and a second version waits until the active pair is closed.
  assert.equal(advanceWarmup({ state: active.state, event: 'fail', attempt: 13, observedDigest: pairDigest }).code, 'stale-callback');
  assert.equal(advanceWarmup({ state: active.state, event: 'fail', generation: 5, observedDigest: pairDigest }).code, 'stale-callback');
  assert.equal(beginWarmup({ state: active.state, attempt: 13, generation: 4, owner, candidate, lastGoodDigest, pairDigest }).code, 'pair-active');
  assert.equal(beginWarmup({ attempt: 12, generation: 4, owner, candidate: { ...owner }, lastGoodDigest, pairDigest }).code, 'not-a-new-pair');
  const rolling = advanceWarmup({ state: active.state, event: 'fail', observedDigest: pairDigest });
  assert.equal(rolling.ok, true);
  assert.equal(rolling.state.phase, 'rolling-back');
  assert.equal(advanceWarmup({ state: rolling.state, event: 'restored', verified: false }).code, 'rollback-unverified');
  const rolled = advanceWarmup({ state: rolling.state, event: 'restored', verified: true });
  assert.equal(rolled.ok, true);
  assert.equal(rolled.state.phase, 'rolled-back');
  assert.equal(advanceWarmup({ state: active.state, event: 'verified' }).code, 'invalid-transition');
});

test('crash recovery and rollback restore verified last-good, preserving acknowledged writes and backups without rewind', () => {
  const phaseOf = phase => ({ schema: 1, phase, pairDigest, lastGoodDigest, candidate: { ...candidate, retained: false } });
  assert.equal(recoverRoute({ state: null }).action, 'none');
  assert.equal(recoverRoute({ state: phaseOf('preparing') }).action, 'discard-candidate');
  assert.equal(recoverRoute({ state: phaseOf('committing'), observedDigest: pairDigest, candidateRunning: true }).code, 'crash-around-commit');
  assert.equal(recoverRoute({ state: phaseOf('verifying'), observedDigest: pairDigest, candidateRunning: true }).action, 'restore-last-good');
  assert.equal(recoverRoute({ state: phaseOf('rolling-back'), observedDigest: lastGoodDigest }).code, 'unfinished-recovery');
  assert.equal(recoverRoute({ state: phaseOf('active'), observedDigest: pairDigest, candidateRunning: true }).action, 'keep-active');
  assert.equal(recoverRoute({ state: phaseOf('active'), observedDigest: lastGoodDigest, candidateRunning: true }).code, 'active-pair-unhealthy');
  assert.equal(recoverRoute({ state: phaseOf('active'), observedDigest: pairDigest, candidateRunning: false }).action, 'restore-last-good');
  assert.equal(recoverRoute({ state: phaseOf('rolled-back'), candidateRunning: true, retainedClients: 2 }).action, 'keep-candidate');
  assert.equal(recoverRoute({ state: phaseOf('rolled-back'), candidateRunning: true, retainedClients: 0 }).action, 'retire-candidate');
  assert.equal(recoverRoute({ state: { schema: 1, phase: 'mystery' } }).action, 'restore-last-good');
  for (const phase of ['preparing', 'committing', 'verifying', 'active']) {
    const plan = rollbackPlan({ phase, acknowledgedOnCandidate: true, backup: 'backups/archive.tgz' });
    assert.equal(plan.rewind, false, phase);
    assert.ok(plan.actions.includes('route-last-good'), phase);
    assert.ok(plan.actions.includes('verify-owner'), phase);
    assert.ok(plan.actions.includes('keep-backup'), phase);
    assert.equal(plan.backup, 'backups/archive.tgz');
    assert.equal(plan.acknowledgedWriteKept, true);
    assert.ok(!plan.actions.some(action => /restore|rewind|drain/.test(action)), phase);
  }
});

test('retirement is never timer-only and third versions wait for retained clients or Engine work to clear', () => {
  assert.equal(retirementDecision({ retainedClients: 1, engineWorking: false, ownerConnections: 0, ageMs: 10 ** 9 }).code, 'retained-clients');
  assert.equal(retirementDecision({ retainedClients: 0, engineWorking: false, ownerConnections: 1 }).code, 'owner-clients');
  assert.equal(retirementDecision({ retainedClients: 0, engineWorking: true, ownerConnections: 0 }).code, 'engine-busy');
  assert.equal(retirementDecision({ retainedClients: null, engineWorking: false, ownerConnections: 0 }).code, 'connections-unknown');
  const safe = retirementDecision({ retainedClients: 0, engineWorking: false, ownerConnections: 0, ageMs: 10 ** 9 });
  assert.equal(safe.ok, true);
  assert.equal(safe.timerOnly, false);
});

test('the warm-up decision rechecks activation, eligibility, live generation, artifacts and headroom under the lock', async () => {
  const { proof, live } = await eligibleProof();
  const activation = { allowed: true, code: 'activated' };
  const goodHeadroom = { availableMemMb: 2048, availableDiskMb: 4096, runningAppContainers: 1, candidateExists: false, retainedClients: 0, minMemMb: 512, minDiskMb: 1024 };
  const warmed = decideWarmup({ activation, eligibility: proof, live, headroom: goodHeadroom });
  assert.equal(warmed.decision, 'warm', warmed.reason);
  assert.equal(warmed.target.build, candidateBuild);
  assert.equal(warmed.owner.build, ownerBuild);
  // Deliberately broken controls each hold without warming.
  assert.equal(decideWarmup({ activation: { allowed: false, code: 'activation-held' }, eligibility: proof, live, headroom: goodHeadroom }).code, 'activation-held');
  assert.equal(decideWarmup({ activation, eligibility: { ...proof, decision: 'hold', eligible: false }, live, headroom: goodHeadroom }).code, proof.code);
  assert.equal(decideWarmup({ activation, eligibility: proof, live: { ...live, tagDigest: digest('9'), tagRevision: commit('e') }, headroom: goodHeadroom }).code, 'superseded-proof');
  assert.equal(decideWarmup({ activation, eligibility: proof, live: { ...live, attempt: 13 }, headroom: goodHeadroom }).code, 'stale-callback');
  assert.equal(decideWarmup({ activation, eligibility: proof, live: { ...live, generation: 5 }, headroom: goodHeadroom }).code, 'stale-callback');
  assert.equal(decideWarmup({ activation, eligibility: proof, live: { ...live, targetPin: digest('f') }, headroom: goodHeadroom }).code, 'mismatched-pin');
  assert.equal(decideWarmup({ activation, eligibility: proof, live: { ...live, currentArtifactsDigest: digest('0') }, headroom: goodHeadroom }).code, 'current-artifacts-changed');
  assert.equal(decideWarmup({ activation, eligibility: proof, live, headroom: { ...goodHeadroom, availableMemMb: 10 } }).code, 'headroom-unavailable');
  assert.equal(decideWarmup({ activation, eligibility: proof, live, headroom: { ...goodHeadroom, runningAppContainers: 2 } }).code, 'third-version-blocked');
  assert.equal(decideWarmup({ activation, eligibility: proof, live, state: { phase: 'active' }, headroom: goodHeadroom }).code, 'pair-active');
  assert.equal(decideWarmup({ activation, eligibility: proof, live, state: { phase: 'committing' }, headroom: goodHeadroom }).code, 'unfinished-recovery');
  assert.equal(decideWarmup({ activation, eligibility: proof, live, state: { phase: 'rolled-back', candidate: { retained: true } }, headroom: goodHeadroom }).code, 'retained-clients-blocked');
  // After a rollback with no client holding the candidate, safe progress is allowed again.
  assert.equal(decideWarmup({ activation, eligibility: proof, live, state: { phase: 'rolled-back', candidate: { retained: false } }, headroom: goodHeadroom }).decision, 'warm');
});

test('the warm-up CLI answers JSON errors and never leaks a secret', () => {
  const run = spawnSync(process.execPath, ['scripts/update-warmup.mjs', 'decision'], { input: '{}', encoding: 'utf8' });
  const result = JSON.parse(run.stdout);
  assert.equal(result.decision, 'hold');
  assert.equal(result.code, 'activation-held');
  assert.equal(JSON.stringify(result).includes('fixture-token'), false);
  const route = spawnSync(process.execPath, ['scripts/update-warmup.mjs', 'route'], { input: '{}', encoding: 'utf8' });
  assert.equal(route.status, 3);
});
