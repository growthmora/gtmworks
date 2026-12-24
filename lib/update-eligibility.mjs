import { createHash } from 'node:crypto';

// #3503: the host Updater's auditable decision for the designated automatic main install. It resolves the exact
// published main app and the Plan board Add-on it pins from successful main CI provenance, validates the running pair
// including the worker, and proves the whole running-to-target delta and its rollback are presentation-only. No
// promotion happens here: the decision and its proof are evidence the updater can hold on or pass to an update.
// The decision reads only host-side facts and the published registry/GitHub records. No HTTP header or client-supplied
// scope is ever consulted (the `headers` property, when present, is ignored by construction).

const SCHEMA = 1;
const PLATFORMS = Object.freeze(['linux/amd64', 'linux/arm64']);
export const SECTION_NAMES = Object.freeze([
  'base-runtime',
  'dependencies',
  'startup',
  'build-outputs',
  'server-components-actions',
  'clients',
  'presentation',
  'authorization',
  'protocol',
  'jobs',
  'streams',
  'engine',
  'worker',
  'data',
  'addon',
]);
const PRESENTATION_SECTION = 'presentation';
const SECTION_REASON = Object.freeze({
  'base-runtime': ['base-runtime-changed', 'the base image or runtime changed'],
  dependencies: ['dependencies-changed', 'the dependencies changed'],
  startup: ['startup-changed', 'the startup command or entry files changed'],
  'build-outputs': ['build-output-changed', 'the build outputs changed'],
  'server-components-actions': ['server-changed', 'the server components or Server Actions changed'],
  clients: ['client-changed', 'the browser clients changed'],
  authorization: ['authorization-changed', 'authorization or access rules changed'],
  protocol: ['protocol-changed', 'the API or Add-on protocol changed'],
  jobs: ['jobs-changed', 'a job or timer changed'],
  streams: ['streams-changed', 'a stream or live connection changed'],
  engine: ['engine-changed', 'the Engine template, plugin or contract changed'],
  worker: ['worker-changed', 'the worker changed'],
  data: ['data-changed', 'the data, migration or schema contract changed'],
  addon: ['addon-contract-changed', 'the Plan board Add-on contract changed'],
});
const COMMIT = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const IMAGE_REF = /^([a-z0-9][a-z0-9._-]*(?::\d+)?(?:\/[a-z0-9._-]+)+):([\w.-]+)@(sha256:[0-9a-f]{64})$/;
const MAIN_RELEASE = /^([a-z0-9][a-z0-9._-]*(?::\d+)?(?:\/[a-z0-9._-]+)+):main@(sha256:[0-9a-f]{64})$/;

/** A stable JSON string, keys sorted, so a digest names the same evidence however it was written. */
export function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}
const sha256 = value => createHash('sha256').update(typeof value === 'string' ? value : Buffer.from(value)).digest('hex');
const digestOf = value => `sha256:${sha256(stableJson(value))}`;
const isCommit = value => typeof value === 'string' && COMMIT.test(value);
const isDigest = value => typeof value === 'string' && DIGEST.test(value);
const isPlatform = value => PLATFORMS.includes(value);
const platformOfRuntime = runtime => runtime?.arch === 'x64' ? 'linux/amd64' : runtime?.arch === 'arm64' ? 'linux/arm64' : null;

class DecisionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const refuse = (code, message) => { throw new DecisionError(code, message); };

/** The host's designation marker, as the updater reads it from the install owner's private state folder. It is never a
 * web setting, an environment variable passed by a client, or a header: only this file on the host names the install. */
function parseDesignationMarker(text) {
  const fields = {};
  if (typeof text !== 'string') return fields;
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-z_]+)=(.*)$/.exec(line);
    if (match) fields[match[1]] = match[2];
  }
  return fields;
}

/** Whether this host-side install is the designated automatic main install. Unknown or another install is denied. */
export function designationCheck({ markerText, marker, installDir, machineId } = {}) {
  const fields = marker && typeof marker === 'object' ? marker : parseDesignationMarker(markerText);
  if (!fields || !fields.schema || fields.schema !== '1') {
    return { designated: false, code: 'not-designated', reason: 'this host has no valid designated main install marker' };
  }
  if (!installDir || !fields.install || fields.install !== installDir) {
    return { designated: false, code: 'designation-mismatch', reason: 'the designation names another install folder' };
  }
  if (!machineId || !fields.host || fields.host !== machineId) {
    return { designated: false, code: 'designation-host-mismatch', reason: 'the designation names another host' };
  }
  return { designated: true, code: 'designated', identity: digestOf({ install: fields.install, host: fields.host }) };
}

function registryPath(imageName) {
  const parts = String(imageName || '').split('/');
  return parts.length > 1 ? parts.slice(1).join('/') : parts.join('/');
}

function parseImageRef(ref) {
  const match = IMAGE_REF.exec(String(ref || '').trim());
  if (!match) return null;
  return { ref: match[0], name: match[1], tag: match[2], digest: match[3] };
}

function parseMainRelease(ref) {
  const match = MAIN_RELEASE.exec(String(ref || '').trim());
  if (!match) return null;
  return { ref: match[0], name: match[1], digest: match[2] };
}

function registryClient(fetchImpl, remote) {
  const tokens = new Map();
  const registry = String(remote.registry || '').replace(/\/+$/, '');
  const tokenFor = async imageName => {
    const repo = registryPath(imageName);
    if (tokens.has(repo)) return tokens.get(repo);
    const url = `${registry}/token?scope=repository:${repo}:pull&service=ghcr.io`;
    const response = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) refuse('registry-refused', `the registry refused a pull token for ${repo} (HTTP ${response.status})`);
    const body = await response.json();
    const token = body?.token;
    if (typeof token !== 'string' || !token) refuse('registry-refused', `the registry gave no pull token for ${repo}`);
    tokens.set(repo, token);
    return token;
  };
  const manifest = async (imageName, reference, what) => {
    const token = await tokenFor(imageName);
    const url = `${registry}/v2/${registryPath(imageName)}/manifests/${reference}`;
    const response = await fetchImpl(url, {
      headers: {
        accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json',
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) refuse('missing-evidence', `${what} cannot be read from the registry (HTTP ${response.status})`);
    const raw = await response.text();
    let json;
    try { json = JSON.parse(raw); } catch { refuse('missing-evidence', `${what} is not valid JSON`); }
    return { raw, json, digest: `sha256:${sha256(raw)}` };
  };
  return { manifest };
}

async function resolveIndex({ client, imageName, reference, expectedDigest, what }) {
  const found = await client.manifest(imageName, reference, what);
  if (isDigest(reference) && found.digest !== reference) refuse('moved-reference', `${what} does not match the digest it was named by`);
  if (expectedDigest && found.digest !== expectedDigest) refuse('moved-reference', `${what} moved away from ${expectedDigest}`);
  if (!Array.isArray(found.json?.manifests)) refuse('missing-evidence', `${what} is not a multi-platform image index`);
  return found;
}

async function resolvePlatform({ client, imageName, index, platform, what }) {
  const [os, architecture] = String(platform || '').split('/');
  const matches = index.json.manifests.filter(item => item?.platform?.os === os && item?.platform?.architecture === architecture);
  if (matches.length !== 1) refuse('wrong-platform', `${what} does not hold exactly one ${platform} image`);
  const digest = matches[0].digest;
  if (!isDigest(digest)) refuse('missing-evidence', `${what} names no ${platform} digest`);
  const manifest = await client.manifest(imageName, digest, `${what} ${platform} image`);
  if (manifest.digest !== digest) refuse('moved-reference', `${what} ${platform} manifest does not match its digest`);
  const configDigest = manifest.json?.config?.digest;
  if (!isDigest(configDigest)) refuse('missing-evidence', `${what} ${platform} image records no config digest`);
  return { platform, manifestDigest: digest, configDigest };
}

async function verifyProvenance({ fetchImpl, remote, sha }) {
  if (!isCommit(sha)) refuse('missing-evidence', 'the published image records no commit');
  const api = String(remote.api || '').replace(/\/+$/, '');
  const repo = remote.repository;
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const url = `${api}/repos/${repo}/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${sha}&per_page=100&page=${page}`;
    const response = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) refuse('provenance-missing', `the CI runs for ${sha} cannot be read (HTTP ${response.status})`);
    const body = await response.json();
    const list = Array.isArray(body?.workflow_runs) ? body.workflow_runs : null;
    if (!list) refuse('provenance-missing', `the CI runs for ${sha} are unreadable`);
    runs.push(...list);
    if (list.length < 100) break;
  }
  const successful = runs.filter(run =>
    run?.head_sha === sha && run?.event === 'push' && run?.head_branch === 'main'
    && run?.head_repository?.full_name === repo && run?.status === 'completed' && run?.conclusion === 'success')
    .sort((a, b) => (b.run_number ?? b.id ?? 0) - (a.run_number ?? a.id ?? 0));
  if (!successful.length) refuse('provenance-missing', `no successful main CI run published ${sha}`);
  for (const run of successful) {
    const jobs = [];
    for (let page = 1; page <= 10; page++) {
      const url = `${api}/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100&page=${page}`;
      const response = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) refuse('provenance-missing', `the CI jobs of run ${run.id} cannot be read (HTTP ${response.status})`);
      const body = await response.json();
      const list = Array.isArray(body?.jobs) ? body.jobs : null;
      if (!list) refuse('provenance-missing', `the CI jobs of run ${run.id} are unreadable`);
      jobs.push(...list);
      if (list.length < 100) break;
    }
    const checks = jobs.filter(job => job?.name === 'check');
    if (checks.length === 1 && checks[0].conclusion === 'success') {
      return { runId: run.id, runNumber: run.run_number ?? null, attempt: run.run_attempt ?? null, jobId: checks[0].id ?? null, headSha: sha, event: 'push', branch: 'main', repository: repo, conclusion: 'success' };
    }
  }
  refuse('provenance-missing', `no successful required check for ${sha} on a push to main`);
}

async function verifyAddonReuse({ fetchImpl, remote, addon, targetRevision }) {
  const api = String(remote.api || '').replace(/\/+$/, '');
  const repo = remote.repository;
  const treeAt = async ref => {
    const url = `${api}/repos/${repo}/git/trees/${ref}:addons/plan-board`;
    const response = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) refuse('missing-evidence', `the addons/plan-board tree at ${ref} cannot be read (HTTP ${response.status})`);
    const body = await response.json();
    if (!isCommit(body?.sha)) refuse('missing-evidence', `the addons/plan-board tree at ${ref} has no git tree id`);
    return body.sha;
  };
  const targetTree = await treeAt(targetRevision);
  const addonTree = await treeAt(addon.revision);
  if (addon.tree !== targetTree || addonTree !== addon.tree) {
    refuse('addon-reuse-unproven', `the pinned Add-on ${addon.ref} was built from another addons/plan-board tree`);
  }
  if (addon.revision !== targetRevision) {
    const url = `${api}/repos/${repo}/compare/${addon.revision}...${targetRevision}`;
    const response = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) refuse('addon-reuse-unproven', `the Add-on commit ${addon.revision} cannot be compared with ${targetRevision} (HTTP ${response.status})`);
    const body = await response.json();
    if (body?.status !== 'ahead' && body?.status !== 'identical') {
      refuse('addon-reuse-unproven', `the pinned Add-on commit ${addon.revision} is not an ancestor of ${targetRevision}`);
    }
  }
  return { revision: addon.revision, targetRevision, tree: addon.tree, unchangedReuse: addon.revision !== targetRevision, targetTree, addonTree };
}

async function verifySourceDelta({ fetchImpl, remote, currentRevision, targetRevision }) {
  if (currentRevision === targetRevision) return { status: 'identical', changed: [] };
  const api = String(remote.api || '').replace(/\/+$/, '');
  const repo = remote.repository;
  const url = `${api}/repos/${repo}/compare/${currentRevision}...${targetRevision}`;
  const response = await fetchImpl(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) refuse('missing-evidence', `the source delta ${currentRevision}...${targetRevision} cannot be read (HTTP ${response.status})`);
  const body = await response.json();
  if (body?.status !== 'ahead' && body?.status !== 'identical') refuse('superseded-proof', `${targetRevision} is not newer than the running ${currentRevision}`);
  const files = Array.isArray(body?.files) ? body.files : null;
  if (!files) refuse('missing-evidence', 'the source delta names no changed files');
  if (files.length >= 300) refuse('missing-evidence', 'the source delta is too large to prove from one compare response');
  const changed = files.map(file => ({ path: String(file?.filename ?? ''), status: String(file?.status ?? '') })).filter(file => file.path);
  if (changed.length !== files.length) refuse('missing-evidence', 'the source delta holds an entry without a path');
  return { status: body.status, changed };
}

/** Paths a presentation-only update may change in source. The built artifacts are the primary proof; this is the
 * supporting source delta. Unknown paths hold. */
export function presentationSourcePath(path) {
  if (typeof path !== 'string' || !path || path.includes('..')) return false;
  if (/\.css$/.test(path)) return true;
  if (/^(docs\/|tests\/|design[^/]*\/|\.github\/)/.test(path)) return true;
  if (/\.(md|mdx)$/.test(path)) return true;
  return ['LICENSE', 'THIRD_PARTY_NOTICES.md'].includes(path);
}

function normalizeImageConfig(image) {
  if (!image || typeof image !== 'object') return null;
  const config = image.config && typeof image.config === 'object' ? image.config : image;
  const fields = ['User', 'WorkingDir', 'Entrypoint', 'Cmd', 'Env', 'ExposedPorts', 'Healthcheck', 'StopSignal', 'Shell', 'Labels'];
  const normalized = {};
  for (const field of fields) if (config[field] !== undefined) normalized[field] = config[field];
  if (Array.isArray(normalized.Env)) normalized.Env = [...normalized.Env].sort();
  return { osArch: image.osArch ?? image.platform ?? null, config: normalized };
}

function artifactSections(artifacts) {
  if (!artifacts || artifacts.schema !== SCHEMA || !artifacts.sections || typeof artifacts.sections !== 'object') return null;
  const sections = {};
  for (const name of SECTION_NAMES) {
    const value = artifacts.sections[name];
    if (value === undefined || value === null || typeof value !== 'object') return null;
    sections[name] = digestOf(value);
  }
  return sections;
}

function artifactFacts(artifacts) {
  const facts = artifacts?.facts;
  if (!facts || typeof facts !== 'object') return null;
  return facts;
}

function dataReason(currentArtifacts, targetArtifacts) {
  const current = artifactFacts(currentArtifacts);
  const target = artifactFacts(targetArtifacts);
  if (!current || !target) return ['missing-evidence', 'the artifacts do not state their data contract'];
  const before = new Set(Array.isArray(current.migrations) ? current.migrations : []);
  const after = new Set(Array.isArray(target.migrations) ? target.migrations : []);
  const added = [...after].filter(name => !before.has(name));
  const removed = [...before].filter(name => !after.has(name));
  const changedMigrations = [...added, ...removed];
  if (changedMigrations.some(name => /_cutover\.sql$/.test(name))) return ['cutover-changed', 'a migration cutover changed'];
  if (changedMigrations.length) return ['migration-changed', 'a migration changed'];
  if (current.schema !== target.schema) return ['schema-changed', 'the database schema changed'];
  return ['data-changed', 'the data contract changed'];
}

function compareSections(kind, currentArtifacts, targetArtifacts) {
  const before = artifactSections(currentArtifacts);
  const after = artifactSections(targetArtifacts);
  if (!before) return { missing: true, reason: `the running ${kind} artifact manifest lacks a required section` };
  if (!after) return { missing: true, reason: `the target ${kind} artifact manifest lacks a required section` };
  const differences = [];
  for (const name of SECTION_NAMES) {
    if (before[name] === after[name]) continue;
    if (name === PRESENTATION_SECTION) { differences.push({ section: name, presentation: true }); continue; }
    let [code, reason] = SECTION_REASON[name] || ['unknown-change', `the ${name} section changed`];
    if (name === 'data') [code, reason] = dataReason(currentArtifacts, targetArtifacts);
    if (name === 'addon') {
      const currentFacts = artifactFacts(currentArtifacts);
      const targetFacts = artifactFacts(targetArtifacts);
      if (currentFacts?.addonContract && targetFacts?.addonContract && currentFacts.addonContract !== targetFacts.addonContract) {
        code = 'addon-contract-changed'; reason = 'the Plan board Add-on contract changed';
      }
    }
    differences.push({ section: name, code, reason });
  }
  return { missing: false, differences };
}

function checkRunning(running, expected) {
  if (!running || typeof running !== 'object') return { ok: false, code: 'unknown-running-state', reason: 'the running components could not be read' };
  for (const service of ['web', 'worker', 'plan-board']) {
    const one = running[service];
    if (!one || one.known === false || !one.imageId || !isDigest(one.imageId)) {
      return { ok: false, code: 'unknown-running-state', reason: `the running ${service} component is unknown` };
    }
    if (one.status !== 'running') return { ok: false, code: 'unknown-running-state', reason: `the running ${service} component is not running` };
    if (one.health && one.health !== 'healthy') return { ok: false, code: 'unknown-running-state', reason: `the running ${service} component is not healthy` };
  }
  const wantApp = expected.appConfigDigest;
  const wantAddon = expected.addonConfigDigest;
  for (const service of ['web', 'worker']) {
    if (running[service].imageId !== wantApp) return { ok: false, code: 'unknown-running-state', reason: `the running ${service} image is not the recorded pair's app` };
    if (running[service].configImage && expected.release && running[service].configImage !== expected.release) {
      return { ok: false, code: 'mismatched-pin', reason: `the running ${service} names another image reference` };
    }
  }
  if (running['plan-board'].imageId !== wantAddon) return { ok: false, code: 'unknown-running-state', reason: 'the running Plan board is not the recorded pair\'s Add-on' };
  if (running['plan-board'].configImage && expected.addonRef && running['plan-board'].configImage !== expected.addonRef) {
    return { ok: false, code: 'mismatched-pin', reason: 'the running Plan board names another image reference' };
  }
  return { ok: true };
}

function decisionIdentity(result) {
  return {
    schema: result.schema,
    decision: result.decision,
    code: result.code,
    reason: result.reason,
    platform: result.platform,
    attempt: result.attempt ?? null,
    generation: result.generation ?? null,
    target: {
      ref: result.target?.ref ?? null,
      tagChecked: result.target?.tagChecked !== false,
      indexDigest: result.target?.indexDigest ?? null,
      revision: result.target?.revision ?? null,
      configDigest: result.target?.configDigest ?? null,
      addonRef: result.target?.addon?.ref ?? null,
      addonIndexDigest: result.target?.addon?.indexDigest ?? null,
      addonRevision: result.target?.addon?.revision ?? null,
      addonConfigDigest: result.target?.addon?.configDigest ?? null,
    },
    current: {
      release: result.current?.release ?? null,
      revision: result.current?.revision ?? null,
      appConfigDigest: result.current?.appConfigDigest ?? null,
      addonRef: result.current?.addonRef ?? null,
      addonConfigDigest: result.current?.addonConfigDigest ?? null,
      artifactsDigest: result.current?.artifactsDigest ?? null,
    },
  };
}

function makeResult({ decision, code, reason, platform, target, current, checks, observations, attempt, generation }) {
  const result = {
    schema: SCHEMA,
    decision,
    eligible: decision === 'eligible',
    code,
    reason,
    platform: platform ?? null,
    attempt: attempt ?? null,
    generation: generation ?? null,
    target: target ?? null,
    current: current ?? null,
    targetRef: target?.ref ?? null,
    addonRef: target?.addon?.ref ?? null,
    revision: target?.revision ?? null,
    checks,
    observations,
  };
  result.proof = digestOf(decisionIdentity(result));
  return result;
}

async function resolveApp({ fetchImpl, remote, platform, reference, expectedDigest, what }) {
  const client = registryClient(fetchImpl, remote);
  const imageName = remote.image;
  const index = await resolveIndex({ client, imageName, reference, expectedDigest, what });
  const revision = index.json?.annotations?.['org.opencontainers.image.revision'];
  if (!isCommit(revision)) refuse('missing-evidence', `${what} records no commit revision`);
  const addonRaw = index.json?.annotations?.['io.gtmworks.plan-board.image'];
  const addonRef = parseImageRef(addonRaw);
  if (!addonRef) refuse('missing-evidence', `${what} names no pinned Plan board Add-on digest`);
  const appPlatform = await resolvePlatform({ client, imageName, index, platform, what });
  const addonIndex = await resolveIndex({ client, imageName: addonRef.name, reference: addonRef.digest, expectedDigest: addonRef.digest, what: 'the pinned Plan board Add-on' });
  const addonRevision = addonIndex.json?.annotations?.['org.opencontainers.image.revision'];
  const addonTree = addonIndex.json?.annotations?.['io.gtmworks.plan-board.tree'];
  if (!isCommit(addonRevision)) refuse('missing-evidence', 'the pinned Plan board Add-on records no commit revision');
  if (!isCommit(addonTree)) refuse('missing-evidence', 'the pinned Plan board Add-on records no folder tree');
  const addonPlatform = await resolvePlatform({ client, imageName: addonRef.name, index: addonIndex, platform, what: 'the pinned Plan board Add-on' });
  return {
    revision,
    indexDigest: index.digest,
    ref: `${imageName}:main@${index.digest}`,
    platform,
    manifestDigest: appPlatform.manifestDigest,
    configDigest: appPlatform.configDigest,
    addon: {
      ref: addonRef.ref,
      name: addonRef.name,
      tag: addonRef.tag,
      indexDigest: addonRef.digest,
      revision: addonRevision,
      tree: addonTree,
      platform,
      manifestDigest: addonPlatform.manifestDigest,
      configDigest: addonPlatform.configDigest,
    },
  };
}

/** Whether a build is the one a successful run of main's checks published, for the switch of the pages (#4495): the digest
 * is the published main app image of this platform, the image Docker holds is that one, the commit it names passed the
 * required check on main, and the Plan board Add-on it pins is the published one of that commit's own source. What it
 * changes is the installer's to judge (scripts/install.sh agents-follow). Anything unread is a no.
 * @param {{platform?:string,remote?:any,digest?:string,imageId?:string,pin?:string,fetch?:typeof fetch}} input */
export async function publishedBuild({ platform, remote, digest, imageId, pin, fetch: fetchImpl = globalThis.fetch } = {}) {
  const no = (code, reason) => ({ ok: false, code, reason });
  if (!isPlatform(platform)) return no('wrong-platform', `this host's platform is not one the published image supports (${platform || 'unknown'})`);
  if (!isDigest(digest) || !remote?.repository) return no('missing-evidence', 'the build is not named by its digest');
  try {
    const target = await resolveApp({ fetchImpl, remote, platform, reference: digest, expectedDigest: digest, what: 'the published main app image' });
    // Docker names an image by its config, or by its manifest or index where it keeps images in containerd's store.
    if (![target.configDigest, target.manifestDigest, target.indexDigest].includes(imageId)) return no('mismatched-pin', 'the image this machine holds is not the published one');
    if (pin !== target.addon.ref) return no('mismatched-pin', 'the install files pin another Plan board image than the published build records');
    await verifyProvenance({ fetchImpl, remote, sha: target.revision });
    await verifyAddonReuse({ fetchImpl, remote, addon: target.addon, targetRevision: target.revision });
    return { ok: true, code: 'ok', reason: 'the build is the published one', revision: target.revision };
  } catch (error) {
    return no(error?.code ?? 'missing-evidence', String(error?.message ?? error));
  }
}

/** The host Updater's decision for one automatic main attempt. It resolves the published pair, checks provenance and
 * the running components, compares every artifact section in both directions, and returns an auditable result. Any
 * unknown or missing evidence is a hold, never an eligible result. */
export async function decideUpdate(input = {}) {
  const fetchImpl = input.fetch || globalThis.fetch;
  const platform = input.platform;
  const attempt = input.attempt ?? null;
  const generation = input.generation ?? null;
  const checks = [];
  const observations = {};
  const hold = (code, reason) => makeResult({ decision: 'hold', code, reason, platform, target: observations.target ?? null, current: observations.current ?? null, checks, observations, attempt, generation });
  try {
    const designation = designationCheck(input.designation);
    checks.push({ name: 'designation', passed: designation.designated, code: designation.code });
    observations.designation = { designated: designation.designated, code: designation.code };
    if (!designation.designated) return hold(designation.code, designation.reason);
    if (!isPlatform(platform)) return hold('wrong-platform', `this host's platform is not one the published image supports (${platform || 'unknown'})`);
    if (!input.remote || !input.remote.repository || !input.remote.registry || !input.remote.api || !input.remote.image) return hold('missing-evidence', 'the published repository and registry are not named');
    const currentRelease = parseMainRelease(input.current?.release);
    if (!currentRelease) return hold('not-main', 'the running release is not a published main build');

    const targetExpected = input.target?.expectedDigest ?? null;
    if (targetExpected !== null && !isDigest(targetExpected)) return hold('moved-reference', 'the target digest is not a sha256 digest');
    const tagChecked = input.target?.tagChecked !== false;
    const reference = input.target?.reference || (tagChecked ? 'main' : targetExpected);
    if (!reference) return hold('missing-evidence', 'the target main reference is missing');
    const target = await resolveApp({
      fetchImpl, remote: input.remote, platform, reference, expectedDigest: targetExpected, what: 'the published main app image',
    });
    observations.target = {
      ref: `${input.remote.image}:main@${target.indexDigest}`,
      tagChecked,
      indexDigest: target.indexDigest,
      revision: target.revision,
      configDigest: target.configDigest,
      addon: { ...target.addon },
    };
    checks.push({ name: 'target-resolved', passed: true, code: 'ok' });

    const provenance = await verifyProvenance({ fetchImpl, remote: input.remote, sha: target.revision });
    observations.provenance = provenance;
    checks.push({ name: 'target-provenance', passed: true, code: 'ok' });

    const addonReuse = await verifyAddonReuse({ fetchImpl, remote: input.remote, addon: target.addon, targetRevision: target.revision });
    observations.addonReuse = addonReuse;
    checks.push({ name: 'addon-reuse', passed: true, code: 'ok' });

    const current = await resolveApp({
      fetchImpl, remote: input.remote, platform, reference: currentRelease.digest, expectedDigest: currentRelease.digest, what: 'the running main app image',
    });
    observations.current = {
      release: input.current?.release,
      revision: current.revision,
      appConfigDigest: current.configDigest,
      addonRef: current.addon.ref,
      addonConfigDigest: current.addon.configDigest,
      addonRevision: current.addon.revision,
      addonTree: current.addon.tree,
      ...(input.current?.artifacts ? { artifactsDigest: digestOf(input.current.artifacts) } : {}),
    };
    const currentProvenance = await verifyProvenance({ fetchImpl, remote: input.remote, sha: current.revision });
    observations.currentProvenance = currentProvenance;
    checks.push({ name: 'current-provenance', passed: true, code: 'ok' });

    if (input.current?.composePin !== current.addon.ref) return hold('mismatched-pin', 'the install\'s compose file pins another Plan board image than the running app records');
    const running = checkRunning(input.current?.running, {
      appConfigDigest: current.configDigest,
      addonConfigDigest: current.addon.configDigest,
      release: input.current?.release,
      addonRef: current.addon.ref,
    });
    checks.push({ name: 'running-components', passed: running.ok, code: running.ok ? 'ok' : running.code });
    observations.running = input.current?.running ?? null;
    if (!running.ok) return hold(running.code, running.reason);

    const currentConfig = normalizeImageConfig(input.current?.imageConfig);
    const targetConfig = normalizeImageConfig(input.target?.imageConfig);
    const currentAddonConfig = normalizeImageConfig(input.current?.addonImageConfig);
    const targetAddonConfig = normalizeImageConfig(input.target?.addonImageConfig);
    if (!currentConfig || !targetConfig || !currentAddonConfig || !targetAddonConfig) return hold('missing-evidence', 'the running or target image configuration is missing');
    if (currentConfig.osArch !== platform || targetConfig.osArch !== platform || currentAddonConfig.osArch !== platform || targetAddonConfig.osArch !== platform) return hold('wrong-platform', 'the image platform does not match this host');
    if (input.current?.imageId && input.current.imageId !== current.configDigest) return hold('unknown-running-state', 'the running app image is not the recorded digest');
    if (input.target?.imageId && input.target.imageId !== target.configDigest) return hold('mismatched-pin', 'the target image is not the resolved artifact digest');
    if (!input.target?.imageId) return hold('missing-evidence', 'the target image was not identified by its digest');
    if (input.target?.addonImageId && input.target.addonImageId !== target.addon.configDigest) return hold('mismatched-pin', 'the target Add-on image is not the resolved artifact digest');
    if (!input.target?.addonImageId) return hold('missing-evidence', 'the target Add-on image was not identified by its digest');

    const currentArtifacts = input.current?.artifacts;
    const targetArtifacts = input.target?.artifacts;
    const currentAddonArtifacts = input.current?.addonArtifacts;
    const targetAddonArtifacts = input.target?.addonArtifacts;
    if (!currentArtifacts || !targetArtifacts || !currentAddonArtifacts || !targetAddonArtifacts) return hold('missing-evidence', 'an artifact manifest is missing');
    if (currentArtifacts.kind !== 'app' || targetArtifacts.kind !== 'app') return hold('missing-evidence', 'the app artifact manifest has another kind');
    if (currentAddonArtifacts.kind !== 'addon' || targetAddonArtifacts.kind !== 'addon') return hold('missing-evidence', 'the Add-on artifact manifest has another kind');
    if (targetArtifacts.release?.planBoardImage !== target.addon.ref) return hold('mismatched-pin', 'the target app image pins another Plan board digest than its published index records');
    if (currentArtifacts.release?.planBoardImage !== current.addon.ref) return hold('mismatched-pin', 'the running app image pins another Plan board digest than its published index records');
    if (platformOfRuntime(targetArtifacts.runtime) && platformOfRuntime(targetArtifacts.runtime) !== platform) return hold('wrong-platform', 'the target artifact was built for another platform');
    if (platformOfRuntime(currentArtifacts.runtime) && platformOfRuntime(currentArtifacts.runtime) !== platform) return hold('wrong-platform', 'the running artifact was built for another platform');

    const sourceDelta = await verifySourceDelta({ fetchImpl, remote: input.remote, currentRevision: current.revision, targetRevision: target.revision });
    observations.sourceDelta = { status: sourceDelta.status, changed: sourceDelta.changed };
    checks.push({ name: 'source-delta', passed: true, code: 'ok' });

    const appDelta = compareSections('app', currentArtifacts, targetArtifacts);
    const addonDelta = compareSections('Add-on', currentAddonArtifacts, targetAddonArtifacts);
    if (appDelta.missing) return hold('missing-evidence', appDelta.reason);
    if (addonDelta.missing) return hold('missing-evidence', addonDelta.reason);
    observations.differences = { app: appDelta.differences, addon: addonDelta.differences };
    const blocking = [...appDelta.differences.filter(item => !item.presentation), ...addonDelta.differences.filter(item => !item.presentation)];
    if (blocking.length) {
      const first = blocking[0];
      return hold(first.code, `${first.reason} between the running and target pair`);
    }
    const presentationChanged = appDelta.differences.some(item => item.presentation) || addonDelta.differences.some(item => item.presentation);
    const disallowed = sourceDelta.changed.filter(file => !presentationSourcePath(file.path));
    if (disallowed.length) return hold('unsafe-source-delta', `the source delta changes ${disallowed.slice(0, 3).map(file => file.path).join(', ')}`);
    checks.push({ name: 'artifact-delta', passed: true, code: 'ok' });
    checks.push({ name: 'source-paths', passed: true, code: 'ok' });

    const reverseApp = compareSections('app', targetArtifacts, currentArtifacts);
    const reverseAddon = compareSections('Add-on', targetAddonArtifacts, currentAddonArtifacts);
    const rollbackDifferences = [
      ...(reverseApp.missing ? [{ code: 'missing-evidence' }] : reverseApp.differences.filter(item => !item.presentation)),
      ...(reverseAddon.missing ? [{ code: 'missing-evidence' }] : reverseAddon.differences.filter(item => !item.presentation)),
    ];
    if (rollbackDifferences.length) return hold(rollbackDifferences[0].code || 'rollback-incompatible', 'the running pair cannot be rolled back to from the target pair');
    checks.push({ name: 'rollback', passed: true, code: 'ok' });

    if (currentConfig.osArch !== targetConfig.osArch || stableJson(currentConfig.config) !== stableJson(targetConfig.config)) {
      return hold('base-runtime-changed', 'the target image configuration differs from the running image');
    }
    if (currentAddonConfig.osArch !== targetAddonConfig.osArch || stableJson(currentAddonConfig.config) !== stableJson(targetAddonConfig.config)) {
      return hold('addon-changed', 'the target Add-on image configuration differs from the running Add-on');
    }
    checks.push({ name: 'image-config', passed: true, code: 'ok' });

    observations.presentationChanged = presentationChanged;
    observations.rollbackCompatible = true;
    observations.fallback = Boolean(input.fallback);
    observations.repair = Boolean(input.repair);
    observations.rejectedChecks = [];
    const result = makeResult({
      decision: 'eligible', code: 'eligible',
      reason: presentationChanged ? 'the published pair is a proven presentation-only delta with compatible rollback' : 'the published pair has no runtime delta from the running pair',
      platform, target: observations.target, current: observations.current, checks, observations, attempt, generation,
    });
    return result;
  } catch (error) {
    const code = error instanceof DecisionError ? error.code : 'missing-evidence';
    const reason = error instanceof DecisionError ? error.message : `the eligibility evidence could not be read: ${error?.message || String(error)}`;
    checks.push({ name: 'decision', passed: false, code });
    return hold(code, reason);
  }
}

/** Revalidate a proof under the update lock just before anything switches. Any moved reference, stale callback,
 * missing evidence, wrong platform, mismatched pin, superseded proof or unknown running state rejects it. */
export function revalidateProof({ proof, live } = {}) {
  const fail = (code, reason) => ({ ok: false, code, reason });
  if (!proof || typeof proof !== 'object' || proof.schema !== SCHEMA) return fail('missing-evidence', 'the eligibility proof is missing');
  if (proof.decision !== 'eligible' || proof.eligible !== true) return fail('missing-evidence', 'the eligibility proof is not an eligible decision');
  if (proof.proof !== digestOf(decisionIdentity(proof))) return fail('stale-callback', 'the eligibility proof was altered or belongs to another callback');
  if (!live || typeof live !== 'object') return fail('missing-evidence', 'the live revalidation facts are missing');
  if (live.proofId && live.proofId !== proof.proof) return fail('stale-callback', 'the proof does not belong to this updater callback');
  if (live.platform !== proof.platform) return fail('wrong-platform', 'the host platform changed since the decision');
  if (proof.target?.tagChecked !== false) {
    if (!proof.target?.indexDigest || !isDigest(live.tagDigest)) return fail('missing-evidence', 'the published main reference cannot be read for revalidation');
    if (live.tagDigest !== proof.target.indexDigest) {
      if (live.tagRevision && live.tagRevision !== proof.target.revision) return fail('superseded-proof', 'a newer published main build superseded this proof');
      return fail('moved-reference', 'the published main reference moved since the decision');
    }
  } else if (live.tagDigest && live.tagDigest !== proof.target?.indexDigest) {
    // A repair finishes the exact release its files already hold, even after main moved on.
  }
  if (live.targetImageId !== proof.target.configDigest) return fail('mismatched-pin', 'the target image is not the exact resolved artifact digest');
  if (live.targetPin !== proof.target.addon?.ref) return fail('mismatched-pin', 'the target install files pin another Plan board image');
  if (live.currentRelease !== proof.current?.release) return fail('unknown-running-state', 'the running release changed since the decision');
  if (proof.attempt !== null && proof.attempt !== undefined && String(live.attempt ?? '') !== String(proof.attempt)) return fail('stale-callback', 'the update attempt changed since the decision');
  if (proof.generation !== null && proof.generation !== undefined && String(live.generation ?? '') !== String(proof.generation)) return fail('stale-callback', 'the install generation changed since the decision');
  const running = checkRunning(live.running, {
    appConfigDigest: proof.current?.appConfigDigest,
    addonConfigDigest: proof.current?.addonConfigDigest,
    release: proof.current?.release,
    addonRef: proof.current?.addonRef,
  });
  if (!running.ok) return fail(running.code, running.reason);
  return { ok: true, code: 'ok', reason: 'the proof still matches the running pair and target artifacts' };
}

