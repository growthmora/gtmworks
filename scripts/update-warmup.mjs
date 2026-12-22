// The host Updater's private warm-up helper (#3504): runs inside the published target image (or the candidate) and
// reads only the files and JSON facts it is handed, never a client header or secret outside the values the host
// gathered.
//   node /app/scripts/update-warmup.mjs activation < input.json
//   node /app/scripts/update-warmup.mjs decision  < input.json
//   node /app/scripts/update-warmup.mjs route <base.conf> < options.json      (prints the routing file)
//   node /app/scripts/update-warmup.mjs validate <base.conf> <candidate.conf> < options.json
//   node /app/scripts/update-warmup.mjs start|advance|recover|retire|rollback < input.json
//   node /app/scripts/update-warmup.mjs identity          (the image's build identity)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { activationCheck, advanceWarmup, beginWarmup, decideWarmup, pairRouting, recoverRoute, retirementDecision, rollbackPlan, validateRouting } from '../lib/update-warmup.mjs';

const mode = process.argv[2];
const out = value => { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`); };
const blocker = result => { if (result && (result.ok === false || result.decision === 'hold')) process.exitCode = 3; };
const readJson = () => {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {
    out({ ok: false, code: 'missing-evidence', reason: 'the warm-up input is not valid JSON' });
    process.exit(3);
  }
};

if (mode === 'identity') {
  try {
    const server = JSON.parse(readFileSync('/app/.next/required-server-files.json', 'utf8'));
    out({ ok: true, identity: server?.config?.deploymentId ?? null, role: process.env.GTMWORKS_WEB_ROLE ?? 'owner' });
  } catch (error) {
    out({ ok: false, code: 'missing-evidence', reason: `the image records no build identity: ${String(error?.message ?? error).slice(0, 120)}` });
    process.exitCode = 3;
  }
} else if (mode === 'activation') {
  const result = activationCheck(readJson());
  out(result);
  blocker(result);
} else if (mode === 'decision') {
  const result = decideWarmup(readJson());
  out(result);
  blocker(result);
} else if (mode === 'route') {
  const baseFile = process.argv[3];
  const input = readJson();
  try {
    const base = readFileSync(baseFile, 'utf8');
    const config = pairRouting(base, input);
    const digest = `sha256:${createHash('sha256').update(config).digest('hex')}`;
    process.stderr.write(`${JSON.stringify({ ok: true, digest })}\n`);
    process.stdout.write(config);
  } catch (error) {
    out({ ok: false, code: error?.code ?? 'invalid-route', reason: String(error?.message ?? error) });
    process.exitCode = 3;
  }
} else if (mode === 'validate') {
  const baseFile = process.argv[3];
  const candidateFile = process.argv[4];
  const input = readJson();
  try {
    const builds = input.builds && typeof input.builds === 'object' ? input.builds : {};
    const owner = input.owner || 'web';
    const candidate = input.candidate ?? input.page;
    const ownerBuild = input.ownerBuild ?? Object.keys(builds).find(key => builds[key] === owner) ?? null;
    const candidateBuild = input.candidateBuild ?? Object.keys(builds).find(key => builds[key] === candidate) ?? null;
    const result = validateRouting({
      ...input, owner, candidate, ownerBuild, candidateBuild,
      base: readFileSync(baseFile, 'utf8'),
      configured: readFileSync(candidateFile, 'utf8'),
    });
    out(result);
    blocker(result);
  } catch (error) {
    const result = { ok: false, code: 'missing-route', reason: `the candidate route could not be validated: ${String(error?.message ?? error).slice(0, 120)}` };
    out(result);
    process.exitCode = 3;
  }
} else if (mode === 'start') {
  const result = beginWarmup(readJson());
  out(result);
  blocker(result);
} else if (mode === 'advance') {
  const result = advanceWarmup(readJson());
  out(result);
  blocker(result);
} else if (mode === 'recover') {
  out(recoverRoute(readJson()));
} else if (mode === 'retire') {
  const result = retirementDecision(readJson());
  out(result);
  blocker(result);
} else if (mode === 'rollback') {
  out(rollbackPlan(readJson()));
} else {
  process.stderr.write('usage: update-warmup.mjs activation|decision|route|validate|start|advance|recover|retire|rollback|identity\n');
  process.exit(2);
}
