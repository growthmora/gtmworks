// The host Updater's eligibility CLI (#3503): runs inside the published target image (which carries lib/update-eligibility.mjs)
// with the host's gathered facts on stdin. It never talks to Docker itself and never reads a client header.
//   node /app/scripts/update-decision.mjs decide      < input.json > decision.json
//   node /app/scripts/update-decision.mjs revalidate  < live.json > result.json
import { readFileSync } from 'node:fs';
import { decideUpdate, revalidateProof } from '../lib/update-eligibility.mjs';

const mode = process.argv[2];
let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch {
  process.stdout.write(`${JSON.stringify({ schema: 1, decision: 'hold', eligible: false, code: 'missing-evidence', reason: 'the decision input is not valid JSON' }, null, 2)}\n`);
  process.exit(mode === 'revalidate' ? 3 : 0);
}

if (mode === 'decide') {
  const started = process.hrtime.bigint();
  const result = await decideUpdate(input);
  result.timing = { monotonicStartNs: String(started), elapsedMs: Number((process.hrtime.bigint() - started) / 1000000n) };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else if (mode === 'revalidate') {
  const result = revalidateProof(input);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.ok ? 0 : 3;
} else {
  process.stderr.write('usage: update-decision.mjs decide|revalidate\n');
  process.exit(2);
}
