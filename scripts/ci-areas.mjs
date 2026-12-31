import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { plannedSeconds, shardTimes } from './browser-shards.mjs';

// Which long suites a change needs (#76), as Hermes `detect` and T3 Code `Changes` decide it: each suite runs only when
// the files it covers changed. Static (lint, types, catalogues, the node unit tests) runs on every change and needs no
// entry here. Prints components=, database=, integration=, specs=, install=, smoke= and boot= lines for $GITHUB_OUTPUT.
// A pull request runs the light stage only (#2494, which replaces #2364's light browser job): the components and the
// database when their own files changed, and the specs stage when a browser spec changed; `integration` and `install`
// are `false` on a pull request whatever changed, so no browser shard, image, cloud walk or install area runs on a PR
// head, whose own full run the queue's run on the newest main would only repeat, but for the cloud walk of a change to the
// pages it opens (`cloudWalk` below, asked with --cloud-walk) and the whole suite of a change to sign-in, sessions or
// Roles (`wholeSuite` below). A change to the CI definition, `scripts/`
// or the Dockerfile gets no heavier check on a pull request either: `Full suite after merge` runs it after the merge, and a session that wants
// the whole suite first dispatches the workflow with `full=true`. With --main (a push to main, or a group of the merge
// queue, #1219) the fast gate runs unless every file is a document (#2800, decision 0175, ADR 0055): the components, the
// database, the smoke set (`smoke`, tests/smoke.json) and the app's boot proof (`boot`), and never the browser shards or
// the install proof, which run after the merge in `Full suite after merge` (.github/workflows/full-suite.yml).
// The repeated specs stage runs on a pull request only, when a browser spec changed (#2342, #2432). The navigation
// budgets are not here: they run on main only, never on a pull request (#257, #805). The `integration`
// level below still says which files the browser suite covers: `scripts/browser-shards.mjs` reads it to place a changed
// file on the specs that drive it, for `./ci.sh integration --light` run by hand.
// Accepts path arguments or git diff --name-only -z on stdin; an empty, malformed or unreadable list runs every suite
// the event runs.
const suites = {
  // Screens as components in headless Chromium (vitest.config.mts, #81): the app's screens and components, the library
  // they import (catalogues included), and the component tests and their config. The motion test (#127) draws the
  // motion table's parts with the stylesheets built through PostCSS; it no longer reads the design reference (#271). The
  // offline guard (tests/offline.mjs, #266) is loaded by both test configs.
  components: { true: [
    /^(app|components|device|lib)\//, /^tests\/components\//, /^vitest\.config\.mts$/,
    /^tests\/(motion-table|offline)\.mjs$/, /^postcss\.config\.mjs$/, /^package(-lock)?\.json$/,
  ] },
  // The database tests: migrations replayed and verified, RLS and grants (tests/db.sh, *.verify.sql, check-rls.sql).
  // The register of tables and worker loops (supabase/register.json, #1033) is read by a node test only.
  database: {
    true: [
      /^supabase\/(?!register\.json$)/,
      /^scripts\/(check-rls\.sql|schema-snapshot\.mjs|verify-db(-session)?\.mjs|local-db\.sh|local-default-privileges\.sql|bootstrap-owner\.mjs|supabase-images\.sh)$/,
      /^tests\/(db\.sh|pgtap\.mjs|verify-db-session-canary\.sql|[^/]*-migration\.mjs|bootstrap-db\.mjs|hosted-default-privileges\.mjs|sql-statements\.mjs)$/,
    ],
  },
  integration: {
    // The whole-app browser suite: the proxy suite, the image and the journeys (functional,
    // measured, first run). Its own area: the specs and their helpers, the Playwright configs, the stacks they run on
    // (every lane is built from the migrations, the stack configuration and the local default privileges), the first-run
    // reset helpers the specs import, the image the job builds and the proxy suite runs in, the seed, public/ (the app
    // serves every file there), and the code the journeys drive with no component test: server code under app/
    // (route handlers and server actions, where the server checks permissions), lib/ outside the catalogues, the worker
    // and the root files the build and server read.
    true: [
      /^app\/.+\.ts$/, /^device\//, /^lib\/(?!messages\/)/, /^worker\//, /^(proxy|instrumentation)\.ts$/, /^(next|postcss)\.config\.mjs$/,
      /^server\.js$/, /^scripts\/web-server\.mjs$/, /^tests\/(.+\/)?[^/]+\.spec\.ts$/, /^tests\/[^/]+\.ts$/,
      // tests/frame.spec.ts reads the motion table to tell a moving button from one that swaps at once (#271). The other
      // helpers the specs import, `smtp-catcher` and `ui-words` included, are placed on the specs that import them by
      // `scripts/browser-shards.mjs`, and the queue runs the whole suite (#2494).
      /^tests\/(engine-routes|lane|fake-hermes|offline|motion-table|smtp-catcher|ui-words)\.mjs$/,
      // The fake Engine's chat socket and its parts under tests/fake-hermes-socket/ (#1753): the Conversation specs
      // and the cloud walk drive them (#1819).
      /^tests\/fake-hermes-socket(\.mjs|\/)/,
      /^playwright(\.proxy)?\.config\.ts$/, /^Dockerfile$/, /^\.dockerignore$/,
      /^scripts\/(web\.sh|local-db\.sh|proxy-stack\.sh|proxy-tunnel\.mjs|ci-image\.sh|first-run-db\.mjs|local-default-privileges\.sql|supabase-images\.sh)$/,
      // The shards' split by measured time and its times (#653): a change moves spec files between shards.
      /^scripts\/browser-shards\.mjs$/, /^tests\/browser-shard-times\.json$/,
      // The cloud walk runs in CI with this area (#1221): the stack it brings up, its fake Engine and the walk itself.
      /^scripts\/cloud-(up\.sh|verify\.mjs|hermes\.mjs|session-setup\.sh)$/,
      /^supabase\/(migrations\/|config\.toml$|seed\.sql$)/, /^public\//,
      // The Plan board Add-on (#1366): every lane runs it beside its app (scripts/web.sh).
      /^addons\//,
    ],
  },
  // The browser specs a pull request adds or changes, each run ten times with no retry (#2342, #2432): only those spec
  // files, never the specs that import a changed helper — the merge queue runs those once with the whole
  // suite, and repeating a shared helper's imports ten times cannot fit the job's hour. The measured and
  // alone projects run in their own jobs (budgets, chat-open); the proxy suite runs in `integration`.
  specs: {
    true: [
      // The proxy suite has its own stack and image, and the proxy suite runs in the queue's `integration` (#2494).
      /^tests\/(?!proxy\/)(.+\/)?[^/]+\.spec\.ts$/,
    ],
  },
};
// The most browser spec files a pull request may change and still have them repeated (#2342): ten files at ten repeats is
// about a thousand test runs (the Plan board's ten specs, 960 runs, took 55.5 minutes in run 48607156510), which a slow
// runner still finishes well inside the job's 90 minutes. A change to more spec files than this, a mechanical change
// to every fixture for one, cannot repeat in any time limit: that pull request runs the whole browser suite once, in the
// queue's ten shards, and its own `check` waits for them (#2317). `./ci.sh specs` reads this number too.
export const specFileBudget = 10;
// The count alone let two slow files through (#3745): the role check and the layout walk, about 25 measured minutes
// between them, asked for ten repeats that ran out the 90 minutes every time (PR #3738, run 50475165640). So the repeat is
// also planned by the files' measured time (tests/browser-shard-times.json, as the shards plan theirs, scaled to the job's
// pace below, #3756), ten of each on the job's lanes, and a pull request past this many minutes of it runs the browser
// suite once in its shards, as one over the count does. The rule is the `area-specs` stage's (scripts/area-specs.mjs): a
// setup of about 8 minutes, and a file's measured time varies by half between runs, so 50 planned minutes stay inside 90
// at half again plus the setup.
export const specMinutesBudget = 50;
/** How many times the stage runs each spec file (`ci.sh specs`, --repeat-each=10) and on how many lanes (its GTMWORKS_TEST_LANES). */
export const specRepeats = 10;
const specLanes = 4;
// A shard's times run a little longer in the `specs` job (#3756), its lanes' start included: 1.3 times at the median of 55
// green jobs of 2026-12-21 and 22 (#4182). It was 2.4, from a time kept for the role check (950 s) that the file had long
// outgrown (2833 s), so a pull request past 8 minutes of its specs ran the whole browser suite instead of its repeats. The
// repeat plans at the job's pace, so the budget's minutes are the job's own.
export const specJobSlowdown = 1.3;
const isDocument = path => !path.startsWith('public/') && (path.startsWith('design/') || path.startsWith('docs/') || path.endsWith('.md'));

/** Whether a path belongs to a suite's area, as the levels above draw it. */
export const inArea = (suite, path) => Object.values(suites[suite]).some(patterns => patterns.some(pattern => pattern.test(path)));

/** A file a screen or route can load. */
const screenSource = path => !isDocument(path) && /^(app|components|device|lib|addons)\//.test(path);

/**
 * Whether a file is one the app is made of, so a change to it can break first run or a fresh install (#5096): what a screen or
 * route can load, the worker, what the app serves and is built and started from, and the database it is set up on.
 * @param {string} path
 */
export const appSource = path => screenSource(path) || (/^(public|worker|supabase\/migrations)\/|^(server\.js|(proxy|instrumentation)\.ts|(next|postcss)\.config\.mjs|(package(-lock)?|tsconfig)\.json|scripts\/web(-[\w-]+\.mjs|\.sh))$/.test(path) && !path.endsWith('.verify.sql'));

/**
 * Whether a pull request's change can break the cloud walk (`npm run cloud:verify`), which opens the app's main pages one
 * after another: the app's screens and routes, what they are built from, the Add-ons it passes through, and the walk's own
 * scripts. #4300 replaced words the walk waited for on Numbers and merged with the walk skipped, so main failed it. An
 * empty or unreadable list walks.
 * @param {string[]} paths
 */
export const cloudWalk = paths => !paths.length || paths.some(path => screenSource(path) || /^scripts\/cloud-/.test(path));

/**
 * Whether a change can break the app on an Engine that still runs the plugin of the main build before it (#4491,
 * scripts/plugin-before.mjs): the Engine's driver and what it is made of, the plugin, the walk, and what that Engine is
 * started from. The same on a pull request, in the merge queue and on main. An empty or unreadable list runs it.
 * @param {string[]} paths
 */
export const pluginBefore = paths => !paths.length || paths.some(path => !isDocument(path) && /^lib\/(engine\/|[^/]+\.mjs$)|^scripts\/(plugin-(before|walk)\.mjs|engine-(template\.yml|managed\.(yml|env)|ssh-sync-files\.sh))$/.test(path))
  || paths.some(path => path.startsWith('docs/engine-probes/engine-stack/'));

// Who is signed in, for how long, and what their Role reaches: every screen stands on these, so no choice of specs by a
// file's name finds what a change to them breaks.
const identityFiles = [
  // The request layer, and the pages and routes that let a person in, out, or tell them they are.
  /^proxy\.ts$/,
  /^app\/(sign-in|auth|password|forgot-password|join|first-owner|first-run|no-company|oauth)\//,
  /^app\/api\/(session|account\/sign-out)\//,
  /^app\/(session-lost|set-password-form|link-check)\.tsx?$/,
  // The session's cookie and token, the clients that carry it, and the gates that read it.
  /^lib\/(supabase|supabase-config|supabase-settings|browser-supabase|cookie-session|session-token|session-reaches-server|drawn-for|second-step|password|socket-person|company-reader)\.(ts|mjs)$/,
  /^lib\/(outside-assistant|outside-assistant-gate|plan-board-gate)\.(ts|mjs)$/,
  // Roles: what each is, and the acts that give or change one. `lib/route-permissions.mjs` and its folder are not here:
  // nearly every change to them adds a new route's row, which its own node tests hold (25 more pull requests of 560 in ten days).
  /^lib\/(member-roles|company-owners)\.mjs$/, /^addons\/plan-board\/store\/access\.mjs$/,
  /^app\/(member|add-member|invite-link|password-link)-actions\.ts$/,
];
// The same in the database, where a migration's name does not say it: a function that answers who a person is or what they
// may do, a rule on the Members' table or on the auth service's, or what the API checks before each request.
const identitySql = new RegExp([
  String.raw`\b(create|alter|drop)\s+(or\s+replace\s+)?function\s+(if\s+exists\s+)?public\.(is_\w+|can_\w+|conversation_can_\w+|agent_visible_to|session_person|check_request|check_outside_assistant|guard_member|(add_company|invite|remove)_member|\w*(invite|password|owner)_links?\w*|complete_setup|create_company_with_owner|set_install_owner)\s*\(`,
  String.raw`\b(create|alter|drop)\s+(or\s+replace\s+)?(policy|trigger)\b[^;]*?\son\s+(public\.members|auth\.\w+)\b`,
  String.raw`\balter\s+table\s+(if\s+exists\s+)?(only\s+)?(public\.members|auth\.\w+)\b`,
  String.raw`\balter\s+role\s+authenticator\b`,
].join('|'), 'i');
const readSql = path => existsSync(path) ? readFileSync(path, 'utf8') : '';

/**
 * Whether a pull request changes sign-in, sessions or Roles, and so runs the whole suite before it merges (ADR 0055, as
 * amended): on 2026-12-23 such changes were behind several red runs of `Full suite after merge`, whatever specs their own
 * runs had chosen.
 * @param {string[]} paths @param {(path: string) => string} [read] a migration's SQL, empty when it is gone
 */
export const wholeSuite = (paths, read = readSql) => paths.some(path => identityFiles.some(pattern => pattern.test(path))
  || (/^supabase\/migrations\/[^/]+\.sql$/.test(path) && !path.endsWith('.verify.sql') && identitySql.test(read(path).replace(/--.*$/gm, ''))));

const changedSpecs = paths => paths.filter(path => inArea('specs', path));

/**
 * The seconds the repeated specs stage plans for a pull request's spec files: each file ten times, each repeat whole on
 * one of the job's lanes, by the measured times scaled to the job's pace (`specJobSlowdown`); a file with none counts as
 * the middle measured one, as the shards count it (a new spec is unmeasured, and most are short). No measured times
 * plan about nothing, leaving the count to decide.
 * @param {string[]} paths @param {Record<string, number>} [times]
 */
export const specRepeatSeconds = (paths, times = shardTimes()) =>
  plannedSeconds(changedSpecs(paths).flatMap(path => Array(specRepeats).fill(path.replace(/^.*\//, ''))), times, specLanes)
  * specJobSlowdown;

/**
 * Whether a pull request's browser spec files are more than the repeated specs stage may repeat: more files than its
 * count, or more planned minutes than its budget of them.
 * @param {string[]} paths @param {Record<string, number>} [times]
 */
export const overSpecBudget = (paths, times = shardTimes()) =>
  changedSpecs(paths).length > specFileBudget || specRepeatSeconds(paths, times) > specMinutesBudget * 60;

/** How many runners share the repeats of these spec files (#4182), one for each ten planned minutes: 1, 2 or 5, so each has
 * a whole number of the ten. On one runner the layout walk's ten took 53 minutes, and its pull request waited for them.
 * @param {string[]} paths @param {Record<string, number>} [times] */
export const specRunners = (paths, times = shardTimes()) => {
  const asked = Math.ceil(specRepeatSeconds(paths, times) / 600);
  return asked <= 1 ? 1 : asked === 2 ? 2 : 5;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--spec-budget') {
    console.log(specFileBudget);
    process.exit(0);
  }
  // `true` when the spec files named (as arguments, or NUL-separated on stdin) are past the repeat's budget of files or
  // minutes: `ci.sh specs` and the classify step's `area-specs` plan read the one rule (#3745).
  if (process.argv[2] === '--over-spec-budget') {
    const named = process.argv.length > 3 ? process.argv.slice(3) : readFileSync(0, 'utf8').split('\0').filter(Boolean);
    console.log(overSpecBudget(named));
    process.exit(0);
  }
  // The `specs` job's matrix for the spec files on stdin (NUL-separated), one entry for each runner that shares their repeats.
  if (process.argv[2] === '--spec-runners') {
    const runners = specRunners(readFileSync(0, 'utf8').split('\0').filter(Boolean));
    console.log(JSON.stringify(Array.from({ length: runners }, (_, n) => n + 1)));
    process.exit(0);
  }
  // Whether the pull request of the changed files on stdin (NUL-separated) runs the cloud walk.
  if (process.argv[2] === '--cloud-walk') {
    console.log(cloudWalk(readFileSync(0, 'utf8').split('\0').filter(Boolean)));
    process.exit(0);
  }
  // Whether the changed files on stdin (NUL-separated) can break the app with the plugin of the build before.
  if (process.argv[2] === '--plugin-before') {
    console.log(pluginBefore(readFileSync(0, 'utf8').split('\0').filter(Boolean)));
    process.exit(0);
  }
  const main = process.argv[2] === '--main';
  const args = process.argv.slice(main ? 3 : 2);
  let paths = null;
  try {
    paths = args.length > 0 ? args : readFileSync(0, 'utf8').replace(/\0$/, '').split('\0');
    if (paths.length === 0 || !paths.every(path => path.split('/').every(part => part && part !== '.' && part !== '..'))) paths = null;
  } catch {
    // An unreadable list runs every suite.
  }
  const touches = patterns => paths.some(path => patterns.some(pattern => pattern.test(path)));
  // A pull request over the repeat's budget (#2317) is asked for the browser suite once, as the queue runs it, and for no
  // repeat: its own head gets a real verdict from every spec, never a stage that cannot finish.
  const overBudget = !main && paths !== null && overSpecBudget(paths);
  const whole = !main && paths !== null && wholeSuite(paths);
  for (const suite of ['components', 'database', 'integration', 'specs', 'install', 'smoke', 'boot']) {
    const patterns = Object.values(suites[suite] ?? {}).flat();
    let runs;
    if (suite === 'smoke' || suite === 'boot') {
      // The fast gate's browser smoke set and boot proof (#2800): the queue's and main's, for every change but documents.
      // A pull request keeps its light stage.
      runs = main && (paths === null || !paths.every(isDocument));
    } else if (main && (suite === 'integration' || suite === 'install')) {
      // The browser shards and the install proof run after the merge, in `Full suite after merge` (#2800), and block
      // nothing.
      runs = false;
    } else if (suite === 'specs') {
      // The repeated specs stage is a pull request's own, when a browser spec changed (#2342, #2432): a change to the CI
      // definition, `scripts/` or a test helper does not ask for it, and the queue and main never run it.
      runs = paths === null ? !main : !main && !overBudget && touches(patterns);
    } else if (whole || (overBudget && suite === 'integration')) {
      runs = true;
    } else if (main) {
      runs = paths === null || !paths.every(isDocument);
    } else {
      // The browser suite and the install proof are the full suite's (#2494, #2800): any other pull request's head runs neither.
      runs = suite !== 'integration' && suite !== 'install' && (paths === null || touches(patterns));
    }
    console.log(`${suite}=${runs}`);
  }
}
