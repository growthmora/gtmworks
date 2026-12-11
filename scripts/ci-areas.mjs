import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Which long suites a change needs (#76), as Hermes `detect` and T3 Code `Changes` decide it: each suite runs only when
// the files it covers changed. Static (lint, types, catalogues, the node unit tests) runs on every change and needs no
// entry here. Prints components=, database=, integration=, specs=, install=, smoke= and boot= lines for $GITHUB_OUTPUT.
// A pull request runs the light stage only (#2494, which replaces #2364's light browser job): the components and the
// database when their own files changed, and the specs stage when a browser spec changed; `integration` and `install`
// are `false` on a pull request whatever changed, so no browser shard, image, cloud walk or install area runs on a PR
// head, whose own full run the queue's run on the newest main would only repeat. A change to the CI definition, `scripts/`
// or the Dockerfile gets no heavier check on a pull request either: the push to main runs it, and a session that wants
// the whole suite first dispatches the workflow with `full=true`. With --main (a push to main) every suite runs unless
// every file is a document, the install proof's every area. With --queue (a group of the merge queue, #1219) the fast gate
// runs unless every file is a document (#2800, decision 0175): the components, the database, the browser smoke set
// (`smoke`, tests/smoke.json) and the app's boot proof (`boot`), and never the browser shards or the install proof, which
// run after the merge.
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
    /^(app|components|lib)\//, /^tests\/components\//, /^vitest\.config\.mts$/,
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
      /^app\/.+\.ts$/, /^lib\/(?!messages\/)/, /^worker\//, /^(middleware|instrumentation)\.ts$/, /^(next|postcss)\.config\.mjs$/,
      /^server\.js$/, /^scripts\/web-server\.mjs$/, /^tests\/(.+\/)?[^/]+\.spec\.ts$/, /^tests\/[^/]+\.ts$/,
      // tests/frame.spec.ts reads the motion table to tell a moving button from one that swaps at once (#271). The other
      // helpers the specs import, `smtp-catcher` and `ui-words` included, are placed on the specs that import them by
      // `scripts/browser-shards.mjs`, and the queue runs the whole suite (#2494).
      /^tests\/(engine-routes|lane|fake-hermes|offline|motion-table|smtp-catcher|ui-words)\.mjs$/,
      // The fake Engine's chat socket and its parts under tests/fake-hermes-socket/ (#1753): the Conversation specs
      // and the cloud walk drive them (#1819).
      /^tests\/fake-hermes-socket(\.mjs|\/)/,
      /^playwright(\.proxy)?\.config\.ts$/, /^Dockerfile$/, /^\.dockerignore$/,
      /^scripts\/(web\.sh|local-db\.sh|proxy-stack\.sh|ci-image\.sh|first-run-db\.mjs|local-default-privileges\.sql|supabase-images\.sh)$/,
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
const isDocument = path => !path.startsWith('public/') && (path.startsWith('design/') || path.startsWith('docs/') || path.endsWith('.md'));

/** Whether a path belongs to a suite's area, as the levels above draw it. */
export const inArea = (suite, path) => Object.values(suites[suite]).some(patterns => patterns.some(pattern => pattern.test(path)));

/** Whether a pull request changes more browser spec files than the repeated specs stage may repeat. @param {string[]} paths */
export const overSpecBudget = paths => paths.filter(path => inArea('specs', path)).length > specFileBudget;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--spec-budget') {
    console.log(specFileBudget);
    process.exit(0);
  }
  const queue = process.argv[2] === '--queue';
  const main = queue || process.argv[2] === '--main';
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
  for (const suite of ['components', 'database', 'integration', 'specs', 'install', 'smoke', 'boot']) {
    const patterns = Object.values(suites[suite] ?? {}).flat();
    let runs;
    if (suite === 'smoke' || suite === 'boot') {
      // The queue's fast gate (#2800): the browser smoke set and the boot proof, for every change but documents. Main runs
      // the whole suite, whose shards run every spec and boot the image, and a pull request keeps its light stage.
      runs = queue && (paths === null || !paths.every(isDocument));
    } else if (queue && (suite === 'integration' || suite === 'install')) {
      // The browser shards and the install proof run after the merge (#2800) and hold no group of the queue.
      runs = false;
    } else if (suite === 'specs') {
      // The repeated specs stage is a pull request's own, when a browser spec changed (#2342, #2432): a change to the CI
      // definition, `scripts/` or a test helper does not ask for it, and the queue and main never run it.
      runs = paths === null ? !main : !main && !overBudget && touches(patterns);
    } else if (overBudget && suite === 'integration') {
      runs = true;
    } else if (main) {
      runs = paths === null || !paths.every(isDocument);
    } else {
      // The browser suite and the install proof are the queue's (#2494): a pull request's head runs neither.
      runs = suite !== 'integration' && suite !== 'install' && (paths === null || touches(patterns));
    }
    console.log(`${suite}=${runs}`);
  }
}
