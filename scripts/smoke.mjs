import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// The fast gate's browser smoke set (#2800, decision 0175): the spec files tests/smoke.json names, each with the
// promise it covers, which the merge queue and a push to main run in the `smoke` job (`./ci.sh smoke`) while the whole
// browser suite runs after the merge in `Full suite after merge`. The list was chosen from the measured week of the
// queue's runs (docs/testing.md, "The fast gate and the full suite"): a spec that failed or was flaky there stays out of it, so the gate does
// not inherit a flake. The quarantine (tests/quarantine.json, #2747) still applies to it in the queue.
// Usage: node scripts/smoke.mjs files   prints each spec file, one per line, after checking the list.

const FILE = 'tests/smoke.json';
// The `alone` and `measured` projects' files run in jobs of their own; under `ci.sh smoke` (GTMWORKS_HOSTED_ELSEWHERE)
// they would select nothing, and the proxy suite has its own stack.
const ELSEWHERE = new Set(['chat-steps.spec.ts', 'message-drawn.spec.ts', 'face-frames.spec.ts', 'settings-engine-fanout.spec.ts', 'takeover.spec.ts', 'navigation.spec.ts']);

/** The smoke set's spec files, or an error naming what is wrong with the list. */
export function smokeSpecs(text, exists = existsSync) {
  let list;
  try { list = JSON.parse(text); } catch { throw new Error(`${FILE} is not JSON`); }
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${FILE} names no spec file`);
  const seen = new Set();
  return list.map((entry, index) => {
    const { spec, covers } = entry ?? {};
    if (typeof spec !== 'string' || !/^tests\/(?!proxy\/)[^/]+\.spec\.ts$/.test(spec)) throw new Error(`${FILE} entry ${index + 1}: a spec file directly under tests/, not ${JSON.stringify(spec)}`);
    if (typeof covers !== 'string' || covers.trim() === '') throw new Error(`${FILE} entry ${index + 1}: ${spec} says what it covers`);
    if (ELSEWHERE.has(spec.slice('tests/'.length))) throw new Error(`${FILE} entry ${index + 1}: ${spec} runs in a job of its own, not in the smoke set`);
    if (seen.has(spec)) throw new Error(`${FILE} names ${spec} twice`);
    if (!exists(spec)) throw new Error(`${FILE} names ${spec}, which does not exist`);
    seen.add(spec);
    return spec;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'files') {
    console.error('usage: node scripts/smoke.mjs files');
    process.exit(2);
  }
  try {
    for (const spec of smokeSpecs(readFileSync(FILE, 'utf8'))) console.log(spec);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
