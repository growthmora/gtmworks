// The browser specs of the app areas a pull request changes, each run once (#3536): a fault in a spec the change breaks is
// caught on the pull request, so it never reaches `main` as a `Full suite after merge` p0. The merge queue stays the fast
// gate (ADR 0055, decision 0175): this stage is the pull request's own (`area-specs` in .github/workflows/ci.yml).
//
// An area is a folder of the app: `app/c/[slug]/<area>/` (a Company's screen) or `app/api/<area>/` (its route handlers),
// and `lib/<area>*`, a library file named after it (`lib/numbers-board.mjs` is `numbers`'s), the name ending at a `-`, a `.`
// or a `/` so `lib/teams.mjs` is not `team`'s. An area's specs are `tests/<area>*.spec.ts` (`numbers` →
// `tests/numbers-board.spec.ts`, `tests/numbers.spec.ts`) unless AREA_SPECS below names others: this map is the one place
// that says which specs an area has. The specs the `specs` stage repeats ten times are left out, read from that stage's own
// list (scripts/pr-specs.sh, the merge commit against its first parent, #3557) and never from the three-dot diff the areas
// come from: a spec edit `main` already has is in the one and not the other, and would run in neither stage. So are the
// measured and alone ones (`elsewhere` in scripts/browser-shards.mjs), which only a machine to themselves can judge, and
// the proxy suite's. An area is also the folder a changed path names when the folder is gone: a pull request that deletes
// an area's last file while its specs stay runs them (#3557).
//
//   node scripts/area-specs.mjs plan [<repeated>]
//                                        reads git diff --name-only -z on stdin, and the `specs` stage's list (NUL-separated,
//                                        from scripts/pr-specs.sh) from the file <repeated>; without one, nothing is left
//                                        out for it. Writes `area-specs-run=true|false`,
//                                        `area-specs=<spec files>` (space separated) and `area-specs-left=<spec files>` to
//                                        GITHUB_OUTPUT (stdout without it), and says which specs it left to the full suite.
//                                        A run that never plans (the queue, main, an edit) has no output: `false` to `check`.
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { browserSpecs, shardFiles, shardSeconds, shardTimes } from './browser-shards.mjs';

/** The specs of an area whose spec files are not named after it, as globs over tests/ (`*` is any run of characters).
 * An area not listed here has `<area>*.spec.ts`. */
export const AREA_SPECS = {
  // The Activity log's screen is `log`; its specs are named for the log.
  log: ['activity-log*.spec.ts'],
};

/** The minutes of tests the stage plans for (#3536): `area-specs` in ci.yml stops at 45, its setup (the images, four lanes,
 * the build) takes about 8, and a file's measured time varies by half between runs (scripts/ci-repeat.mjs), so 20 planned
 * minutes on four lanes stay inside it at half again plus the setup. Specs past it are left to `Full suite after merge`. */
export const BUDGET_SECONDS = 20 * 60;
/** The browser test lanes the job runs (its GTMWORKS_TEST_LANES). */
export const LANES = 4;

/** Every area of the app, from its folders: the ones the map names and every folder under `app/c/[slug]/` and `app/api/`
 * that is not a route group, a slot or a dynamic segment. */
export function appAreas(root = '.') {
  const folders = dir => {
    try {
      return readdirSync(`${root}/${dir}`).filter(name => !/^[[(@]/.test(name) && statSync(`${root}/${dir}/${name}`).isDirectory());
    } catch {
      return [];
    }
  };
  return [...new Set([...Object.keys(AREA_SPECS), ...folders('app/c/[slug]'), ...folders('app/api')])].sort();
}

/** A path inside a folder under `app/c/[slug]/` or `app/api/`, the folder's name captured. */
const APP_PATH = /^app\/(?:c\/\[slug\]|api)\/([^/]+)\//;

/** The area a changed path under `app/c/[slug]/` or `app/api/` names, whether or not its folder is still there: none for a
 * file at the top, a route group, a slot or a dynamic segment. */
export function appSegment(path) {
  const app = APP_PATH.exec(path);
  return app && !/^[[(@]/.test(app[1]) ? app[1] : null;
}

/** The areas a changed path belongs to: the folder it sits in, or every area a `lib/` file is named after. */
export function areasOf(path, areas) {
  if (APP_PATH.test(path)) {
    const area = appSegment(path);
    return area && areas.includes(area) ? [area] : [];
  }
  const lib = /^lib\/([^/]+)/.exec(path);
  if (!lib) return [];
  return areas.filter(area => lib[1] === area || ['-', '.'].some(end => lib[1].startsWith(`${area}${end}`)));
}

const globRegex = glob => new RegExp(`^${glob.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/** An area's spec files, by name, out of `specs` (the names in tests/). */
export function specsOf(area, specs) {
  const globs = (AREA_SPECS[area] ?? [`${area}*.spec.ts`]).map(globRegex);
  return specs.filter(spec => globs.some(glob => glob.test(spec)));
}

/**
 * The spec files a change runs, `{ run, left }`, both as `tests/<name>` in file order. `run` is every spec of the areas the
 * change touches (the app's folders and the ones its paths name, a deleted folder's included) but the `repeated` ones,
 * which the `specs` stage runs ten times; when they plan past `budget` seconds on `lanes` lanes, `run` is the
 * first shard of the fewest shards whose first one fits (scripts/browser-shards.mjs's split by measured time) and `left`
 * the specs the full suite runs after the merge.
 */
export function selectSpecs(paths, { repeated = [], areas = appAreas(), specs = browserSpecs(), times = shardTimes(), budget = BUDGET_SECONDS, lanes = LANES } = {}) {
  const skip = new Set(repeated);
  // The app's areas, and every one a changed path names, its folder deleted or not (#3557).
  const named = [...new Set([...areas, ...paths.map(appSegment).filter(Boolean)])];
  const chosen = new Set();
  for (const area of new Set(paths.flatMap(path => areasOf(path, named)))) {
    for (const spec of specsOf(area, specs)) if (!skip.has(`tests/${spec}`)) chosen.add(spec);
  }
  const all = [...chosen].sort();
  const known = Object.values(times).sort((a, b) => a - b);
  const middle = known.length ? known[Math.floor((known.length - 1) / 2)] : 1;
  const seconds = spec => times[spec.file] ?? middle;
  const planned = files => shardSeconds(files.map(file => ({ file, tests: 1, parallel: false, firstRun: false })), seconds, lanes);
  let run = all;
  for (let count = 2; planned(run) > budget && count <= all.length; count += 1) run = shardFiles(all, times, count, lanes)[0];
  const kept = new Set(run);
  return { run: run.map(spec => `tests/${spec}`), left: all.filter(spec => !kept.has(spec)).map(spec => `tests/${spec}`) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'plan') {
    console.error('usage: node scripts/area-specs.mjs plan [<specs stage list, -z>] < <git diff --name-only -z>');
    process.exit(2);
  }
  const list = text => text.replace(/\0$/, '').split('\0').filter(Boolean);
  const paths = list(readFileSync(0, 'utf8'));
  const repeated = process.argv[3] ? list(readFileSync(process.argv[3], 'utf8')) : [];
  const { run, left } = selectSpecs(paths, { repeated });
  console.log(run.length ? `The areas this change touches run ${run.length} browser spec file(s) once: ${run.join(' ')}` : 'This change touches no app area with browser specs.');
  if (left.length) console.log(`Past the stage's ${BUDGET_SECONDS / 60} minutes, left to Full suite after merge: ${left.join(' ')}`);
  const lines = `area-specs-run=${run.length > 0}\narea-specs=${run.join(' ')}\narea-specs-left=${left.join(' ')}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}
