import { createHash } from 'node:crypto';
import { designationCheck, revalidateProof, stableJson } from './update-eligibility.mjs';

// #3504: the host Updater's private warm-up and atomic paired routing (spec #3498). The decision reads only host-side
// facts and the eligibility proof of #3503: it never reads a client header or a web setting, and it activates nothing
// on its own. Activation is held in a private host marker (schema=1, install=, host=) that no command writes, beside
// the designated-main marker; the isolated proof writes it, production has none until #3505 and independent acceptance.
// The plan keeps one owner (A) for every stateful piece and warms one page candidate (B) privately. A switch is a
// validated, journalled route change whose rollback is by routing alone: no backup is restored over newer data, no
// client is drained by force and no candidate is retired by elapsed time alone.

const SCHEMA = 1;

class WarmupError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const sha256 = input => createHash('sha256').update(input).digest('hex');
const digestOf = value => createHash('sha256').update(stableJson(value)).digest('hex');
const isDigest = value => typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value);
const isBuild = value => typeof value === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(value);
const isHost = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(value);
const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/** Parse a host-side private marker (`schema=1`, `install=`, `host=`); never a web setting or request header. */
export function parseMarker(text) {
  const fields = {};
  if (typeof text !== 'string') return fields;
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-z_]+)=(.*)$/.exec(line);
    if (match) fields[match[1]] = match[2];
  }
  return fields;
}

/** Whether the warm-up path is active on this host: the designated-main marker is valid and the private activation
 * marker names this same canonical install folder and machine. An unknown host, another install or a spoofed header
 * is refused. The `headers` property is ignored by construction. */
export function activationCheck({ designation, markerText, marker, installDir, machineId, headers } = {}) {
  const designated = designationCheck({
    markerText: designation?.markerText,
    marker: designation?.marker,
    installDir,
    machineId,
    headers,
  });
  if (!designated.designated) return { allowed: false, code: designated.code, reason: designated.reason };
  const fields = marker && typeof marker === 'object' ? marker : parseMarker(markerText);
  if (!fields || !fields.schema || fields.schema !== '1') {
    return { allowed: false, code: 'activation-held', reason: 'warm-up activation is held on this host: no private activation marker' };
  }
  if (!installDir || !fields.install || fields.install !== installDir) {
    return { allowed: false, code: 'activation-mismatch', reason: 'the warm-up activation names another install folder' };
  }
  if (!machineId || !fields.host || fields.host !== machineId) {
    return { allowed: false, code: 'activation-host-mismatch', reason: 'the warm-up activation names another host' };
  }
  return {
    allowed: true,
    code: 'activated',
    reason: 'the designated install holds a valid private warm-up activation',
    identity: digestOf({ designation: designated.identity, install: fields.install, host: fields.host }),
  };
}

/** Available resources for overlapping one page candidate beside the owner. Missing or unreadable values hold, they
 * never pass. A third app version, retained clients on an unresolved candidate, or too little memory or disk deny it. */
export function headroomCheck({
  availableMemMb,
  availableDiskMb,
  runningAppContainers = 1,
  candidateExists = false,
  retainedClients = 0,
  minMemMb = 512,
  minDiskMb = 1024,
  maxAppContainers = 2,
} = {}) {
  if (!isNumber(availableMemMb) || !isNumber(availableDiskMb) || !isNumber(runningAppContainers)) {
    return { ok: false, code: 'headroom-unknown', reason: 'available memory, disk or running app count cannot be read' };
  }
  if (candidateExists) {
    return { ok: false, code: 'third-version-blocked', reason: 'another candidate or its retained clients still hold this install; only two app versions may overlap' };
  }
  if (runningAppContainers >= maxAppContainers) {
    return { ok: false, code: 'third-version-blocked', reason: `${runningAppContainers} app versions already run; a third version is not warmed` };
  }
  if (isNumber(retainedClients) && retainedClients > 0) {
    return { ok: false, code: 'retained-clients-blocked', reason: `${retainedClients} retained client connections still hold the previous version` };
  }
  if (availableMemMb < minMemMb) {
    return { ok: false, code: 'headroom-unavailable', reason: `available memory ${Math.round(availableMemMb)} MB is below the ${minMemMb} MB needed to warm a candidate` };
  }
  if (availableDiskMb < minDiskMb) {
    return { ok: false, code: 'headroom-unavailable', reason: `available disk ${Math.round(availableDiskMb)} MB is below the ${minDiskMb} MB needed for the container and kept files` };
  }
  return { ok: true, code: 'headroom', reason: `headroom allows one page candidate: ${Math.round(availableMemMb)} MB memory, ${Math.round(availableDiskMb)} MB disk, ${runningAppContainers} running app version` };
}

/** The gateway configuration for a coherent pair (#3504): page parts (documents, RSC reads, Server Actions and their
 * files) go to the candidate a visit names (`x-deployment-id` or `?dpl=`), an unnamed visit goes to the current page
 * candidate, and a request naming no served build is refused (421), never answered by another build. Every API route,
 * stream, socket, dashboard and the Plan board Add-on's gate stays on the owner. A page part sent to the candidate
 * falls back to the owner per request while the candidate fails to answer, without resending a write it already sent. */
export function pairRouting(baseConf, {
  page,
  builds = {},
  owner = 'web',
  failover = page !== owner,
  resend = false,
  byIdentity = true,
  failClosed = true,
  slow = true,
} = {}) {
  const location = 'location / { set $web web:3000; proxy_pass http://$web; }';
  if (typeof baseConf !== 'string' || !baseConf.includes(location)) {
    throw new WarmupError('invalid-base-routing', 'the served gateway configuration does not have the expected page location');
  }
  const current = failover ? 'pair_page' : `${page}:3000`;
  const known = byIdentity
    ? Object.entries(builds).filter(([id]) => id).map(([id, host]) => `    "${id}" ${host}:3000;\n`).join('')
    : '';
  const maps = `map $http_x_deployment_id $pair_identity { "" $arg_dpl; default $http_x_deployment_id; }\n`
    + `map $pair_identity $pair_page {\n    "" ${current};\n${known}    default ${byIdentity && failClosed ? 'refused' : current};\n}\n`;
  const upstream = failover ? `upstream pair_page { server ${page}:3000 max_fails=1 fail_timeout=10s; server ${owner}:3000 backup; }\n` : '';
  const pageParts = 'proxy_connect_timeout 100ms; proxy_http_version 1.1; '
    + `proxy_next_upstream error timeout http_502 http_503 http_504${resend ? ' non_idempotent' : ''};`;
  const slowLocation = slow
    ? `\n    location ^~ /pair-slow/ { internal; ${pageParts} rewrite ^/pair-slow(.*)$ $1 break; proxy_ignore_headers X-Accel-Buffering; proxy_pass http://$pair_page; }`
    : '';
  const slowRewrite = slow ? ' if ($arg_pair ~ ^slow-) { rewrite ^(.*)$ /pair-slow$1 last; }' : '';
  return `${upstream}${maps}${baseConf.replace(location,
    `location /api/ { set $web ${owner}:3000; proxy_pass http://$web; }${slowLocation}\n    location / { ${pageParts}${slowRewrite} if ($pair_page = refused) { return 421; } proxy_pass http://$pair_page; }`)}`;
}

/** Validate a candidate routing configuration before it replaces the serving one. It must be the exact pair made from
 * the last-good base: one owner, one candidate, both builds named and distinct, candidate primary with owner backup,
 * an unknown build refused, and every stateful location of the last-good configuration kept on the owner. */
export function validateRouting({ configured, base, owner = 'web', candidate, ownerBuild, candidateBuild, builds = null } = {}) {
  const fail = (code, reason) => ({ ok: false, code, reason });
  if (typeof configured !== 'string' || !configured.trim()) return fail('missing-route', 'the candidate routing configuration is missing');
  if (typeof base !== 'string' || !base.includes('location / { set $web web:3000; proxy_pass http://$web; }')) {
    return fail('invalid-base-routing', 'the last-good routing configuration is not a served gateway file');
  }
  if (owner !== 'web') return fail('owner-changed', 'the stateful owner must stay web');
  if (!isHost(candidate) || candidate === owner || candidate === 'gateway') return fail('invalid-candidate', 'the candidate container name is not usable');
  if (!isBuild(ownerBuild) || !isBuild(candidateBuild) || ownerBuild === candidateBuild) {
    return fail('mixed-pair', 'the owner and candidate builds must be distinct named builds');
  }
  const expectedBuilds = builds ?? { [ownerBuild]: owner, [candidateBuild]: candidate };
  if (Object.keys(expectedBuilds).length !== 2 || expectedBuilds[ownerBuild] !== owner || expectedBuilds[candidateBuild] !== candidate) {
    return fail('mixed-pair', 'the served builds do not name exactly the owner and candidate pair');
  }
  let expected;
  try {
    expected = pairRouting(base, { page: candidate, owner, builds: expectedBuilds });
  } catch (error) {
    return fail(error.code ?? 'invalid-route', error.message);
  }
  if (/non_idempotent/.test(configured)) return fail('unsafe-resend', 'a write sent to the candidate must never be sent again to the owner');
  if ((configured.match(/upstream pair_page\s*\{/g) ?? []).length > 1) return fail('duplicate-route', 'the pair must have exactly one candidate upstream');
  const locations = (/** @type {string} */ text) => [...text.matchAll(/(?:location|location\s+(?:=|\^~|~)\s+[^{]+)\{[^}]*\}/g)].map(match => match[0].replace(/\s+/g, ' ').trim());
  const baseLocations = locations(base).filter(block => !block.startsWith('location / {'));
  const configuredLocations = new Set(locations(configured).map(block => block.replace(/\s+/g, ' ').trim()));
  for (const block of baseLocations) {
    if (!configuredLocations.has(block)) return fail('owner-routes-changed', `the stateful location changed or went missing: ${block.slice(0, 80)}`);
  }
  if (configured !== expected) {
    // Name the invariant first so a broken fixture is caught for the right reason.
    const checks = [
      [`upstream pair_page { server ${candidate}:3000 max_fails=1 fail_timeout=10s; server ${owner}:3000 backup; }`, 'missing-failover', 'the candidate must have the owner as its per-request backup'],
      [`"${ownerBuild}" ${owner}:3000;`, 'missing-owner-build', 'the owner build is not named in the page route'],
      [`"${candidateBuild}" ${candidate}:3000;`, 'missing-candidate-build', 'the candidate build is not named in the page route'],
      ['if ($pair_page = refused) { return 421; }', 'fail-open', 'an unknown build must be refused, never served by another build'],
      ['default refused;', 'fail-open', 'a request naming no served build must be refused, never answered by another build'],
      [`location /api/ { set $web ${owner}:3000; proxy_pass http://$web; }`, 'owner-routes-changed', 'API routes must stay on the owner'],
    ];
    for (const [needle, code, reason] of checks) if (!configured.includes(needle)) return fail(code, reason);
    return fail('mixed-pair', 'the candidate routing differs from the validated coherent pair with the last-good base kept');
  }
  return { ok: true, code: 'route-valid', reason: 'the candidate routing is the validated coherent pair with the last-good owner routes kept', digest: `sha256:${sha256(configured)}` };
}

/** The digest kept for a route file. */
export function routeDigest(config) {
  if (typeof config !== 'string') throw new WarmupError('missing-route', 'the route is missing');
  return `sha256:${sha256(config)}`;
}

/** The private journal state for one warm-up pair. Every transition returns a new object and never mutates its input. */
const phaseOf = state => state?.phase ?? null;
function journal(state, phase, extra = {}) {
  const next = {
    schema: SCHEMA,
    phase,
    attempt: state.attempt ?? null,
    generation: state.generation ?? null,
    owner: state.owner ?? null,
    candidate: state.candidate ?? null,
    lastGoodDigest: state.lastGoodDigest ?? null,
    pairDigest: state.pairDigest ?? null,
    activeDigest: state.activeDigest ?? null,
    backup: state.backup ?? null,
    retained: state.retained ?? null,
    reason: extra.reason ?? null,
    ...extra,
  };
  next.digest = digestOf(next);
  return next;
}

/** Start warming one candidate: only when nothing unresolved holds the install and the evidence names a distinct
 * target build. Returns the `preparing` journal before any candidate container is started. */
export function beginWarmup({ state = null, attempt, generation, owner, candidate, lastGoodDigest, pairDigest, backup = null } = {}) {
  const refuseNow = (code, reason) => ({ ok: false, code, reason });
  if (state && !['rolled-back', 'closed'].includes(phaseOf(state))) {
    return refuseNow(state.phase === 'active' ? 'pair-active' : 'unfinished-recovery', `a previous warm-up is still ${state.phase}; recover or retire it first`);
  }
  if (state && state.candidate?.retained) return refuseNow('retained-clients-blocked', 'the previous candidate still serves retained clients');
  if (!owner || !isDigest(owner.imageId) || !isBuild(owner.build) || !owner.release) return refuseNow('unknown-running-state', 'the running owner is not identified');
  if (!candidate || !isDigest(candidate.imageId) || !isBuild(candidate.build) || !candidate.release) return refuseNow('unknown-running-state', 'the candidate is not identified by its exact digest and build');
  if (candidate.imageId === owner.imageId || candidate.build === owner.build) return refuseNow('not-a-new-pair', 'the candidate is the running pair, not a new one');
  if (!isDigest(lastGoodDigest) || !isDigest(pairDigest) || lastGoodDigest === pairDigest) return refuseNow('missing-evidence', 'the last-good and candidate route digests are not recorded');
  if (state?.candidate?.imageId && state.candidate.imageId !== candidate.imageId) return refuseNow('third-version-blocked', 'a previous candidate of another version is still recorded');
  return {
    ok: true,
    code: 'warming',
    reason: 'the candidate may be prepared privately while the owner keeps serving',
    state: journal({ attempt, generation, owner, candidate, lastGoodDigest, pairDigest, backup }, 'preparing'),
  };
}

/** Move the journal through the switch. The route may only be replaced from `preparing` after validation, reload only
 * acknowledged as `verifying`, and committed as `active` only after the routed pair was verified. A stale callback
 * (another attempt or generation) changes nothing. */
export function advanceWarmup({ state, event, attempt = state?.attempt, generation = state?.generation, observedDigest, verified = false, reloaded = false } = {}) {
  const fail = (code, reason) => ({ ok: false, code, reason, state });
  if (!state || state.schema !== SCHEMA || typeof state.phase !== 'string') return fail('missing-evidence', 'the warm-up journal is missing');
  if (state.attempt !== null && state.attempt !== undefined && String(attempt ?? '') !== String(state.attempt)) return fail('stale-callback', 'the callback belongs to another update attempt');
  if (state.generation !== null && state.generation !== undefined && String(generation ?? '') !== String(state.generation)) return fail('stale-callback', 'the callback belongs to another install generation');
  const samePair = () => observedDigest && state.pairDigest && observedDigest === state.pairDigest;
  switch (`${state.phase}:${event}`) {
    case 'preparing:commit-intent':
      if (!samePair()) return fail('missing-route', 'the validated candidate route is not the journalled one');
      return { ok: true, code: 'committing', reason: 'the validated route may replace the serving route atomically', state: journal(state, 'committing', { activeDigest: state.lastGoodDigest }) };
    case 'committing:reload':
      if (!reloaded || !samePair()) return fail('reload-failed', 'the gateway did not accept and reload the candidate route');
      return { ok: true, code: 'verifying', reason: 'the gateway reloaded the validated pair; verification may begin', state: journal(state, 'verifying', { activeDigest: state.pairDigest }) };
    case 'verifying:verified':
      if (!verified || !samePair()) return fail('verification-failed', 'the routed pair was not verified before commit');
      return { ok: true, code: 'active', reason: 'the coherent pair is verified and committed', state: journal(state, 'active', { activeDigest: state.pairDigest }) };
    case 'preparing:fail':
    case 'committing:fail':
    case 'verifying:fail':
      return { ok: true, code: 'rolling-back', reason: 'a failure before commit rolls the route back to verified last-good', state: journal(state, 'rolling-back', { activeDigest: state.lastGoodDigest, reason: 'pre-commit failure' }) };
    case 'active:fail':
      return { ok: true, code: 'rolling-back', reason: 'a failure after commit automatically routes back to verified last-good', state: journal(state, 'rolling-back', { activeDigest: state.lastGoodDigest, reason: 'post-commit failure' }) };
    case 'rolling-back:restored':
      if (!verified) return fail('rollback-unverified', 'the last-good route was not verified after rollback');
      return { ok: true, code: 'rolled-back', reason: 'verified last-good is serving again; the candidate is kept only for its retained clients', state: journal(state, 'rolled-back', { activeDigest: state.lastGoodDigest, retained: Boolean(state.retained) }) };
    default:
      return fail('invalid-transition', `the warm-up journal cannot move from ${state.phase} on ${event}`);
  }
}

/** How the updater recovers the route after a crash or restart, from the journal, the observed active config digest,
 * whether the candidate is running, and how many retained clients hold it. An unknown phase or mismatch never
 * promotes: it restores last-good. A committed active pair stays active while its route and candidate are healthy. */
export function recoverRoute({ state = null, observedDigest = null, candidateRunning = false, retainedClients = 0 } = {}) {
  if (!state) return { action: 'none', code: 'no-pair', reason: 'no warm-up journal is present' };
  if (state.schema !== SCHEMA || typeof state.phase !== 'string') return { action: 'restore-last-good', code: 'unknown-state', reason: 'the warm-up journal is unreadable; restore verified last-good' };
  if (state.phase === 'preparing') {
    return { action: 'discard-candidate', code: 'before-commit', reason: 'the candidate was warming before any route change; the last-good route stays' };
  }
  if (state.phase === 'committing' || state.phase === 'verifying' || state.phase === 'rolling-back') {
    return { action: 'restore-last-good', code: state.phase === 'committing' ? 'crash-around-commit' : 'unfinished-recovery', reason: 'the switch was not committed; restore and verify last-good before any further promotion', keepCandidate: retainedClients > 0 || candidateRunning && retainedClients > 0 };
  }
  if (state.phase === 'active') {
    if (!isDigest(observedDigest) || observedDigest !== state.pairDigest || !candidateRunning) {
      return { action: 'restore-last-good', code: 'active-pair-unhealthy', reason: 'the committed pair route or candidate no longer matches; route back to verified last-good' };
    }
    return { action: 'keep-active', code: 'active', reason: 'the committed pair still matches its journal and candidate' };
  }
  if (state.phase === 'rolled-back') {
    if (candidateRunning && retainedClients > 0) {
      return { action: 'keep-candidate', code: 'retained-clients', reason: `${retainedClients} retained clients still use the rolled-back candidate; keep it until they finish` };
    }
    return { action: 'retire-candidate', code: 'safe-progress', reason: 'no retained client holds the rolled-back candidate; it may be retired and the last-good route kept' };
  }
  return { action: 'restore-last-good', code: 'unknown-state', reason: 'the journal phase is unknown; restore verified last-good' };
}

/** Whether a candidate may be retired, or a third version warmed. Retained clients or active Engine work hold it;
 * elapsed time alone never retires a candidate and never authorizes progress. */
export function retirementDecision({ retainedClients, engineWorking = false, ownerConnections = 0, ageMs = null } = {}) {
  if (!isNumber(retainedClients) || !isNumber(ownerConnections)) {
    return { ok: false, code: 'connections-unknown', reason: 'open client connections could not be read; keep the candidate' };
  }
  if (retainedClients > 0) {
    return { ok: false, code: 'retained-clients', reason: `${retainedClients} retained clients still use the candidate; a timer never retires it` };
  }
  if (ownerConnections > 0) {
    return { ok: false, code: 'owner-clients', reason: `${ownerConnections} clients still use the last-good owner; keep both versions` };
  }
  if (engineWorking) return { ok: false, code: 'engine-busy', reason: 'an Agent is working on an Engine; keep the owner and candidate in place' };
  return {
    ok: true,
    code: 'retirable',
    reason: ageMs === null ? 'no client or active Agent holds the candidate' : `no client or active Agent holds the candidate after ${Math.round(ageMs / 1000)} s`,
    timerOnly: false,
  };
}

/** What a failed warm-up does: route back to verified last-good, keep the backup archive for the install owner, and
 * never restore it over newer data (no rewind, no destructive step). An acknowledged write on the candidate stays. */
export function rollbackPlan({ phase, acknowledgedOnCandidate = false, backup = null } = {}) {
  const beforeCommit = phase === 'preparing' || phase === 'committing' || phase === 'verifying';
  if (phase === 'active' || !beforeCommit) {
    return {
      actions: ['route-last-good', 'reload-gateway', 'verify-owner', 'keep-acknowledged-effects', 'keep-backup'],
      code: 'rollback-by-routing',
      reason: 'route back to verified last-good without rewinding data or draining clients',
      rewind: false,
      backup,
      acknowledgedWriteKept: acknowledgedOnCandidate,
    };
  }
  return {
    actions: ['route-last-good', 'reload-gateway', 'verify-owner', 'keep-backup'],
    code: 'pre-commit-rollback',
    reason: 'the serving route was not committed; restore and verify last-good',
    rewind: false,
    backup,
    acknowledgedWriteKept: acknowledgedOnCandidate,
  };
}

/** The full host-side decision before warming. Rechecks, under the lock, the activation and designation, the proof's
 * eligibility, the live generation/attempt/artifacts/running pair, any unresolved journal and headroom. Any missing or
 * unknown fact holds without a failure pause; only an eligible pair with all facts matching may warm. */
export function decideWarmup({ activation, eligibility, live, state = null, headroom = {}, now = null } = {}) {
  const hold = (code, reason, extra = {}) => ({ decision: 'hold', code, reason, ...extra });
  if (!activation?.allowed) return hold(activation?.code ?? 'activation-held', activation?.reason ?? 'warm-up activation is held on this host');
  if (!eligibility || eligibility.decision !== 'eligible' || eligibility.eligible !== true) {
    return hold(eligibility?.code ?? 'missing-evidence', eligibility?.reason ?? 'the published pair has no eligible proof');
  }
  const revalidated = revalidateProof({ proof: eligibility, live });
  if (!revalidated.ok) return hold(revalidated.code, revalidated.reason);
  if (!live || typeof live !== 'object') return hold('missing-evidence', 'the live facts for the host lock were not read');
  if (eligibility.current?.artifactsDigest && live.currentArtifactsDigest !== eligibility.current.artifactsDigest) {
    return hold('current-artifacts-changed', 'the running artifacts changed since the eligibility decision');
  }
  if (state && !['closed'].includes(state.phase)) {
    if (state.phase === 'active') return hold('pair-active', 'a verified pair is already active; retire or promote it before another version');
    if (state.phase !== 'rolled-back') return hold('unfinished-recovery', `the previous warm-up is still ${state.phase}; recover it before another version`);
    if (state.candidate?.retained) return hold('retained-clients-blocked', 'the rolled-back candidate still serves retained clients');
  }
  const room = headroomCheck({
    ...headroom,
    candidateExists: Boolean(headroom.candidateExists) || Boolean(state?.candidate?.retained),
  });
  if (!room.ok) return hold(room.code, room.reason);
  const targetRef = eligibility.targetRef ?? eligibility.target?.ref ?? null;
  const targetImageId = eligibility.target?.configDigest ?? live.targetImageId ?? null;
  const targetBuild = eligibility.target?.build ?? live.targetBuild ?? null;
  if (!targetRef || !isDigest(targetImageId) || !isBuild(targetBuild)) {
    return hold('missing-evidence', 'the eligible target ref, exact digests or build identity are missing');
  }
  return {
    decision: 'warm',
    code: 'warm',
    reason: room.reason,
    now,
    target: { ref: targetRef, imageId: targetImageId, build: targetBuild, addonRef: eligibility.target?.addon?.ref ?? eligibility.addonRef ?? null },
    addon: eligibility.target?.addon ?? null,
    owner: {
      release: live.currentRelease,
      imageId: eligibility.current?.appConfigDigest ?? live.currentImageId ?? null,
      build: live.ownerBuild ?? null,
    },
  };
}

export const warmupSchema = SCHEMA;
