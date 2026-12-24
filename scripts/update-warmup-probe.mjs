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
// The Company whose Plan board is asked too: the switch of the pages names it, empty when none has the board on (#4495).
const board = process.env.GTMWORKS_PROBE_BOARD_COMPANY;
const result = await probeCandidate({ origin, expectedIdentity, ...(board === undefined ? {} : { company: board || null, checkBoard: Boolean(board) }) });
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
