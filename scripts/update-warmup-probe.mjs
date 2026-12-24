// The private candidate probe CLI (#3504): runs inside the target/candidate image and prints one JSON verdict. The cookie of
// the session the host opened comes on its standard input, so it is in no process list; it is never printed.
//   node /app/scripts/update-warmup-probe.mjs <origin> <expected build identity> <Company> <its Plan board: true|false> < cookie
import { readFileSync } from 'node:fs';
import { probeCandidate } from '../lib/update-warmup-probe.mjs';

const [origin, expectedIdentity, slug, board] = process.argv.slice(2);
if (!origin || !expectedIdentity) {
  process.stderr.write('usage: update-warmup-probe.mjs <origin> <expected identity> <company> <true|false> < cookie\n');
  process.exit(2);
}
const result = await probeCandidate({ origin, expectedIdentity, slug, board: board === 'true', cookie: readFileSync(0, 'utf8').trim() });
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exitCode = result.ok ? 0 : 3;
