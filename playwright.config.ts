import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { defineConfig } from '@playwright/test';
// Offline by default (#266): the runner, its workers and the servers below refuse outside connections and name the host.
import { freshLog, nodeOptionsBefore, ownsLog } from './tests/offline.mjs';
// One log of refusals per run, which every process the run starts writes to; the teardown fails the run naming each.
// The runner owns its log, unless it inherited one from the process that started it.
if (!process.env.TEST_WORKER_INDEX && !ownsLog()) freshLog();
import { appOrigin, lanes, mailHostOf, originOf, photosHostOf, planBoardKey, receivingDomain, receivingSecret, serverLogOf } from './tests/lane.mjs';
// One log of the routes every fake Engine of the run was asked for (#842), which the teardown reads for a Card deleted.
import { routesLog } from './tests/engine-routes.mjs';
// The screens that moved to the Device app, whose specs run through both doors (#5783).
import { deviceDoor, serversAlone, throughBothDoors } from './tests/doors';
// The merge queue's run leaves out the tests of tests/quarantine.json (#2747); every other run runs them.
import { queueGrepInvert } from './scripts/quarantine-list.mjs';
routesLog();
// First run opens only with the install's setup code (issue #50). The web server and the test workers inherit this one.
process.env.SETUP_CODE ||= randomBytes(32).toString('hex');
// Each run's spec files restore the seed before they start (tests/fresh-seed.ts); the workers inherit this run's name.
process.env.GTMWORKS_TEST_RUN ||= randomBytes(8).toString('hex');
const hostedElsewhere = process.env.GTMWORKS_HOSTED_ELSEWHERE === 'true';
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  // The Plan board Add-on's modules load as written, never compiled to CommonJS (#3538, #5340): Playwright keeps a compiled
  // copy for the whole run, and a later spec's native import of the Add-on's store was handed it, with none of its names.
  build: { external: ['**/addons/plan-board/**'] },
  // By its own address: tests/playwright-projects.test.mjs loads this config from a folder of its own.
  globalTeardown: join(__dirname, 'tests/offline-teardown.ts'),
  // A test whose failure fails the queue's groups of 2 pull requests is skipped in the queue's run only, until its fix merges
  // (#2747): GTMWORKS_QUARANTINE=true is set by ci.yml for a group of the merge queue, and by no other run.
  grepInvert: queueGrepInvert(),
  testIgnore: '**/proxy/**', // the production-shaped suite has its own config (playwright.proxy.config.ts)
  timeout: 60000,
  // One worker per lane, each on a whole stack of its own (tests/lane.mjs, #69): spec files run side by side and never
  // share data; the tests inside one file still run in order. CI sets GTMWORKS_TEST_LANES; a local run has one lane.
  workers: lanes,
  // CI retries a failed test once; Playwright reports one that then passes as flaky. Local runs never retry.
  retries: process.env.CI ? 1 : 0,
  // An expectation waits 10 s in CI and Playwright's own 5 s here (#746). A CI shard runs four lanes on a runner of four
  // CPUs, where every page a test opened rendered the ten pages its links prefetched in full until #771 (lib/link.tsx now
  // prefetches only on intent) and reads each face's state (agent_face_states, #707): a Send, a Remove or an Approve
  // answered in 5-6 s there, just past 5 s, while it answers in under one on a lane alone (that cost is #754). The measured budgets have their own job and
  // limits (#69, #257).
  expect: { timeout: process.env.CI ? 10000 : 5000 },
  use: { baseURL: appOrigin },
  // Lane 0 builds the app and serves it; every other lane serves that build on its own port (scripts/web.sh).
  // GTMWORKS_LANE_GATEWAY (#3789, ADR 0071): every test reaches the lane through the install's own gateway, the production
  // nginx with scripts/install-nginx.conf unchanged (scripts/lane-gateway.mjs), on the lane's address; the web server
  // listens behind it. SIGTERM ends each lane so its gateway removes its containers and frees the lane's address; the
  // teardown fails the run naming each answer the gateway made itself.
  // KEEP_ALIVE_TIMEOUT=0: a lane's server never closes an idle connection itself (scripts/web-server.mjs). A test's request
  // client keeps its connections with no idle limit of its own, and one it sent on just as the server closed it idle
  // (Node's server does so about 6 s on) was reset: `read ECONNRESET`, three times in the Plan board's tests (#1887). A
  // browser sends such a request again; a test's client does not. Each test's contexts close their connections at its end.
  // GTMWORKS_TEST_CLOCK and GTMWORKS_WORKER_PASSES (#2753, lib/test-hooks.mjs): a test moves the lane's server clock on and
  // waits on its worker's passes (tests/server-time.ts) instead of waiting real time; no install sets either.
  // A local run first checks that the lane's database has every migration of the tree and that its Auth names the lane's
  // address as its tokens' issuer (scripts/lane-migrations.mjs, #3459, #3814): either fault stops the run before the build,
  // naming it and `GTMWORKS_LANE_GATEWAY=true LANE=<n> scripts/local-db.sh`, on the terminal, since only what comes before
  // the log's redirect reaches it. CI builds a fresh database for each run and skips the check.
  // NO_COLOR: a lane's log is a file, read line by line as an install's container log is. Next 16 dims, with colour codes
  // wherever colour is on (CI is), what a page writes after its render ended, as its `after()` log lines are; plain, each
  // event line stays one JSON object (docs/production-logs.md, #2886).
  webServer: Array.from({ length: lanes }, (_, n) => ({ command: `node scripts/lane-migrations.mjs ${n} && mkdir -p playwright-report && LANE=${n} bash scripts/web.sh production > ${serverLogOf(n)} 2>&1`, url: `${originOf(n)}/sign-in`, reuseExistingServer: false, timeout: 240000, gracefulShutdown: { signal: 'SIGTERM', timeout: 15000 }, env: { GTMWORKS_LANE_GATEWAY: 'true', NO_COLOR: '1', GTMWORKS_BUILD_NODE_OPTIONS: nodeOptionsBefore, GTMWORKS_TEST_CLOCK: 'true', GTMWORKS_WORKER_PASSES: 'true', KEEP_ALIVE_TIMEOUT: '0', META_ADS_CLIENT_ID: 'e2e-meta-app-id', META_ADS_CLIENT_SECRET: 'e2e-meta-app-secret', PLAN_BOARD_PHOTOS_KEY: 'e2e-photos-key', PLAN_BOARD_PHOTOS_ADDRESS: `http://${photosHostOf(n)}:8645`, PLAN_BOARD_IMPORT_FILES_ADDRESS: `http://${photosHostOf(n)}:8646`, PLAN_BOARD_IMPORT_HOSTS: 'boards.example', PLAN_BOARD_EMAIL_SMTP: `smtp://${mailHostOf(n)}:2525`, PLAN_BOARD_EMAIL_FROM: 'Plan board <plan@e2e.example.com>', PLAN_BOARD_RECEIVING_DOMAIN: receivingDomain, PLAN_BOARD_RECEIVING_SECRET: receivingSecret, PLAN_BOARD_KEY: planBoardKey, PLAN_BOARD_MAP_TILES: `http://${photosHostOf(n)}:8647/{z}/{x}/{y}.png`, PLAN_BOARD_MAP_ATTRIBUTION: '© OpenStreetMap contributors', PLAN_BOARD_MAP_SATELLITE: `http://${photosHostOf(n)}:8647/sat/{z}/{x}/{y}.png`, PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION: 'Imagery © Lane fake', PLAN_BOARD_MAP_SEARCH: `http://${photosHostOf(n)}:8648` } })),
  // Playwright's own reporters only: CI uploads the HTML report, the GitHub reporter marks failures and flaky tests on
  // the run, and ci.sh asks for the JSON one for the measured budgets the budgets job reads back (#257, #805). The report keeps a folder of its own, since the
  // servers write their logs to playwright-report/.
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/html', open: 'never' }], ...(process.env.CI ? [['github'] as const] : []), ...(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ? [['json'] as const] : [])],
  projects: [
    // Playwright starts a teardown project only after its setup and everything depending on it have finished, retries
    // included, and starts it even when they failed; a dependent project is skipped instead. So each group is the
    // teardown of an empty anchor: `functional` of `functional-anchor`, `measured` of `measured-anchor` and `first-run`
    // of `seeded`. The order is functional, device, alone, measured, first run, and a failure in one group hides none of the next.
    { name: 'seeded', testMatch: /^$/, teardown: 'first-run' },
    // The navigation time budgets are measured with the machine to themselves (#69): `measured` runs alone after every
    // functional test, and before first run.
    { name: 'measured-anchor', testMatch: /^$/, dependencies: ['seeded'], teardown: 'measured' },
    // The chat's open time is measured with no other browser beside it (Omar, 2026-11-18, #346): `alone` runs one worker
    // after every functional test and before the budgets, on the pull request too.
    { name: 'alone-anchor', testMatch: /^$/, dependencies: ['measured-anchor'], teardown: 'alone' },
    // The specs of the screens that moved to the Device app, once more through its door (#5783, tests/doors.ts), after every
    // functional test.
    { name: 'device-anchor', testMatch: /^$/, dependencies: ['alone-anchor'], teardown: 'device' },
    { name: 'functional-anchor', testMatch: /^$/, dependencies: ['device-anchor'], teardown: 'functional' },
    { name: 'functional', testIgnore: ['first-run.spec.ts', 'first-owner.spec.ts', 'fresh-install-journey.spec.ts', 'navigation.spec.ts', 'chat-steps.spec.ts', 'message-drawn.spec.ts', 'face-frames.spec.ts', 'settings-engine-fanout.spec.ts', 'takeover.spec.ts', '**/proxy/**'] },
    // The pictures a delivery is shown by are taken once, through the server's door: a second would write over the first (#5793).
    // The Device app's service worker (#5796) is left out here: now and then Playwright sees no request of a page one controls, and a spec's own
    // answers never come. The specs about the workers have them: device-app-offline, plan-board-notifications and agent-answers.
    { name: 'device', testMatch: throughBothDoors, grepInvert: [queueGrepInvert() ?? [], /the delivery screenshots/, serversAlone].flat(), use: { storageState: deviceDoor, serviceWorkers: 'block' } },
    // CI runs the chat's open time in a job of its own with a machine to itself, on the pull request too (#421): the
    // browser shards leave this project empty, as they leave `measured` empty (#346). The faces' frame rate is measured
    // there too, on the same quiet machine (#697), and a sent message's 200 ms draw (#1945).
    { name: 'alone', testMatch: hostedElsewhere ? /^$/ : ['chat-steps.spec.ts', 'message-drawn.spec.ts', 'face-frames.spec.ts', 'settings-engine-fanout.spec.ts', 'takeover.spec.ts'], workers: 1 },
    // CI measures the budgets in a job of their own on ubuntu-latest (`./ci.sh budgets`), on a machine no other job
    // shares; `ci.sh integration` leaves this project empty, so it still orders the projects around it.
    { name: 'measured', testMatch: hostedElsewhere ? /^$/ : 'navigation.spec.ts', workers: 1 },
    // Empty-install scenarios (first run, a first-Owner link, and the whole journey from first run, #329) mutate the whole local database and run only after seeded functional tests finish.
    { name: 'first-run', testMatch: ['first-run.spec.ts', 'first-owner.spec.ts', 'fresh-install-journey.spec.ts'] },
  ],
});
