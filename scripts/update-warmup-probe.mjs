// The private candidate probe CLI (#3504): runs inside the target/candidate image, with that container's own install
// environment, and prints one redacted JSON verdict. It never prints a cookie, key, password or row.
//   node /app/scripts/update-warmup-probe.mjs <origin> <expected build identity>
import { probeCandidate } from '../lib/update-warmup-probe.mjs';

const origin = process.argv[2];
const expectedIdentity = process.argv[3] || process.env.WARM_EXPECTED_IDENTITY || null;
if (!origin) {
  process.stderr.write('usage: update-warmup-probe.mjs <origin> [expected identity]\n');
  process.exit(2);
}
const result = await probeCandidate({ origin, expectedIdentity });
const redacted = {
  ok: result.ok,
  code: result.code,
  reason: result.reason,
  identity: result.identity,
  role: result.role,
  checks: result.checks,
  cleanup: result.cleanup,
  connectionClosures: result.connectionClosures,
};
process.stdout.write(`${JSON.stringify(redacted)}\n`);
process.exitCode = result.ok && result.cleanup.ok ? 0 : 3;
