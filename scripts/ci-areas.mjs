import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Which long suites a change needs (#76), as Hermes `detect` and T3 Code `Changes` decide it: each suite runs only when
// the files it covers changed. Static (lint, types, catalogues, the node unit tests) runs on every change and needs no
// entry here. Prints components=, database=, integration=, specs= and install= lines for $GITHUB_OUTPUT. Each suite
// prints the first of its levels whose files changed, or false; on a pull request the browser suite prints `light`
// (#2364), one job on the specs the change touches or that import it, and a change to the CI definition, `scripts/`, the
// Dockerfile, the install path or the production-shaped proxy suite's own files runs every suite (they break everything);
// the install line may name the areas a pull request runs, not only true or false (#2368). The repeated specs stage runs
// on a pull request only, when a browser spec changed (#2342, #2432). The navigation budgets are not here: they run on
// main only, never on a pull request (#257, #805). With --main (a push to main, or a group of the merge queue, #1219)
// every suite runs unless every file is a document.
// Accepts path arguments or git diff --name-only -z on stdin; an empty, malformed or unreadable list runs every suite.
// The files that break everything: the CI definition, its scripts, the app image, and the install's own path (its compose
// files, env examples, work sandbox image and the CI machine every install area runs on). A pull request that touches
// one runs the full check, as the merge queue and main do (#2364).
const everything = [
  /^\.github\/workflows\/ci\.yml$/, /^ci\.sh$/, /^scripts\//, /^Dockerfile$/, /^\.dockerignore$/, /^package(-lock)?\.json$/,
  /^docker-compose[^/]*\.ya?ml$/, /^\.env[^/]*\.example$/, /^sandbox\//, /^\.github\/actions\/install-machine\//,
  /^playwright\.proxy\.config\.ts$/, /^tests\/proxy\//,
];
const suites = {
  // Screens as components in headless Chromium (vitest.config.mts, #81): the app's screens and components, the library
  // they import (catalogues included), and the component tests and their config. The motion test (#127) draws the
  // motion table's parts with the stylesheets built through PostCSS; it no longer reads the design reference (#271). The
  // offline guard (tests/offline.mjs, #266) is loaded by both test configs.
  components: { true: [
    /^(app|components|lib)\//, /^tests\/components\//, /^vitest\.config\.mts$/,
    /^tests\/(motion-table|offline)\.mjs$/, /^postcss\.config\.mjs$/,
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
      // helpers the specs import, `smtp-catcher` and `ui-words` included, run the light check on the specs that import
      // them, where the stage does not repeat them (#2364, #2432).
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
  // files, never the specs that import a changed helper — the light `integration` job runs those once and the merge
  // queue the whole suite, and repeating a shared helper's imports ten times cannot fit the job's hour. The measured and
  // alone projects run in their own jobs (budgets, chat-open); the proxy suite runs in `integration`.
  specs: {
    true: [
      // The proxy suite has its own stack and image, and a proxy change runs the full check in `integration` (#2364).
      /^tests\/(?!proxy\/)(.+\/)?[^/]+\.spec\.ts$/,
    ],
  },
  // The Docker install, update, backup and release, on a pull request: only the install's own files (#1544), which are
  // the image and its build inputs, the install and release files and the checks it runs. The code those checks drive
  // against the real bundled Hermes (lib/ outside the catalogues, worker/, the server the image runs, the migrations
  // it applies; the browser suite only has fake engines) is not listed: it meets every install area in a group of the
  // merge queue and on main (--main), so no commit reaches main without them, and a pull request does not pay for
  // them a second time.
  // The code that starts an Agent's Turn is the one exception (#2368): the Engine driver and the socket holder
  // (lib/engine/**), the state an open Turn is kept in (lib/open-turns.mjs), and the send that opens it
  // (lib/conversation-start.mjs). Those files run only the two areas that start a Turn on a real install, agents and
  // companies: a Turn they break otherwise meets them first in a group of the merge queue, where one entry holds the
  // whole queue (#2318, 2026-12-09). The level names its areas, so the workflow's matrix runs exactly them.
  install: {
    true: [
      /^Dockerfile$/, /^\.dockerignore$/, /^docker-compose[^/]*\.ya?ml$/, /^\.env[^/]*\.example$/,
      /^scripts\/(install|check-install|get\.sh$|release-assets\.mjs$|latest-release\.mjs$|check-hermes-keys\.py$|check-rls\.sql$|verify-db\.mjs$|forged-identity\.mjs$|local-default-privileges\.sql$|ci-install-(check|lib|machine)\.sh$|engine-(template|managed)\.yml$|engine-managed\.env$|engine-(listener-address\.(py|sh)|ssh-sync-files\.sh|codex-accounts\.sh|pool-order\.sh|dashboard-theme\.(yaml|sh))$|check-engine-pool-order\.py$|company-[a-z-]+\.mjs$|install-engine\.mjs$)/,
      // The work sandbox image every Company's sandbox runs (#392, ADR 0020): its one build file and the files it adds,
      // the module that reads its pin, and the check the install job runs against the built image.
      /^sandbox\//, /^lib\/work-sandbox-image\.mjs$/, /^scripts\/check-work-sandbox\.mjs$/,
      // The Plan board Add-on's image (#1366, ADR 0045), which every source install builds and starts.
      /^addons\//,
      // The install job's profile proof (#126) and its unit test: a change to what it proves runs it.
      /^scripts\/check-install-profiles\.mjs$/, /^tests\/check-install-profiles\.test\.mjs$/,
      /^playwright\.install\.config\.ts$/, /^tests\/install\//, /^\.github\/workflows\/release[^/]*\.ya?ml$/,
      // The isolated Docker machine and the image every install area starts from (#406, #411).
      /^\.github\/actions\/install-machine\//,
    ],
    'agents,companies': [
      /^lib\/engine\//, /^lib\/open-turns\.mjs$/, /^lib\/conversation-start\.mjs$/,
    ],
  },
};
const isDocument = path => !path.startsWith('public/') && (path.startsWith('design/') || path.startsWith('docs/') || path.endsWith('.md'));

/** Whether a path belongs to a suite's area, as the levels above draw it. */
export const inArea = (suite, path) => Object.values(suites[suite]).some(patterns => patterns.some(pattern => pattern.test(path)));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
  const all = paths === null || touches(everything);
  for (const [suite, levels] of Object.entries(suites)) {
    let runs = paths === null
      || (main ? !paths.every(isDocument) : all || (Object.keys(levels).find(level => touches(levels[level])) ?? false));
    // The repeated specs stage is a pull request's own, when a browser spec changed (#2342, #2432): a change to the CI
    // definition, `scripts/` or a test helper does not ask for it, and the queue and main never run it.
    if (suite === 'specs') runs = paths === null ? !main : !main && touches(levels.true);
    // A pull request runs the browser suite light (#2364): one job, on the specs its files touch. A change to the CI
    // definition, `scripts/` or the Dockerfile still runs the whole suite, and so does the queue and main.
    if (suite === 'integration' && runs === 'true' && !main && !all) runs = 'light';
    console.log(`${suite}=${runs}`);
  }
}
