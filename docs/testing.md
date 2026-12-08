# Tests: what each file guards

Every file under `tests/` keeps its row beside it, in `tests/rows/` (#69, #229): the product promise it guards, how long it
runs, the other test that also guards that promise, and the decision. `node scripts/testing-doc.mjs --print` prints those
rows as two tables, sorted by path, and `./ci.sh static` fails when a test file has no row, a row names no file, or a row
file keeps two rows for its own file. A test is removed or merged only when another test
already proves its promise, when it checks only implementation detail or wording nobody depends on, or when it re-proves a
step every other test walks through. The first-run setup link (#50), the release install and update (vault decision 0015),
contrast, and the English/Arabic direction checks are never removed.

## What runs when: how CI runs them

This section is the one place that says which check proves what and when it runs (#1222, vault decision 0100). The
workflow's header (`.github/workflows/ci.yml`), `docs/agents/checks.md` and `docs/agents/cloud-verify.md` point here and
restate none of it. A number the workflow sets (a job's time limit, the shard count, the lanes a shard runs) is written
only in the workflow, beside the run it was measured on: read it there. As Hermes and T3 Code run their CI (#76), a
first job decides what runs. Every job runs on a GitHub-hosted `ubuntu-latest` runner (vault decision 0038, #334), and a
stack's ports lie below the range the runner's kernel and Docker hand out, so nothing on the runner can hold one (#1621,
`tests/lane.mjs`).

In the merge queue and on a push to `main`, "yes" means unless every changed file is a document; on a pull request a
suite runs when its own files change, as the list below the table says.

| Check | What it proves | Pull request | Merge queue | Push to `main` | Nightly | Release |
|---|---|---|---|---|---|---|
| `changes` | which suites a change needs | yes | yes | yes | | |
| `fast` | lint, types, unused code, the catalogues, OpenAPI, the node tests, the screens as components | yes; the component step when screens, `lib/` or their tests change | yes | yes | `Time zones`: the node and component tests in two zones | |
| `database` | the schema snapshot, row-level security, grants, migrations replayed on legacy data | when `supabase/` or a database test changes | yes | yes | | |
| `supabase-images` | nothing: it warms the stacks' image cache and never fails a run | with `database` or the browser suite | yes | yes | | |
| `image` | the app image builds, once for the run | with the browser suite or the install proof | yes | yes | | |
| `integration` | the whole-app browser suite: the proxy suite, the journeys, first run | when the journeys' area changes | yes | yes | | |
| `chat-open` | the chat opens within a second; sixteen moving faces keep their frame rate | with the browser suite | yes | yes | | |
| `cloud-verify` | the main journey, walked on the dev server a cloud session uses | with the browser suite | yes | yes | | |
| `install` | the Docker install, update, backup, restore, release and one-line install, one area per entry | when the install's own files change; the code it drives meets it in the merge queue (#1544) | yes | yes | | |
| `flaky-record` | a browser test that passed only on its retry has its issue; judged by nothing | never | after the browser suite | after the browser suite | | |
| `budgets` | the measured navigation budgets; a failure opens `budget-regression` | never | never | with the browser suite | | |
| `install-measure` | the disk and memory Agent profiles take, for the README; judged by nothing | never | never | with the install proof | | |
| `check` | the one required check: every stage asked for passed (`scripts/ci-verdict.mjs`) | yes, once the body's boxes are ticked | yes | yes | | |
| `Release` (`release.yml`) | the commit's provenance, the image for both architectures, an install from the two release files alone | never | never | the main build, after CI's green push run | | a `vX.Y.Z` tag (`release-tag.yml`) |
| `Design compare` | a screen beside its design reference, as an artifact; judges nothing | when the tool or the reference changes | | | | |

A manual run (`gh workflow run ci.yml`) runs what its own bullet in the list below says.

- `changes` decides which suites a change needs (`scripts/ci-areas.mjs`, like Hermes `detect` and T3 Code `Changes`).
  A change to the CI definition itself (`ci.yml`, `ci.sh`, the area, verdict, runner and fast-runner scripts) or to `package.json`
  and its lock runs every suite; an empty, malformed or unreadable change list runs every suite; a push to `main` runs
  every suite unless every changed file is a document, and so does a group of the merge queue over the group's own
  change (#1219).
- A draft pull request runs what a ready pull request runs (#405, replacing the draft rule of #333): the database,
  browser and install suites start when their own files change, on a draft as on a ready one, and `check` is red when
  one of them failed or was skipped while its files needed it. Marking a draft ready starts nothing by itself.
  `tests/ci-draft.test.mjs` evaluates the real workflow and area script for each of these events.
- `fast` runs on every change, as one job (#258): the `node --test` files, lint, types, the unused-code check (`knip`,
  `knip.json`, as T3 Code runs it, #81), the catalogue and OpenAPI checks, and the screens as components in headless
  Chromium (Vitest browser mode, `vitest.config.mts`, `tests/components/`, in one run, no shards). The files share one
  browser tab, so each test starts with its session and local storage empty (`tests/components/fresh-storage.ts`, #1001). `./ci.sh fast`
  starts them all at once (`scripts/ci-fast.mjs`), prints each one's output whole when it ends and lists each one's
  result; `check` lists them again, so a red lint shows beside the green rest. `./ci.sh static` is the same without
  the component tests and `./ci.sh components` is the component tests alone. The job restores `node_modules` by the
  lock file's hash and Chromium by Playwright's version, each saved straight after a fresh install, so the bundler's
  own cache (`node_modules/.vite`) is never restored and the component tests always start it cold.
  Each step also writes its output as it runs to `ci-ledger/<job>/<step>.log`; a red step's output is printed last, after the step list. A cache
  miss installs the browser alone, as a hit restores it, so every run draws on the runner image's own system packages
  and fonts; the key also names the image. Outside CI the component step installs the browser itself, after the
  discovery gate. the pinned OpenAPI linter keeps an npm cache of its own (`NPX_CACHE`), restored by its version, so a hit lints offline.
  Test discovery runs first and every other step waits for it; the test runners run at a lower CPU priority, so lint
  and types keep a core each. `tsconfig.json` leaves out `test-results/`, where the node tests write sandbox `.ts` files.
  `component-imports.test.mjs` fails there in seconds when a component test's imports reach `server-only` (#218).
  The component tests run when `app/`, `components/`, `lib/` or the component tests change, and when a file the motion
  test reads changes: the motion table (with the widths and languages it is compared at) and its reader, the reference
  and `postcss.config.mjs` (#127); otherwise their step is listed as skipped.
- `database` compares `supabase/schema.sql` with the shape the migrations produce (`scripts/schema-snapshot.mjs check`, #780), and runs the migration verifications, `check-rls.sql` and `tests/db.sh` (RLS, grants, migrations replayed on
  legacy data) on one local stack, when `supabase/` or a database test file changes. The verifications run in one psql
  session, each file in its own connection and read-only transaction and reported by name (`scripts/verify-db-session.mjs`);
  a verify file is one statement with no psql command, and a canary file checks on every run that the session fails a
  failing file. The migration replays run in one pgTAP session, each reported by name (#259).
- Every lane's stack starts the services `supabase/config.toml` enables, lane 0 and the local stack
  (`scripts/local-db.sh`) included: Studio, analytics (the log services) and the edge runtime are off, as nothing uses
  them. To open Studio on your own machine, set its `enabled` back to `true` locally; do not commit it.
- The stacks' Supabase images come from one archive in the Actions cache, keyed by the Supabase CLI's version and the
  lines of `supabase/config.toml` that choose images (`scripts/supabase-images.sh`). The `supabase-images` job keeps
  it: with the key cached it only looks the key up, and after a key change it pulls the images on an empty project (no
  migrations, so a broken one cannot stop it) and saves them. `database` and a GitHub-hosted `integration` restore the
  archive when it is there and otherwise pull for themselves, without waiting; `budgets`, on main only, waits for it. A
  warm cache makes no registry call, the job never fails a run, and each job log ends with how many images the registry
  served.
- `image` builds the app image once per run, when the browser suite or the install proof is asked for, and on every
  manual run, where the profile-size measurement runs (#403, #406, #408),
  with its layers kept between runs (`cache-from: type=gha`, `cache-to: type=gha,mode=max`), so a change that leaves the
  dependencies alone restores them. It passes `NEXT_SKIP_CHECKS=true`, so `next build` repeats no lint and no type check
  `fast` already ran (`next.config.mjs`); a release image and a local build keep both. It uploads the image as the
  `gtmworks-image` artifact, kept for a day and stored uncompressed. `integration`, the install proof and the
  measurement job wait for it and load that image from the artifact: no shard and no install area builds an image of its
  own, and `check` is red when the build failed or was cancelled.
- `integration` is the whole-app browser suite: the production-shaped proxy suite, then the functional journeys and
  first run, on the image the `image` job built, loaded from its artifact (a shard builds nothing, #403). Its dependencies and its browser come from the caches the `fast` job keeps, restored by the same keys (the
  lock file's hash for `node_modules`; Playwright's version and the runner image for the browser), and a miss installs
  Chromium alone: the runner image has its system packages and fonts, so no shard downloads a browser, a package or a
  font during a run (#404). It runs as shards at the same time, as many as the workflow's matrix names (#335), each
  running the spec files `scripts/browser-shards.mjs` gives it, split by measured time (#653), on a GitHub-hosted runner
  with stacks of its own; the proxy suite runs in shard 1 only, and each shard uploads its screenshots, report and server
  logs under its own number. `check` is green only when every shard passed: with fail-fast off, the matrix's one result is red
  when any shard is (`scripts/ci-verdict.mjs`). All of it runs when the journeys' own area changes: a browser spec or
  its helpers, the fake engines, the Playwright configs, the stacks it runs on (migrations, stack configuration, local
  default privileges, the first-run reset helpers, the image the proxy suite runs in), the seed, `public/`, and the code
  the journeys drive that no component test covers. That code is the server code under `app/` (its `.ts` route handlers
  and server actions, where the server checks permissions), `lib/` outside the catalogues, `worker/` and the root files
  the build and server read. Screens alone (the rest of `app/`, `components/`, the catalogues in `lib/messages/`) start
  no browser job on a pull request (#257). Its suite runs on `GTMWORKS_TEST_LANES`
  lanes (as many as the workflow sets), one per Playwright worker:
  each lane is a whole local Supabase stack and an app server of its own (`tests/lane.mjs`, `scripts/local-db.sh`,
  `scripts/web.sh`), so spec files run side by side and never share data.
  Each functional spec file starts from the seed (`tests/fresh-seed.ts`); tests inside one file still run in order.
  The order is functional, then first run; the chat's open time, a sent message's draw and the faces' frame rate (project `alone`,
  `chat-steps.spec.ts`, `message-drawn.spec.ts` and `face-frames.spec.ts`, one worker and no other browser beside it, #346, #697) and the navigation time budgets (project `measured`) are empty here: they run in
  their own jobs with the machine to themselves (`chat-open`, #421, and `budgets`), and a failure in one group skips none
  of the next.
- `chat-open` is the chat's open time (#346, #421) with a machine to itself, on a pull request too: `./ci.sh chat-open`
  starts one lane's stack, builds the app, and runs `npx playwright test --project=alone --no-deps`, so the test in
  `tests/chat-steps.spec.ts` measures the click-to-steps time with no other browser, stack or worker beside it. The
  budget is one second (vault decision 0042) and is never raised. `tests/message-drawn.spec.ts` measures a sent message
  drawn within 200 ms of the press there too (#756); on a shard four lanes made it 204-274 ms (#1438, #1945). On the same quiet machine `tests/face-frames.spec.ts`
  measures sixteen moving faces on a CPU slowed four times: 50 frames a second or more, and no long task of their own
  (#697). A change to it runs it with the browser suite's own area,
  on a draft as on a ready pull request, and `check` is red when its job failed or was cancelled or was skipped while
  the browser suite was asked for (`scripts/ci-verdict.mjs`).
- `cloud-verify` is the product's main journey, walked as a cloud session would (`npm run cloud:verify`,
  `docs/agents/cloud-verify.md`), as a stage of its own (#1221, vault decision 0100): `./ci.sh cloud-verify` brings the cloud
  stack up (`npm run cloud:up`: the local stack with its seed, the fake Engine `scripts/cloud-hermes.mjs`, the app and
  its self-hosted worker under `next dev`) and walks first run, sign-in, a message to Lead, Numbers, the board and Apps.
  It proves the product's main journey works end to end as a person walks it, on the dev server a cloud session uses,
  which no browser spec walks whole. Its screenshots are kept with the run as `cloud-verify-screenshots`, passed or
  failed, and the stack's logs as `cloud-verify-logs` when it fails. It runs with the browser suite's own area (the
  cloud scripts are in it), on `main` whenever every suite runs and on a manual run with `-f e2e=true`, and `check` is
  red when its job failed or was cancelled or was skipped while the browser suite was asked for. A cloud session runs it
  itself only when its change touches a screen or step the journey walks (#1702).
- `budgets` is the measured navigation budgets (project `measured`, `tests/navigation.spec.ts`, #224), on `main` and
  on a manual run only, with a machine no other job shares: `./ci.sh budgets` starts one lane's stack, builds the app
  and runs `npx playwright test --project=measured --no-deps`. `check` does not wait for it (Omar, 2026-11-17, #257). A
  failure on `main` opens or updates one issue labelled `budget-regression` that names each failed budget
  (`scripts/budget-regression.mjs`), or, when none failed, quotes the end of the job's output; a green push to `main`
  closes it (#1223).
- No CI job compares a screenshot with an approved image (Omar, 2026-11-25, #805, which removed the visual lane of
  #257). A screen is held to the design system: `DESIGN.md`, the tokens and the approved reference in
  `design-reference/`. Text contrast is still measured, from the drawn styles and not from a picture
  (`tests/contrast.spec.ts`, in the functional project).
- The design system's values are checked as values (#808). `tests/design-values.test.mjs`, a node test in `./ci.sh
  fast`, holds `DESIGN.md`'s front matter and `app/tokens.css` to the same values in light and dark, the Paperclip
  values it names to the stylesheet, Tailwind and `lib/agent-look.ts`, and every stylesheet under `app/` to tokens for
  its colours, shadows, radii and fonts, past a list of exceptions that only shrinks. `tests/design-components.spec.ts`,
  in the functional project, reads every component `DESIGN.md` names from the computed styles where a screen draws it,
  in light and dark, in Arabic and English (`docs/agents/checks.md`, "The design system's values").
- Design parity is checked once, at delivery, outside CI (Omar, 2026-11-17, #257). The worker that delivers a screen
  compares it with its design in `design/` in T3's preview, motions included, at the widths and in the languages the
  design shows, and attaches the evidence (side-by-side images, and a recording for each motion) to the pull request
  that delivers it. No CI job compares a screen with `design/`, and no animation frame is sampled in CI.
- `install` is the Docker install, update, backup, restore, release and one-line install. The proof is one job of one
  matrix entry per area of the repo's proof, each on a fresh isolated Docker machine of its own and named for its area
  (#406): `install-first-install` (the first install and its repeat), `install-companies` (Companies and their Engines,
  #407), `install-agents` (Agents on their Engines, #408), `install-agents-sandbox` (an Agent's work in its Company's
  sandbox, #553), `install-backup` (backup and restore, #409), `install-backup-engines` (every Company's Engine backed up
  and restored, #553),
  `install-proxy` (the public address behind a proxy, and an Agent working a Card on the Engine's own Kanban board, moved there by #911), `install-rollback` (a failed update rolled back, #389),
  `install-update` (an update from the last release before the Engines, whose one Engine runs in the old `hermes` container, refused before it changes anything: for two Companies, an Agent on an old profile, and, since #1296, the drop whose backup cannot hold that release's Engine; it names v0.3.0 to pass through first. It stays its own area because only it installs that release, and this release has no code that moves its Engine, #1349), `install-previous-archive` (the previous release's own archive restored, #389), `install-release-update` (the latest published release, read from the releases list on every run, installed from its own two files and updated to this one, #483; and v0.3.0, the release the update area's refusal names, updated the same way whatever the latest is, its update backing the install up and checking the archive before the old board's drop, #1296, one update while v0.3.0 is the latest; the update from v0.3.0 also proves a Good morning job sent to the main Agent's team chat, #1030, and the updated Engine's dashboard in gtmworks's theme, #872, and a second update from v0.3.0 the main mark moved off the Company's own Agent: refused while no Agent is on the Company's own profile, then put back and logged once, #1096, a second install because the first update's Good morning switch reads the main Agent before this cutover puts the mark back; all three moved from the update area by #1349), `install-sandbox-update` (an install the release before the work sandbox made, with two Companies, updated to this one after an update whose second Company's sandbox does not start, #397, #479), `install-sandbox-update-failed` (that install's two updates that fail before they begin anything, split from it by #1446), `install-staged-update` (the staged removal of Agent levels' cutover, ADR 0023, and a table dropped only after a checked backup, #1295), `install-staged-update-failed` (its updates that fail after the first step, split from it by #1446), `install-sandbox-rollback` (a failed update of an install with two sandbox-enabled Companies rolled back, each Engine reaching its own sandbox over SSH again, #504, and the install recording the release that keeps serving, so backup runs with that release's files, #583), `install-sizes` (the measured sizes: idle memory, one short render at the default sandbox limits, and a render stopped at a low limit while the other Company's sandbox answers, #400), `install-engines-update` (a release that pins another Engine
  image, #389) and
  `install-one-line` (the one-line install). Each entry is one command of the repo, `bash scripts/ci-install-check.sh
  <area>`; here `./ci.sh install first-install`, `./ci.sh install companies`, `./ci.sh install agents`, `./ci.sh install agents-sandbox`,
  `./ci.sh install backup`, `./ci.sh install backup-engines`, `./ci.sh install proxy`, `./ci.sh install rollback`, `./ci.sh install update`, `./ci.sh install previous-archive`, `./ci.sh install release-update`, `./ci.sh install sandbox-update`, `./ci.sh install sandbox-update-failed`, `./ci.sh install staged-update`, `./ci.sh install staged-update-failed`, `./ci.sh install sandbox-rollback`, `./ci.sh install sizes`, `./ci.sh install engines-update` and `./ci.sh install one-line` each run one
  area, and `./ci.sh install` runs the whole proof (`docs/agents/checks.md`) — and holds no check of its own, so a red
  entry's name is the area that failed and fail-fast is off: one red area leaves the others running to their end. A new area is one more
  matrix entry and one more case of the script. Every area is independent: each makes the install, its first run, the
  Companies, the archives, its local registry and its release files itself, so no area needs another to have run (#406,
  #407, #408, #409); the profile-size measurement is the `install-measure` job below. Every entry loads the one image
  the `image` job built, tagged as the source install's own compose file names (read from `docker-compose.install.yml`,
  #411), and the installer skips its build for it and says so in one line (`GTMWORKS_IMAGE_PREBUILT`, tests only); the
  update area still builds the previous release, the last one before the Engines at a fixed commit, which is a different
  image (#378, C1), so only it checks the history out in full. A job on a GitHub-hosted runner does not wait for its Docker machine's removal. It
  On a pull request it runs only when the install's own files change: the image and its build inputs, the install
  and release files and its own checks (#1544). The code it drives against the real bundled Hermes (`lib/` outside
  the catalogues, `worker/`, `next.config.mjs`, `server.js`, the migrations it applies) meets every area in a group of
  the merge queue and on a push to `main`, so no commit reaches `main` without them. A pull request whose change
  breaks an area is removed from the queue, and its session reads that group's run. Before #1544 such a change ran
  the areas on the pull request and again in the queue; with 20 jobs at once that left the queue's own runs waiting
  past their time limit (2026-12-04: one merge in six hours).
  Its profile proof (#126) runs on the pinned Engine: two Companies with a main and a second
  Agent each, every Agent on its own profile and every Company on its one shared space, the tools off and a Run on a
  shared space refused, memory and a shared Skill reaching only the first Company's Agents, a key set for one Company
  only, and the database refusing a row of one Company that names the other's profile. Every line is a name, a state or
  a count (`lib/install-proof.mjs`), and the secrets scan that follows covers every Engine.
- `install-measure` is the profile-size measurement (#126, #400): twenty more Agent profiles in one Company, ten with
  the Engine's bundled Skills and ten without; it prints each one's seconds to be ready, the Engine container's memory
  around them, the disk one profile takes with and without its Skills, and one line of numbers. It is no check a pull
  request needs, so it runs on a push to `main` and on a manual run only, never on a pull request, like the navigation
  budgets (#408, Omar, 2026-11-19); `check` does not wait for it. It makes the install and the two Companies its prepare step
  reads on a fresh isolated Docker machine of its own, and loads the run's one image. The numbers the README states come
  from its log, line `capacity: …`.
- A manual run (`gh workflow run ci.yml --ref <branch>`) runs the fast job and the database; the browser suite and the install
  run only with `-f e2e=true` and `-f install=true`, both off by default (like Hermes `e2e` and `e2e_upgrade`). The
  profile-size measurement and the image it loads run on every manual run.
- `check` is the one required check (like Hermes `all-checks-pass`): a suite `changes` did not ask for passes only when
  it was skipped; one it asked for must succeed; a failed or cancelled stage is red; it lists each step of the fast job
  and every step must succeed (`scripts/ci-verdict.mjs`). The install proof is one stage (#406): its matrix is red when
  any area failed or was cancelled, and it passes skipped only when the install proof was not asked for. The chat's open
  time is one stage too (#421): it passes skipped only when the browser suite was not asked for. The
  profile-size measurement is no stage: `check` never waits for it (#408). On a pull request, `check` first fails a
  body that leaves a box unticked (`scripts/pr-body-ticked.mjs`, #1332): the ticket's acceptance list, the Hermes
  charter included, is ticked before it opens. It reads the body the event carried, so a body ticked later is read by
  the next push.
- Every test runs offline (#266). `tests/offline.mjs` holds one table of what is local: `localhost`, the special-use
  names `.localhost`, `.test`, `.example` and `.invalid` (RFC 6761, never delegated), loopback and unspecified
  addresses, and Unix sockets; everything else is outside, `example.com` and private LAN addresses included. `npm test`
  and `ci.sh static` load it before every node file, and it adds itself to `NODE_OPTIONS` by its own address, so every
  node process a test starts carries it, from any folder; a connection to an outside host is refused naming the host,
  and under `node --test` a process that swallowed the refusal still fails. Both Playwright configs and
  `vitest.config.mts` load it in their runner, and the worker and server each browser lane serves load it too (the
  build, which fetches the Google fonts, does not). Every refusal of a Playwright run, by any process it started, goes
  to the run's own log, and the configs' global teardown fails the run naming each host and the process, so a server
  that swallowed one still turns the run red; under `node --test` each file reads the log its own children wrote, and
  fails the same way. The process that made a log removes it when it exits.
  In the browser, `tests/offline-browser.ts` (through `tests/fresh-seed.ts`, `first-run.spec.ts` and
  `proxy/production-shape.spec.ts`) and `vitest.config.mts` launch Chromium behind a proxy nothing answers, which every
  local name bypasses, so every outside request, WebSocket and redirect hop fails; nothing is routed, since routing
  turns off the browser's cache and changes the headers a test reads. Each context reports the outside addresses it
  tried: a test fails naming each host, and one a hook tried is kept for the worker, with the test before it, and fails
  the worker when it ends. `tests/components/offline-setup.ts` fails a component test the same way. Name lookups are
  not guarded. The install suite, which drives a real install on purpose, is not guarded, nor yet the containers' network.
  `provider-hosts.test.mjs` fails `static` when a tracked file under `tests/` names a real model provider host
  (`scripts/provider-hosts.mjs`): tests talk to the fake engine, the fake Hermes or the install proof's fake provider.
- The nightly `Time zones` workflow (`time-zones.yml`, #266) runs the node tests (`npm test`) and `./ci.sh components`
  under `TZ=Africa/Cairo` and `TZ=America/Sao_Paulo`. The day boundary is checked with fixed instants in the runner's
  zone, so it holds whatever the hour; the run is set for an hour when Sao Paulo is still on the day before Cairo and
  UTC, so code that reads the real clock also meets a date that differs from UTC's. It writes each zone's local start and end, whether the run crossed local midnight and each step's outcome
  to the job summary. It holds `contents: read` only and reads no secret. Day boundaries are checked with
  `tests/clock.mjs` in the runner's own zone (`sidebar.test.mjs`), so the same check meets a different midnight in each
  zone. A change to the workflow or its test runs it on its own pull request.

Every job has a time limit (#1635). A job of the full check has a ceiling for a hang, not a limit near its own time:
well clear of the slowest green run of any job on `main`, so a job is never cancelled for being slow: a slow run is not
a wrong one (#1558, Omar, 2026-12-04). Until then each job had a limit near its own minutes (#410), and on 2026-12-04
that limit ended healthy install areas and emptied the merge queue (#1446). With no limit at all GitHub's own, six
hours, applied: on 2026-12-05 a hung `fast` job of a push to `main` held every later push to `main` behind it in its
concurrency group, each cancelled before a job started, and a hung job in a group of the merge queue would hold every
pull request behind it as long (#1635). A job that reaches its ceiling ends as cancelled, and `check` is red.
`tests/ci-budgets.test.mjs` fails when a job has no limit, or a job of the full check has one under the ceiling. Each
limit is written in `.github/workflows/ci.yml` and nowhere else. Inside `fast`, `scripts/ci-fast.mjs` has a limit of
its own that ends before the job's: a step still running then is stopped and red, and the job's log lists
the processes still running under it, so a hung test file is named, which the six-hour run's log could not do, since
a step's output is printed when it ends.

A pull request that changes only screens runs the fast job with its component tests; its look is held to the design
system and checked once at delivery, with no screenshot compared in CI (#805). A change to the journeys'
area builds the app image once and runs the whole browser suite on it. The install proof runs on a pull request only
when the install's own files change (#1544): `lib/` outside the catalogues, `worker/`, the server and the migrations
meet it in a group of the merge queue. Screens alone get their journeys and install proof there too and on `main`,
where every group and every push runs every suite unless every file is a document.

The tests that guard money, sign-in, permissions and Company isolation run as follows:

- The node tests in `static` (for example `route-permissions.test.mjs`, `hermes-usage.test.mjs`, `password.test.mjs`)
  run on every change.
- The database tests (row-level security, grants, the migration verifications, `tests/db.sh`) run in `database` when
  `supabase/` or a database test file changes.
- The browser specs (for example `conversations.spec.ts`, `agent-visibility.spec.ts`, `password.spec.ts`,
  `usage.spec.ts`, `proxy/production-shape.spec.ts`) run in `integration` when the journeys' area changes. That area
  includes the server code under `app/` and `lib/` outside the catalogues, where the server checks roles and the caller's
  Company.
- Every push to `main` runs all three, and a manual run with `-f e2e=true` runs the whole browser suite.

## The merge queue (#1219)

`main` takes pull requests through GitHub's merge queue (vault decision 0100): the `main` ruleset requires it since
2026-12-03, with squash its only method. So `main` only holds a result tested together: two pull requests that each
pass alone, such as two migrations with one version (#1071), no longer both merge.

- CI runs for each group (`merge_group`) by a push's rule: every suite unless every file of the group's change is a
  document. A group's change is its own entries only: its base is the head of the group ahead of it.
- `fast` (the static checks, the node tests and the component tests) runs on every group, on the whole combined tree.
- `check` and its verdict are the same; the budgets, the profile-size measurement and the release run on a push to
  `main` only.
- A release is proven only by a green push run on `main` for its exact commit, never by a group's run
  (`tests/release.test.mjs`). The push that moves `main` to a group's head runs for that head only, so a commit inside
  a group of several, or of a group that merges with the group behind it, may have no push run to prove it (#1324).
- A pull request's own run is unchanged.

The record of the first pull request through the queue, and of the drill that proved two colliding pull requests
cannot both merge, is `docs/merge-queue-drill.md` (#1342).

The queue's numbers, from the 15 full runs (39 jobs each) among the 30 latest green pushes to `main` (runs 46802213098 to 47022634685), timed from the run's creation to `check` done, so the wait
for a runner counts as the queue counts it: 19.8 min at the median and 72.9 min at the longest:

| Setting | Value | Why |
| --- | --- | --- |
| Merge method | squash | as every pull request merges today |
| Groups built at once | 2 | a full run is 39 jobs and the free plan runs 20 at once, and each merge from the queue starts another full run on `main`: a third group would only wait for runners and slow the two ahead |
| Group size | 1 to 5, no wait for a fuller group | a lone pull request starts at once; a red group removes the failing pull request and runs again every group built after it, so a larger group costs more reruns than it saves |
| Status check timeout | 360 min | since 2026-12-04: at 110 min a group that waited for runners was removed with `checks_timed_out` before its checks had run (#1405, #1416) |
| Only merge non-failing pull requests | on | a group whose `check` is red removes its pull requests |
| Branches must be up to date | off | the queue tests the combined tree; with 14 pull requests open, each merge would rerun all the others (vault decision 0100) |

## The stability targets (#1222)

CI is built for stability, not for speed or cost (vault decision 0100). Two targets, each read over the last 7 days
from GitHub's own runs, with no report, ledger or schedule of its own:

| Target | Read as |
|---|---|
| `main` is red in at most 5% of its runs that end with a verdict | the CI runs of a push to `main` that failed, out of those that failed or succeeded; a cancelled run has no verdict |
| At most 5 re-runs a week go green with no new commit | the CI runs, of any event, whose latest attempt started in the week, is not their first, and succeeded: a re-run runs the same commit. A run is counted by its latest attempt, so one green attempt run again to red counts as not green |

Both from one listing of CI's runs, run from a checkout (`gh api` fills in `{owner}/{repo}` from it). It lists the runs
created in the last 37 days, as GitHub allows a run to be run again for 30 days after it was made: the first target
counts the runs created in the week, the second the runs whose latest attempt started in it. GitHub returns at most
1,000 runs for one filtered listing, so the runs are listed one UTC day at a time, and a day past that, or a page that
cannot be read, stops it with no reading: a part of the listing never reads as the whole.

```sh
(
week=$(date -u -d '7 days ago' +%Y-%m-%dT%H:%M:%SZ) runs=$(mktemp)
for back in $(seq 0 37); do
  day=$(date -u -d "$back days ago" +%Y-%m-%d) page=1
  while :; do
    out=$(gh api -X GET 'repos/{owner}/{repo}/actions/workflows/ci.yml/runs' -f "created=$day" -f per_page=100 -f page=$page \
      --jq '"\(.total_count)", (.workflow_runs[] | "\(.event) \(.head_branch) \(.run_attempt) \(.conclusion) \(.created_at) \(.run_started_at)")') \
      || { echo "page $page of $day's runs could not be read: no reading" >&2; exit 1; }
    [ "${out%%$'\n'*}" -le 1000 ] || { echo "$day holds more runs than one listing returns: no reading" >&2; exit 1; }
    rows=$(printf '%s\n' "$out" | sed 1d)
    [ -n "$rows" ] || break
    printf '%s\n' "$rows" >> "$runs"; page=$((page + 1))
  done
done
awk -v week="$week" '$1 == "push" && $2 == "main" && $5 >= week { red += $4 == "failure"; verdict += $4 == "failure" || $4 == "success" }
  END { printf "main red in %d of %d runs with a verdict: %.1f%%\n", red, verdict, 100 * red / verdict }' "$runs"
awk -v week="$week" '$3 > 1 && $4 == "success" && $6 >= week { n++ } END { printf "re-runs green with no new commit: %d\n", n }' "$runs"
)
```

The first reading, on
2026-12-03 for the 7 days before, is written on #1222. The 8 minutes from push to green of the older decisions are still
measured, and no longer decide the shape of CI.

## Every suite, before and after (#76)

This table is the record of #76; what runs today is the table under "What runs when".

Minutes are the median job time over the last 10 completed pull request CI runs before this change (runs 43608434472 to
43652702879, 14 November 2026; a cancelled or early-failed run is left out of a job's median). Inside `integration`,
the parts are timed from run 43642299138.

| Suite | Layer | What it guards | Before | After | Decision |
|---|---|---|---|---|---|
| changes | classification | which suites a change needs | 0.1 min, every run (decided only docs-only and install) | 0.1 min, every run; decides database, browser and install | keep; one area script replaces `docs-only.mjs` and `install-related.mjs` |
| components: Vitest in headless Chromium (tests/components/) | screen components | the composer's sending, retry and stop rules in both languages; an Agent's face | none | `app/`, `components/`, `lib/` or its tests; every `main` push | new (#81); with them, screens alone run only the compared screens from the browser suite (#213) |
| static: lint, types, knip, catalogues, OpenAPI, node --test | fast, unit | rules in `lib/`, routes and permissions tables, wording, workflow and release files; no unused file, export or dependency (knip, #81) | 1.6 min, every run | 1.6 min, every run | keep |
| database: *.verify.sql, check-rls.sql, tests/db.sh (pgTAP, migration replays) | database | row-level security, grants, company isolation, migrations on legacy data | 1.5 min inside `integration` (plus the stack start), every non-document PR | own `database` job, when `supabase/` or a database test changes; every `main` push | moved to its own job; never removed (isolation and permissions) |
| proxy suite (tests/proxy/) | whole-app browser | sign-in, settings and invitations behind an https proxy | 0.7 min inside `integration`, every non-document PR | inside `integration`: the journeys' area, `main`, or `e2e` input; not for screens alone (#213) | gated |
| browser suite (playwright test on lanes of their own: functional, measured, first run; the chat's open time in its own `chat-open` job, #421) | whole-app browser | journeys, the 72 approved screens, the chat's open time, navigation budgets, first run | 13.3 min of `integration`'s 22.2 min (stack start 4 min, image 2.7 min), every non-document PR | inside `integration`: the journeys' area, `main`, or `e2e` input; screens alone run only the screens (`visual`, #213); the chat's open time in `chat-open` | gated; screens alone run the comparisons only (#213) |
| image health (scripts/ci-image.sh) | whole-app | the built image serves health and runs its worker | inside `integration` | inside `integration`, not for screens alone (#213) | gated with it |
| install | install end-to-end | install, repeat, backup, restore, release update, one-line install, rollback, Agents and their profiles | 15.2 min, PRs touching install files, `lib/`, `worker/` or the app build, every `main` push | its own files and `lib/` outside the catalogues, `worker/`, `next.config.mjs`, `server.js` (the code it drives against the real Hermes); every `main` push; or `install` input | gated as before on a PR; `app/` and `components/` alone still skip it |
| install-measure | install measurement | the disk and memory twenty Agent profiles take, printed for the README | inside `install`, 85 s of every install run | its own job on a push to `main` and on a manual run only, never a pull request, no stage of `check` (#408) | moved off the pull request's path (Omar, 2026-11-19) |
| compare-failures, flaky-tests | our own CI tooling | names failures inherited from main; files an issue per flaky test | 0.1 to 0.2 min after `integration` | none | removed (#81): Playwright's HTML report (uploaded by `integration`) and GitHub reporter show each failure and mark each flaky test |
| check | summary | the one required check | 0.1 min | 0.1 min | keep; judges every stage asked for |
| design-compare.yml | design tool | a screen against the design reference | its own paths, or by hand | unchanged | keep |
| visual-baselines.yml | tool | refreshed the visual lane's approved images | by hand | none | removed with the visual lane (#805) |
| visual lane (`visual` job: `visual-lane.spec.ts`, its guards, 52 approved images, a pinned renderer) | compared screens | 14 key screens byte for byte, on `main` (#257) | its own job on `main` | none; the navigation budgets keep the job as `budgets`, and contrast moved to `contrast.spec.ts` | removed (Omar, 2026-11-25, #805): screens are held to the design system |
| release.yml install test | release | the release installs and updates from its two files | per release | unchanged | keep |

## Removed tests

| Removed | Why | Still covered by |
|---|---|---|
| `hermes-usage.test.mjs` "a completed run carries the input and output tokens Hermes reported" (#81) | Duplicate: the same `readRun` and token parsing are asserted for a completed run elsewhere. | `hermes-runs.test.mjs` "a run is read as pending until Hermes reports its terminal status, output and session" (usage `{input:14000,output:12}`), and `engine.test.mjs` "the Hermes driver reads a slow run as running, then completed with the reply, session and usage". |
| `hermes-usage.test.mjs` "a run Hermes no longer knows is lost, with unknown usage" (#81) | Duplicate: a cleared run and an unknown id take the same 404 path in the fake and in `readRun`. | Lost with unknown usage: `hermes-runs.test.mjs` "a run Hermes no longer knows is read as lost, not as unreachable". A 500 read as unreachable: `hermes-runs.test.mjs` "a run is read as pending until Hermes reports its terminal status, output and session". |
| `first-run.test.mjs` "destructive first-run helpers refuse remote app and Supabase targets" (#81) | Duplicate: every refusal and the accepted local pair are proven on the same helpers, and there also before any command runs. | `first-run-db.test.mjs` "both helpers refuse remote targets before any command executes" (remote app, remote Supabase) and "first-run reset streams SQL to local psql in a fail-fast transaction" (the local pair is accepted). |
| `app.spec.ts` "landing and screenshots of every charter route" | Its only check was where a person of several companies lands after signing in from the sign-in page; the rest wrote unchecked screenshots. | Landing: merged into `app.spec.ts` "the Owner of every company lands on a Company home from the sign-in page and opens each one with no extra verification step" (the same person, the same page, the same check). Screens: held to the design system and checked once at delivery (#805; the visual lane that compared them, #257, is removed). |
| `compare-failures.test.mjs` and `scripts/compare-failures.mjs` (#81) | They tested and ran our own job that named PR failures also red on main. Playwright's own report replaces the job. | Nothing replaces the job; the HTML report artifact lists each failure of the run. |
| `flaky-tests.test.mjs` and `scripts/flaky-tests.mjs` (#81) | They tested and ran our own job that filed an issue per flaky test. Playwright's own report replaces the job. | Playwright's GitHub reporter and HTML report mark a test that passed only on its retry as flaky. |
| `playwright-journal.test.mjs`, the journal reporter and `docs/ci-test-journal.md` (#81) | They kept our own record of a Playwright run killed before its report, including the tests it never started. #81 removes that record. | Nothing lists the tests a killed run never started; Playwright's list reporter prints in the job log each test that ended. A killed run still fails `check` (`ci-verdict.test.mjs`). |
| `visual-lane.spec.ts`, `visual-lane-guards.spec.ts`, `visual-baselines.test.mjs` and their helpers (#805) | They compared 14 key screens with approved images on `main`. Of the 8 issues the lane opened from 2026-11-17, none was an unintended change to a screen (Omar, 2026-11-25). | Contrast: `contrast.spec.ts`. The look: the design system, checked once at delivery with the Design compare tool (`design/compare/`). `visual-regression.test.mjs` became `budget-regression.test.mjs`. |
| `app.spec.ts` "screenshots for unit routes" | It checked nothing beyond signing in, which every test does; it wrote unchecked screenshots. | Held to the design system and checked once at delivery (#805; the visual lane that compared them, #257, is removed). |
| `touch-diagnostics.test.mjs` and `touch-diagnostics.mjs` (#218) | They recorded and printed what the page saw during `app.spec.ts`'s touch drag on CI, which keeps no trace of a functional test. The drag now runs as a component test on the test's own clock. | `components/board-touch.test.tsx` (the swipe and the held drag). Nothing replaces the recorder. |
| `ci-verdict.test.mjs` "a draft is red when any stage that ran failed or was cancelled" (#405) | Its only distinct input was the draft flag; the verdict reads no draft state now, so it repeated the per-stage failure checks. | `ci-verdict.test.mjs` "DATABASE: a failed or cancelled run is red, even where it could have been skipped" (and the same for INTEGRATION and INSTALL), "classification and the fast job must succeed", and "a fast step that failed is red even when the job reports success". |
| `company-learning.test.mjs` "the mode is both write approvals: by itself is two offs, ask first is two ons, and one of each reads mixed" (#1483) | No mode is left to read: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `company-learning.test.mjs` "the Company's mode is applied to every Agent profile but never the shared space, and each Agent's two values read back" (#1483) | No mode is applied any more: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `company-learning.test.mjs` "the main Agent chooses its own mode on its `co-` profile, as any Agent does, and nothing is stored" (#1483) | No Agent chooses a mode: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration); the main Agent's tool refuses either approval: `plugin-learning.test.mjs`. |
| `company-learning.test.mjs` "the mode changes for the Owner only, before the Engine is asked; \"follow\", a Company-wide write here and an unknown mode write nothing" (#1483) | No Role changes a mode: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration) (refused before the Role check and before the Engine is asked, for every Role). |
| `company-learning.test.mjs` "what an Agent learned is read beside its mode: its learned Skills, and no rule or lesson" (#1483) | Renamed: no mode is read beside what was learned. | `company-learning.test.mjs` "what an Agent learned is read: its learned Skills, and no mode, rule or lesson". |
| `company-learning.test.mjs` "an Agent's own mode made during an apply of the Company's mode ends with the Engine holding that Agent's choice" (#1483) | No mode is applied, so no apply can race an Agent's own: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). The model's apply keeps its own race test in `company-apply.test.mjs`. |
| `company-apply.test.mjs` "the learning mode is both write approvals in every Agent profile, never the shared space, and a mixed profile is written whole" (#1483) | No mode is applied: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked" (the apply answers unknown, and each approval is held). |
| `company-profiles.test.mjs` "a new Agent profile starts with the main Agent's model and learning mode" (#1483) | Renamed: a new Agent starts with the main Agent's model and no write approval. | `company-profiles.test.mjs` "a new Agent profile starts with the main Agent's model, and learns by itself whatever the main Agent's profile holds"; `company-settings-apply.spec.ts` "a new Agent the main Agent makes starts with the main Agent's model and learns by itself, and its page shows its model". |
| `company-skill-page.test.mjs` "a Contributor reads the Skill's text from its Agent's own profile, with that Agent and its learning mode" (#1483) | Renamed: the page reads no mode. | `company-skill-page.test.mjs` "a Contributor reads the Skill's text from its Agent's own profile, with that Agent and no learning mode". |
| `components/skill-page.test.tsx` "one column under Steps: the Skill's name, whose Skill it is with its learning mode, and the text line by line" (#1483) | Renamed: the page names no mode. | `components/skill-page.test.tsx` "one column under Steps: the Skill's name, whose Skill it is, and the text line by line". |
| `components/skill-page.test.tsx` "Arabic draws the same one column with its own words, and a mode that cannot be read is left out" (#1483) | Renamed: no mode is drawn, read or not. | `components/skill-page.test.tsx` "Arabic draws the same one column with its own words, and names no mode". |
| `components/learning.test.tsx` "the Learning section shows the learning mode and nothing about rules or lessons" (#1483) | Renamed: the section shows no mode. | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons". |
| `components/learning.test.tsx` "the Owner applies the Company mode and picks one Agent's, each written through the settings route" (#1483) | The mode controls are removed: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" (no control and nothing sent); `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a reader below Owner sees the Company mode and each Agent's with no choice" (#1483) | No mode is shown to anyone. | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" (for a reader who manages and one who does not); `learning.spec.ts` "a Manager and a Contributor read what was learned with no control". |
| `components/learning.test.tsx` "the mode choices are one Tab stop and the arrow keys move and select them, left in Arabic" (#1483) | The mode choices are removed. | Nothing: no radio group is left on the section, which `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" checks. |
| `components/learning.test.tsx` "one Agent's mode is one Tab stop and the arrow keys move and select it; a mode it has not chosen still has one" (#1483) | The per-Agent mode is removed. | As the row above. |
| `components/learning.test.tsx` "a Company mode shows on every Agent row it was written to, and an Agent changed alone then counts as differing" (#1483) | No mode is applied, so none differs. | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a mode save that fails goes back to the mode held before it and says why" (#1483) | No mode is saved. | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a Company with an Agent whose profile cannot be read names it, and that Agent has no control" (#1483) | The section reads no profile's settings and has no control. | `company-learning.test.mjs` "what an Agent learned is read: its learned Skills, and no mode, rule or lesson" (no `/api/config` read); `components/learning.test.tsx` "what the Agents learned says when it cannot be read, or is still on its way". |
| `components/learning.test.tsx` "\"Asks first\" says a new note or Skill is held unsaved, and the page never claims to list or approve it" (#1312, removed by #1483) | "Asks first" and the Learning suggestions section are removed: no Agent holds a note or Skill back, as both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0046). | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/settings-models.test.tsx` "an Agent's page shows the learning mode its profile holds as a fact, mixed and unread too" (#1483) | The fact is removed with the mode. | `company-settings-apply.spec.ts` "after the update every Agent's page shows the model its profile holds, and nothing was written" (no learning fact on an Agent's page); the Advanced tab shows both approvals held with their reason: `agent-toolsets.test.mjs`. |

## Flaky tests (#83)

Each flaky-test issue was repeated with Playwright's own `--repeat-each=20`, then fixed at its cause, closed with the
repeat that did not reproduce it, or left open when neither. The rows up to #1284 were repeated on `main` (from #79 on)
and each was fixed or closed. The rows from #1730, #1737 on (#1887) were repeated on #1898's branch, by temporary
commits to `ci.sh` that the pull request then reverted; four of them stay open. #1752's row was repeated the same way on #1958's branch, #1943's on its own branch, and #1348 on its own pull request's branch. No test was moved, removed or loosened,
and no retry was added. The Agent page's rows (#1567 to #1723, #1949) were repeated the same way, by a temporary
`ci.sh` commit on #2030's branch that was reverted before its pull request. The #1948 rows (#1597, #1239, #1560, #1907) were repeated the same way on #1957's branch, and #1594's on its own pull request's branch. The #1945
rows (#1438 to #1880) were repeated the same way on #2041's branch, each listed test alone (`--grep`) 20 times on every shard. The #1310 and #1593 rows (#1951) were repeated the same way, by a temporary `ci.sh` commit on #1951's branch that was reverted before its pull request. The #1947 rows (#1563, #1294, #1763, #1750) were repeated the same way on #1947's branch; #1750 stays open. The #1952 rows (#1564, #1755, #1937, #1758) were repeated the same way on #1952's branch.

| Issue | Test | Root cause | Outcome |
|---|---|---|---|
| #47 | `app.spec.ts` activity times hydrate without errors | Its one failure (React #418, a hydration mismatch) was on a pull request branch before #59 whose other screens also failed; the element that mismatched was not found. | Not reproducible: 20 passed on `main`. |
| #48 | `navigation.spec.ts` drawer targets are at least 44px | The drawer was measured while it slid in (43.99998px wide under the transform). #59 made `openNavigation` wait for the slide to end. | Fixed by #59: 20 passed on `main`. |
| #56 | `navigation.spec.ts` prepared navigation budgets | Measured while functional tests loaded the same runner (211.6ms against 200ms). #69 runs the `measured` project alone after every functional test. | Fixed by #69: see the PR for the 20 runs. |
| #61 | `activity-log.spec.ts` a filter that matches nothing | The who-filter had no option for an unknown value, so after hydration it fell back to everyone and drew all rows. #59 added the "not listed" option. | Fixed by #59: 20 passed on `main`. Moved to `components/activity-log.test.tsx` (#218), which checks the option. |
| #62 | `projects.spec.ts` a project is created, a card is filed into it | The test's `save` ended on any POST's first bytes, so the next save overlapped it and the first save's form reset put back the old goal; a person could do the same with two quick saves. Separately, the board and list project filters took a choice before hydration and dropped it. | Fixed: a project row's Save is busy until its save ends, and `save` waits for it and for the action's own answer; both project filters are disabled until hydrated, as the month filter already was. |
| #64 | `app.spec.ts` touch drag moves a card on a phone | A swipe is a press unless it moves within 250ms; right after the board loaded, the page's own work delayed the first move up to 250ms on a cold runner. The drop was aimed before the drag, and on CI the board moved 218px under the held card. | Fixed: the swipe waits for the board to finish loading; the drag aims at the next list where it is at each step. |
| #70, #86 | `team-work.spec.ts` queued turns | A claim read the next turn before taking the lock a start is recorded under, so meeting a record half done it reserved the started turn again; nothing cleared that reservation, later turns waited forever and the Connection could not be removed. | Fixed in the database: `claim_conversation_turn` takes that lock before it reads (migration `20261215000000`). |
| #73 | `password.spec.ts` sign-in answers wrong and unknown alike | The seed restore met the lane's worker in a deadlock on the #69 branch before it merged; `main` restores in one transaction and repeats it after a deadlock. | Fixed by #69: 20 passed on `main`. |
| #84 | `agent-attachments.spec.ts` a run key downloads the files of its own card | CI twice reset the request client's connection (ECONNRESET). An idle client between 4.9s and 5.1s, around the server's 5s keep-alive, was answered every time, so that was not it. | Left open: no repeat reset a connection; on a host at load above 30, some repeats waited past 5s for the reply's thumbnail. |
| #746 | `main`'s browser shards, a different spec each run (agent-rules, agent-visibility, conversation-files, channel-archive, conversation-archive, card-select, board, …) | A CI shard runs four lanes on a runner of four CPUs, and every page a test opens renders the ten pages its links prefetch in full and reads each face's state for each (#707): an action answered in 5-6 s there and under 1 s on a lane alone. Two faults turned that into red runs. A file that prepares rows in its `beforeAll` restored the seed on its retry only if it passed `testInfo.retry>0` itself, so most retries met their own rows and failed with a duplicate key; and the archive specs spent their Undo toast's 6 s on slower reads before pressing it. | Fixed: `freshSeed(testInfo)` restores the seed in every worker and repeat that runs a file's `beforeAll`; the reads inside an Undo toast's time use the lane's database at once (`laneRows`), not the Supabase CLI; a toast the board raises as it opens the Card starts its time once the Card's page is shown (`board.spec.ts:124`, whose page took longer than the toast's 2.8 s); an expectation waits 10 s in CI. 10 repeats of every listed spec at four lanes: see #753. The per-render cost of face states is #754. |
| #755 | `card-select.spec.ts` a selected Card that changed meanwhile is left and named | #746 left one Supabase CLI read inside the Undo toast's time here: the card's title for the "Not archived" alert, read when the expectation was made, after the toast. On a busy shard it took the toast's time, and Undo was gone before its press, twice (run 45678780051). | Fixed: the title is read before Archive is pressed. |
| #1253 | `conversation-send.spec.ts` three quick sends: each Run is followed live in the order it was started, the middle one included | The middle Run was released as the first Run's live turn wrote its last word, before that Run ended. The fake Engine played it straight after, about 1.8 s of words, while the page still read the transcript and opened its next live read; a read that came after it ended was told only its end, so no words were written live. The row's open Runs were also read once, though the row takes a Run's id after the Engine counts its start. | Fixed: the replies are read from the transcript, the middle Run is released only once a reader follows its events (the fake's `following(run)`), and the row is polled. 6 repeats and the whole file passed. |
| #1229 | `kanban-card-edit.spec.ts` a Member renames a Card, edits its description, ticks one to-do and sets its date | The date's save was sent and answered 503 after 5.1 s, so its row never came (four traces of 30 repeats at four lanes). The fake Engine answers from the Playwright worker's own process, and the test polled the row with the Supabase CLI through `execFileSync`, which blocks that process: the route's 5 s read of the Card on the Engine timed out behind it. No fault of the product: a real Engine runs in its own process. | Fixed: the test waits on the save's answer, demands 200, then reads the row once with `laneRows`. 30 repeats at four lanes with no retry, and the whole file 4 times, passed. The same blocking poll in other specs is #1404. |
| #1722 | `conversation-live-voice.spec.ts` muting while the reply plays keeps nothing heard before it, and unmuting listens afresh for a talk over it | While the reply plays the page rolls a fresh recorder every second and keeps the two newest (`app/live-voice.tsx`, `ROLL_WHILE_SPEAKING_MS`), so a talk over it keeps its start. The test waited for exactly one recording, true only in the reply's first second; on a slow runner it first looked after the second recorder started and saw two until it timed out. | Fixed in the test, the page being right: it waits for one or two recorders, all made after the turn's own (after Unmute, since Unmute), not for an exact count, which the page never promised. Before: 1 of 8 repeats failed there with 2 recordings, the CPU slowed six times. After, at four lanes on four CPUs (a CI shard's shape), 30 repeats of the whole file: the muting test passed 30 of 30, and another test of the file failed twice, a different cause tracked in #1731; at one lane, with the muting test's CPU slowed six times, 330 of 330 passed (#1732). |
| #1237 | `engine-dashboard-refusals.spec.ts` each of the four is refused for an Owner on its route, reaches nothing of the Engine, and names where gtmworks does it | 32 retries over ten different refused acts; the HTML report shows the management count one higher than before the act (3 then 4). The test counted every request the fake Engine's management listener got, and the worker's Provider accounts pass reads each Engine's `/api/credentials/pool` there every 10 s (`worker/index.mjs`, `lib/engine/providers.mjs`): one landing in the window failed the check though the refusal reached nothing. No fault of the product. | Fixed in the test: the fake records the gate's `x-forwarded-prefix`, which every request the dashboard sends on carries (`lib/engine-dashboard.mjs`), and the test counts only those, with a read the dashboard allows shown to raise the count by one. At four lanes, a CI shard's shape (`GTMWORKS_TEST_LANES=4 ./ci.sh integration tests/engine-dashboard-refusals.spec.ts --repeat-each=20 --retries=0`), the whole file passed 80 of 80. |
| #1284 | `conversation-return.spec.ts` coming back while the Run still works shows the Agent working, and the reply goes on live with no part drawn twice | The fake Engine wrote the reply at a fixed pace (a step and four words, 700 ms apart: about 3.5 s), and the test closed the page and signed in again in a new context while it was written. On a loaded runner signing in took longer, so the Run had ended before the page came back: the face read `done`, then `idle`, and no live reply was drawn (#1720's run, and #1732's merge-queue group on both tries). | Fixed in the test: the fake Engine's `writingHold` keeps the Run working after the reply's first word until `releaseWriting(run)`, which the test calls only once the page has come back and drawn that word ("Reply") once. The rest is written at its pace, so the test still sees the reply go on live, drawn once. See #1732. |
| #1730, #1737 | `plan-board-board-menu.spec.ts` an Admin uses the board menu and sees each change as it was recorded | Three causes (#1887). Most runs read a card front's colour while the board drew it again (`["",""]`), fixed on `main` by #1691. One run's request client met a connection the web server closed as idle (`read ECONNRESET`, below). Two ran out of their 60 s opening the board again and again: each load asked the gate, with its sign-in and Role checks, for each of the page's 54 files, kept by nothing. | Fixed (#1887): the page links its files under a name made from them all (`addons/plan-board/assets.mjs`), kept by the browser for a year, so a board opened again asks for none of them; the keep-alive fix below. |
| #1765 (and #84) | `plan-board-list-menu.spec.ts` a Member uses every act of a list's menu, and one board-menu run | Playwright's request client keeps its connections open with no idle time of its own; Node's server closes one idle for about 6 s (its 5 s keep-alive and a second's grace, not 5 s), and a request sent as it closes is reset (`read ECONNRESET`). Seen once locally at a 5.97 s gap with CI's very message; #84 probed 4.9 to 5.1 s, short of it. | Fixed in the browser suite's servers (#1887): `KEEP_ALIVE_TIMEOUT=0` (`playwright.config.ts`, read by `scripts/web-server.mjs`) closes no connection for being idle. |
| #1600 | `addons.spec.ts` deleting the Plan board | The test left for the board's page as Install was pressed, before the install was recorded, and found the page missing. | Fixed in the test (#1887): it waits for the page to say the Add-on is on. |
| #1853 | `plan-board-backgrounds.spec.ts` a background replaced goes from storage | The test read `public.plan_board_file_drops` for the replaced file, and the lane's worker, every 5 s, had already deleted the file and its row. | Fixed in the test (#1887): it waits for the file to go from storage, which only its listing brings. |
| #1733, #1740 | `plan-board-checklists.spec.ts` a Member adds checklists … reorders | A checklist was dragged as soon as it was added, before its add was answered; the page ignored a move of a checklist it had not saved, so no move was sent. A person who drags a new checklist at once met the same. | Fixed in the page (#1887): a checklist not saved yet is moved, written after the add with the id it was saved with; a test holds the add's answer. An item still goes into a checklist only once it is saved: had the add failed, its move would fail too while a later change (its old checklist deleted) still went. |
| #1864 | `plan-board-card-fronts.spec.ts` a Member reads a card's front … makes separator and link cards | The page was read again about 230 ms after four cards were typed in the composer; the fourth's save was still waiting its turn and the reload ended it. | Fixed in the test (#1887): it waits for the four cards to be saved before the reload. |
| #1713, #1725 | `plan-board-board.spec.ts` a Member opens a Plan card … labels | A label renamed in the open card's Labels popover was not found under its new name (3 runs). Not reproduced in 38 repeats under CPU load, and the code read gave no cause. | Left open (#1887). |
| #1861 | `plan-board-board.spec.ts` a Member makes a board … | The board's heading was not shown after the Make a board form (1 run). Not reproduced. | Left open (#1887). |
| #1848 | `plan-board-attachments.spec.ts` a Member attaches … views an image and a PDF | Focus left the image viewer after six Tabs (1 run). Not reproduced. | Left open (#1887). |
| #1582 | `message-box.test.tsx` a refused message sends a copy of the arrow off over the button, gone 500ms later | The copy is drawn at the press and removed 420 ms later (`app/conversation-composer.tsx`, `useSendFlights`); the test looked for it only once `userEvent.keyboard('{Enter}')` came back, and on a loaded runner that round trip took 1633 ms (merge-queue job 145399935263) and 967 ms (job 145596516887), so the copy had come and gone. A person sees it: no fault of the page. | Fixed in the test: a `MutationObserver` started before the press reads each copy the moment it is added, and its absence is checked 500 ms after that moment. With 600 ms added after the press the old test failed as in CI and the new one passed; 20 runs of the file in a row in CI with no retry, by a temporary commit to `scripts/ci-fast.mjs` that the pull request then reverted: see #1956. |
| #1752 | `conversation-reactions.spec.ts` a person reacts to the reply, replaces it, takes it off, and each is where Hermes keeps it after a reload | The cause #1229 and #1404 named, in a spec written after them. Each poll of the reply's row read the Conversation's session id with the Supabase CLI through `execFileSync`, which blocks the Playwright worker's process, where the fake Engine answers. While a reaction was on its way, the route's read of the session and its `message.react` got no answer, the write failed, and the page went back to the reaction the Engine had kept, as it should. Every one of 18 failures was a poll that waited 10 s on the row from before the change, at a replacement or a removal ("Love it" over "Good", and both ways of taking a reaction off) or at a reaction. | Fixed in the test: the session id is read with `laneRowsAsync` and the spec's writes run without blocking, so nothing blocks the worker while the fake may be serving. The whole file 20 times with no retry on each of the ten browser shards at four lanes, 1,000 of 1,000 passed: run 47796897515 (#1958). |
| #1348 | `invite-link.spec.ts` pending links list their label, Role, maker and end; Cancel stops one at once; … | The test began by counting no pending link in the Team table, but the file's earlier test "an existing Member who opens a link …" leaves its link unused on purpose, so one link waits. The Team dialog draws its table only once its read answers (`aria-busy` until then), so the count of none passed while the read was still on its way and failed when the read had answered before its first look (8 CI runs, every one at `invite-link.spec.ts:204`, `Received: 1`). The page was right. | Fixed in the test: it waits for the table to be drawn, then for it to list exactly the links the database holds as waiting, each under its label (that one link after the earlier tests, none when the test runs alone). See the pull request for the 20 runs. |
| #1863, #1879 (#1943) | `conversation-rerun.spec.ts` a message with an image runs again with its image; a message of only an image is run again | All 16 recorded failures were at the first read of the Engine's session, which held no message of the person's yet (`reading 'content'` of undefined). The page draws the Agent's row working as soon as a message is sent, before the send is answered (#756, `app/conversation/record.ts`), and the test took that row for the reply. A message with an image is staged on the Engine before it is sent, so its send is answered later; on a loaded shard the session was read while the person's message was still on its way (#1943's diagnostic run: the message drawn `sending`, the Agent's row its name alone, the message in the session about a second later). No fault of the page. | Fixed in the test (#1943): it waits for the reply's words, which the Engine writes only after it holds the message, before it reads the session. Before: at four lanes in CI, 1 of 20 repeats of each test read the session while the message was still on its way (run 47796734890). After: the whole file 20 times at four lanes with no retry, 120 of 120 passed, each listed test 20 of 20 (run 47801383024). |
| #1597, #1239 | `settings-apps.spec.ts` the apps and their states are the Engine's … then all off | Opening the Connect apps sheet reads the apps again (#201), and that list reads every app that is on as `checking` until its own test answers (#898). The browser replaced the tested list with it, so the sheet showed "Checking…" and the count "0 connected" until the new tests answered. The test's wait for no "Checking…" passed on the old list, before the new one landed, and then read the sheet in between (every one of #1597's 12 runs: `"0 connected"` and `"Checking…"` received, #1948). A person met the same each time they opened the sheet. | Fixed in the page (#1948): a plain read again keeps each tested app's last state, and the count, until its new test answers (`app/company-apps-read.ts`); after a change nothing is kept. `components/apps-sheet.test.tsx` "opening the sheet reads the apps again and keeps …" failed before the fix. 20 of 20 alone and 180 of 180 in its whole file (run 47798077565). |
| #1560 | `components/settings-apps.test.tsx` every app card in the All tab shows its company's logo | The 86 logos were awaited by `expect.poll`'s default second while the whole component suite shared the runner; 85 had not loaded when it ended (#1948). | Fixed in the test (#1948): each logo's own `decode()` is awaited, which a missing or broken file refuses, so no fixed window judges them. Its file passed 20 runs of 20 after the whole component suite (run 47798077565). |
| #1907 | `plus-menu-items.spec.ts` an App waiting for its first sign-in is told beside the count, never inside it | The sidebar's count read "0 connected" for the whole 10 s: neither app's test answered in that time (1 run, no trace kept). Not the sheet's read again: this page read the apps once. | Left open (#1948): cause not found. Not reproduced: 20 of 20 alone and 140 of 140 in its whole file (run 47798077565). |
| #1630 | `addons.spec.ts` the first install … an update asks the updater for the newest version | The test played the updater and wrote the update `failed` as soon as Update was pressed. Recording the request sets the state back to `requested` unless it is already `requested` or `working` (`update_addon()`), so when the write came first, the request put it back and the page went on waiting (all 14 runs failed with "Waiting for the server to update it."). | Fixed in the test (#1950): it writes `failed` once the page shows the request recorded. The whole file passed 20 runs in a row. |
| #1892 | `plan-board-filter.spec.ts` a Member filters a board and searches their boards | Its one failure was #1888's version of the test in the merge queue, which still held the steps `main` has since split into its own test (the drop of #1878 and `page.clock`), and ran 50-60 s against 11-25 s. | Closed (#1950): `main`'s version passed 20 runs in a row. |
| #1939, #1942 | `plan-board-phones.spec.ts` on a phone a Member … drags cards, lists, items and dates | The board scrolls while a carrying finger is within 48 px of its side (`touch-drag.js`). The test counted a card 40 px in, and a list 20 px in, as on the screen; on a slow runner the finger came to rest inside the scroll zone, the board never stopped under it, and the place scrolled away (the trace shows the card found, then 120 frames of the board creeping past it). Aimed at Ideas, the carried list also chased a place that steps aside by a list's width as it passes it. Once those were fixed, 2 of 40 runs in CI (run 47981718620, shard 5) lost the first card carry another way: the test's finger reached the place it had seen a few frames late, the board had scrolled on past it meanwhile, and the finger only ever went back to the same side, so the board ran to its end. A 400 ms lag before that move fails it every time. Neither is the page's: a person lifts or moves the finger as they see it scroll, and comes back for a place they passed. | Fixed in the test (#1950): a place must be 60 px clear of the side, as the calendar's carry already was; the list is let go where it stands once it is first; and a carry that scrolled past its place comes back from the other side, slowly. Before: 28 of 111 runs failed in CI; after, 120 of 120 in a row (run 47994341475). |
| #1833, #1942 | `plan-board-notifications.spec.ts` and `plan-board-phones.spec.ts`, the push notification | A push brought by `ServiceWorker.deliverPushMessage` was not shown within 10 s (1 run left open by #1887, then 3 runs in CI, and once in 8 local runs, none with a trace). The worker was registered and active, and notifications were allowed. Not reproduced since: 60 of 60 in CI and 60 of 60 locally for the notifications test, and every passing phone run. | Left open (#1950): 120 of 120 in a row in CI after it (run 47994341475). |
| #1911 | `plan-board-checklists.spec.ts` a Member adds checklists … reorders | A checklist dragged 38 ms after it was added was not moved: no move was sent and no status said it (1 run, no trace). The add's answer redrawing the card window during the drag was tried at 1 to 420 ms and moved it every time; 40 runs in a row in CI passed. | Left open (#1950): 80 of 80 in a row in CI after it (run 47994341475). |
| #1764 | `no-model.spec.ts` a kept message with the same words as an older stored one stays after a reload | The second send's Run failed for want of a model before its send was answered, while the page's read for the next Run was still open. The answer asked to follow again; the open read then told that Run's failed end, and the follow asked meanwhile, as any new follow, took the line back and found no Run open, so nothing put it back (#1944). A person met the same order. Every recorded failure is from before #1511. | Fixed in the page by #1511, which merged while #1944 was open: the follow a send's answer asks for names its Turn, and the server tells a named Turn's end even once it ended (`lib/conversation-live.mjs`, `mine`), so that read draws the line again. `components/message-sending.test.tsx` holds both orders (#1944). Run 47974513228 at 31518d8 (shard 1 `:78` 20 of 20, shard 2 `:118` 20 of 20, shards 3–10 the whole file 140 of 140 each: 1,160 runs with no retry and no failure). |
| #1767 | `no-model.spec.ts` a failed Run's message stays in the chat, a later send is drawn beside it, and both survive a reload | Right after the send the test read the session id with `npx supabase db query` through `execFileSync`, which blocks the worker the fake Engine answers from, while the route read the Run's cause from its events under the 5 s deadline: the end was told as failed with no cause, "This reply didn't finish." (as #1229, #1404). | Fixed in the test (#1944): the read is `laneRowsAsync`. Run 47974513228, as for #1764. |
| #2077, #2085 | `no-model.spec.ts` a reply the Engine fails for no credit, a refused key or sign-in, or a missing model says why; a Member sees the same notice and line | Each first message sent from the empty chat. The Conversation page follows that message's Turn by its name, and a second follow was asked while that read was open (the sidebar's poll names the Turn as the page opens). The read told the failed end and let the name go; the read made next let the line go, as any new follow does, asked for no Turn and found none, so the message was drawn as one with no reply ("No reply", `data-outcome=no-reply`) in place of its cause. Met 6 times in 1,120 whole-file runs in #1955's first repeat (run 47967294142), at `:53`, `:78` and `:152`. A person met the same. | Fixed in the page (#1944): the read after one that told the asked Turn's own end asks for it by its name again, unless a newer send named its own (`app/conversation/engine-run.ts`, `toldOwn`). `components/message-sending.test.tsx` "a first message whose Turn failed keeps the line …" fails without it. Run 47974513228, as for #1764. |
| #1594 | `conversations.spec.ts` an Agent face hops when its tile is pressed, lifts on hover, and shows its Run thinking and then done | The face was shown done for 1520–1545 ms against the test's lower bound of 1550 (11 runs, `expect(received).toBeGreaterThanOrEqual`). `lib/live-runs.ts` started the 1600 ms done timer when it was told the Run ended well, before the render that draws done (often with the Run's reply) committed; on a busy runner that render took 55–80 ms, which came out of the moment a person sees. With the CPU slowed six times it failed 2 of 4 runs. | Fixed in the page: the timer starts in the next animation frame, after that render (`components/agent-face.test.tsx` "done lasts its 1600ms from the frame that shows it" fails without it). 20 runs in a row with no retry in CI: see the pull request. |
| #1438 (#1945) | `message-sending.spec.ts` a message sent while the Engine is slow is on screen at once, the line reads Thinking, and it is there once after the reply | Nine of its ten failures were `drawn within 200 ms of the press` at 204-274 ms, on browser shards where four lanes share the runner's four CPUs: a time budget measured on a loaded machine, the cause #56 had. The tenth read no "Thinking…": the fake Engine played the reply at once, and the Turn had ended before the line was read. Since #1935 the fake's `startDelay` slowed nothing, as a Conversation no longer starts a Run. | Fixed (#1945): the 200 ms budget, unchanged, is `message-drawn.spec.ts` in the `alone` project, the `chat-open` job with a machine to itself, as #69 moved the navigation budgets. Both specs hold the Engine's answer to the send (`beforeSubmit`, tests/fake-hermes-socket/sessions.mjs), and the functional one holds the Turn (`DELAY`) until "Thinking…" was read. 200 of 200 on the shards, 20 of 20 in `chat-open` (run 47989950060). |
| #1933 (#1945) | `conversation-socket.spec.ts` the Agent's thinking shows live, folds to how long it took … and the person's fold holds | The test let the second Conversation's Turn go once its row named a session that is not `gtmworks-…`. A new row holds none (`null`), and `String(null)` is not one either, so a read made before the send wrote the row waited 20 s on a session named `null` (52 of 200 at four lanes, run 47979116413). | Fixed in the test (#1945): it waits for the Engine's session on the row. 200 of 200 (run 47989950060). |
| #1643 (#1945) | `conversation-socket.spec.ts` Stop ends the Turn with the Engine's own stop, and Try again sends its words once more, drawn once | The cause #1229 and #1752 named. The spec read its rows with the Supabase CLI through `execFileSync`, which blocks the Playwright worker's process, where the fake Engine answers: on a loaded shard each poll took about 5 s, a send was answered after 15 s, and a Turn was not seen running within the 20 s (3 of 200, run 47979116413, trace read). | Fixed in the test (#1945): the spec reads with `laneRowsAsync` and writes without blocking. 200 of 200 (run 47989950060). |
| #1715 (#1945) | `conversation-socket.spec.ts` a Turn the Fallback model answered is one line in the Activity log, though two tabs read it | The second tab was checked for no Agent message while the Turn was held, and counted the live turn it draws working from the moment it follows the Turn (#694): a tab that learned of the Turn before the check failed it (4 of 200, the trace's snapshot). The page is right. | Fixed in the test (#1945): it counts replies, not the live turn. 200 of 200 (run 47989950060). |
| #1706 (#1945) | `chat-motion.spec.ts` in a Conversation the sent message and the reply rise once, the working line breathes, and a reload moves nothing | After the reload the check found two animations running, which it named `transition`: an Agent face's blink or glance, script animations on its eyes (27 of 200 runs logged one, run 47989950060). The check left out a face's CSS loops only, though its comment, and tests/navigation-measure.ts, leave out the whole of a face's own life (#697). | Fixed in the test (#1945): `running()` leaves out a face's own life as the measured navigation does. 200 of 200 (run 47989950060; 23 of 200 failed before, run 47979116413). |
| #1584 (#1945) | `conversation-cut-turn.spec.ts` the same turn while its Run still works is drawn as working, never as cut off | All 38 failures drew a cut or "No reply" for a Run that still worked, on the Run path of a private Conversation: the row held its Run and the worker's minute pass or the live read let it go. Not reproduced before #1935 removed that path, so the exact step was not seen. | Closed (#1945): #1935 removed the Run code of private Conversations; a Turn's working state is the Engine's own session's. No failure on `main` since; 200 of 200 on the Turn (run 47989950060). |
| #1736 (#1945) | `conversation-live-voice.spec.ts` a reply that lands before the call's own send is answered is weighed by its Run | Every failure was on the voice call's Run (`runs.filter`), the path #1935 removed; not reproduced before it. | Closed (#1945): no failure since #1935; 200 of 200 on the Turn (run 47989950060). |
| #1880 (#1945) | `conversation-send.spec.ts` a first message makes the Conversation's row, then its Run; the reply and its Step arrive live | A live read that opened after the 1.2 s Step ended was told its start and end together, so the Step was never drawn running: the test's first page on a cold server. Seen locally. | Closed (#1945): #1935 removed the test with the Run path. Its successor, "in an open Conversation a message is drawn the moment it is sent …", 200 of 200 (run 47989950060). |
| #1310 | `kanban-board.spec.ts` the board's frame and column heads are in the page's first answer, and its Cards arrive in a request of their own | The test signed in at Home, then waited for the next `/api/board` answer and opened the board. Home reads the same board for its sidebar and its own board (`app/board-read.ts`), so a read of Home's still on its way was the answer awaited, and its body went with the page left (`Response body is not available for a response that was navigated away from`, all 6 runs). A person meets nothing: the page that asks reads its answer. | Fixed in the test (#1951): the read awaited is the one the board page asked, told by its `Referer`. The whole file 20 times with no retry on each of five shards: 600 of 600 (run 47796566610). |
| #1593 | `kanban-new-card.spec.ts` a row whose task is gone from the Engine stays through a page read and is forgotten by the slow drift check | The test runs the drift check (`lib/kanban-card-rows.mjs`) in its own process, and the lane's worker runs the same check every five minutes (`worker/index.mjs`). A pass of the worker's between the task leaving the fake Engine and the test's pass forgot the row first, and the test's pass forgot none (`forgotten: 0`, 1 run). The worker forgetting it is right. | Fixed in the test (#1951): while it runs, the fake Engine refuses the worker (403) its read of the board with archived Cards (`?include_archived=true`, the drift check's read; nothing else on the page asks it there), and answers the test's own pass, which carries a header of its own (`managedFail` is given the request's headers). The whole file (serial) 20 times with no retry on each of five shards: 700 of 700 (run 47796566610; shard 8 reached the job's time limit before any test result on its first attempt, and its re-run, job 146584443351, passed 140 of 140 in 4 minutes). |
| #1563 (and `:314`) | `conversation-steer.spec.ts` a request to act offers "Allow once" … each reaches the Turn; a request left unanswered until the Engine stops waiting shows as not allowed | A decided Permission card is the live Turn's alone and leaves the thread with the Turn's end (#878, `settleEnd` in `app/conversation/engine-run.ts`, the same on socket Turns since #1511): the Engine's session keeps nothing of the request. The test read the card's outcome after its press, when the fake Engine could already have written the reply and ended the Turn, so the card was gone ("element(s) not found", the reply drawn above the box: all 6 runs, and `:294`, now `:314`, on both tries of run 47779081565). Read after the reply, the card is gone every time. | Fixed in the test (#1947), the page being right: the Turn is held after its Step (`HOLD`) until the card's outcome is read, and let go once it reached the hold (`writeOn`). `:314` also gave the Engine a 3 s wait and read the card open inside it; in #1947's first repeat (run 47994570392, 1 of 20) the card was drawn after the wait ended, already settled. The test now keeps the Engine's wait and ends it once the card was read open (`expire`, `tests/fake-hermes-socket/sessions.mjs`). 40 runs in a row in CI with no retry (run 48021928716, two shards of 20 each). |
| #1294 | `conversation-steer.spec.ts` a card answered in one tab closes in the person's other tab | On the Run API the server held a Run on the Conversation's row only once the Engine answered its start, and the test reloaded the other tab before then: it said "No reply" (run 47445153161) or drew the session's open question as closed (run 47488912775). The third run's log, on the repository's old name, can no longer be read. Since #1511 every Conversation runs on socket Turns and the server holds a sent Turn before the Engine begins it (`openTurn` in `lib/engine/turns/read.mjs`), so that window is gone. On Turns the repeats found two more (#1947). The test's polls for its Turn read the session id with the Supabase CLI through `execFileSync`, which blocks the worker the fake Engine answers from (#1229, #1404): locally at four lanes the first Turn did not begin within the poll's 20 s (5 of 20). And a person met the other: a message sent while the last Turn's end was still being read waits in the queue the person's tabs share (#1500), and the other tab handed it to the Engine. The sending tab's read then open had asked before that Turn began and found none, and when the sidebar's poll named the Turn while that read was open, the page did not follow it (`turnElsewhere`, `app/conversation/transcript.tsx`): it drew the message as "No reply", Try again offered, while its Turn worked (runs 47994570392 and 48011287085, 8 and 3 of 40, each trace's snapshot), and held 6 s locally, 3 of 4. The same tab's "Allowed once" met #1563's cause. | Fixed in the page and the test (#1947). The page asks to follow a Turn the poll names that the open read does not follow, and does once that read ends; `components/message-sending.test.tsx` "a Turn the sidebar names while a read that finds none is still open …" fails without it. The test holds the Turn while the other tab's outcome is read and reads the session id with `laneRowsAsync`. Locally at four lanes 40 of 40 after, and every Conversation spec, 242 of 242. 40 runs in a row in CI with no retry (run 48021928716, two shards of 20 each). |
| #1763 | `question-picks.spec.ts` a several-pick question … two of four picked are sent as one answer | The message was sent while the thread was still its placeholder, and the person's message was not drawn while its Turn ran (the card was): #1896's cause, fixed in the page by #1932 after both runs. | Fixed by #1932. 40 runs in a row in CI with no retry (run 48021928716, two shards of 20 each). |
| #1750 | `conversation-steer.spec.ts` the Agent's question appears as its card, a pick or typed words reach that Turn | One run: the question with no choices stayed open 30 s after the typed answer was pressed, 157 ms after its card was drawn. Not reproduced in 50 repeats under CPU load, and the code read gave no cause. | Left open (#1947): the test now checks that the box let the words go, so a repeat says whether the press was dropped or refused, or the words were sent. 40 runs in a row in CI with no retry (run 48021928716, two shards of 20 each). |
| #1565 | `settings-engine-wait.spec.ts` with every management read held until the page has drawn, each Settings page draws at once | 13 runs missed the half-second first byte by 5 to 176 ms (505-676 ms), 9 of them on an Agent's page or its Advanced settings. Three causes, measured. (1) Opening an Agent's page focuses its selected tab, and a link prepared its whole page on focus, also the page already shown: every open had the server draw the Agent's page twice. A person's every open paid the same. (2) The Agent's page waited on its reads one after another (seven round trips), read the faces' states the sidebar had just read, and asked the reader's Role again before asking whether they own the install. (3) The test loaded a page again the moment the one before had drawn, while that page sent its own reads as it woke (the board, the update check, an Agent's presence and parts), each checked for its sign-in on the server: on a loaded runner the next load was drawn among them. Timed on the server at two cores, the slow loads' first byte waited for the Shell's and the overlay's reads, which ended together behind that burst. A lane's first draw of a page was slower again: 17 of the 18 misses of one CI repeat were a lane's first test. | Fixed in the page: a link to the page shown prepares nothing (`lib/link.tsx`); Settings starts its reads at once (`app/settings-overlay.tsx`), shares the layout's reader and the sidebar's faces (`lib/company-reader`, `lib/agent-face-states.ts`) and asks only the install for the Engine dashboard's row. Fixed in the test: each page is drawn once before it is measured, and each load waits until the page it leaves has started and ended no request for half a second; the budget, the hold and the retries are unchanged, and it checks that no page opened is drawn again. At four lanes pinned to two CPU cores: before, a load's median first byte 736 to 853 ms and 3 first-byte misses in 14 runs; after, 188 to 203 ms and none in 28. CI's 20-run repeats at four lanes, before the test's change: 45, 18, 8, 6 and 2 misses in 200 as the fixes landed; after the test's change, 200 of 200 with no retry, every shard 20 of 20 (run 48011996367). |
| #1564 | `app.spec.ts` Paperclip Inter and Arabic-only Vazirmatn load locally | Home's "Waiting on you" is read in the browser after the page has drawn and says nothing until then; the test measured it at once. An empty figure's box sits at 0,0, so in Arabic its gap to its icon read -885 (all 3 runs, the same number), and in English it passed without measuring anything (#1952). | Fixed in the test (#1952): each figure is measured once it is written, and its box must have a width. 20 repeats in CI: run 47808724845, shard 1, 20 of 20. |
| #1755 | `language.spec.ts` English default … bilingual screenshots | A short calendar chip was measured before IBM Plex Sans Arabic had loaded, in the runner's fallback face (DejaVu Sans), where 1 080 of 8 572 possible titles fill their day at exactly 125.42 px, the run's number; in Plex none does (the widest is 121 px) (#1952). | Fixed in the test (#1952): each chip is measured once the face it draws in has loaded for its text. 20 repeats in CI: run 47808724845, shard 2, 20 of 20. |
| #1937, #1758 | `frame.spec.ts` Home has three parts in order …; an account menu opened while the next page is still arriving … | Sign-in opens the next page as a new document (`window.location.assign`), and `signIn` returned as soon as the address changed, before that page had arrived. #1937 read Home's parts then and found none. #1758 pressed the board link then, before the page's scripts ran: the browser loaded the board as a whole new document, which the test's hold on the page's own request never saw, so it waited out its 60 s. Its steps stop after that press; with the page's scripts held back 3 s, such a press sent a document request (#1952). | Fixed (#1952): `signIn` (`tests/sign-in.ts`) returns once the page it opened has loaded, and #1758 presses the board link once it is hydrated (`tests/hydrated.ts`). 20 repeats of each test in CI: run 47808724845, shards 4 (#1937) and 3 (#1758), 20 of 20 each. |
| #1567 | `main-agent-makes-agent.spec.ts` an Owner's ask makes an Agent that appears in the sidebar and the Agents list with its Look | The Turn that made the Agent ended before the Conversation's page followed it, and a read that found no open Turn told nothing, so the adoption the live read runs at a Turn's end never ran. | Fixed by #1935 (spec #1511): a page follows the Turn it sent by its name and its own end is told even once it ended (`app/conversation/transcript.tsx`, `app/api/conversation-live/route.ts`), so the read adopts the Agent. 20 repeats in CI: the run linked on #2030. |
| #1636 | `agent-archive.spec.ts` a Conversation idle past the limit reads as archived with the Engine's own mark | All conversations read its rows and its counts in two reads over the Engine's session-list memory, so the Engine's archived mark could land between them ("Archived 1" beside an empty list); a list drawn from a row before its session's read arrived was never read again. | Fixed (#2030): one read gives the rows and the counts, and a Conversation whose session is still being read makes the list read again (`lib/all-conversations.ts`, `lib/conversation-list.ts`). The test also sets the 7 days it reads, so it holds alone in the repeat. 20 repeats in CI: the run linked on #2030. |
| #1599 | `agent-groups.spec.ts` a Manager changes the speed in More but has no Pause or Delete | The voice's speed is drawn while its Agent's read is on its way, and a press before any section had seeded the page's draft was dropped by `setDraftValue`, so the Save bar never came. | Fixed (#2030): a press starts the page's draft when none is there (`app/settings-draft.ts`). 20 repeats in CI: the run linked on #2030. |
| #1625 | `company-settings-apply.spec.ts` a new Agent the main Agent makes starts with the main Agent's model | The same cause as #1567: the Turn ended before the page followed it, and nothing adopted the made Agent. | Fixed by #1935 (spec #1511), as #1567's row says. The test also sets the main Agent's Sonnet model it expects, so it holds alone in the repeat. 20 repeats in CI: the run linked on #2030. |
| #1929 | `agent-groups.spec.ts` a Viewer on a phone opens More with a tap and reads every group with no control | The test tapped More while the parts above it were still filling in, so the tap landed where More had been. | Fixed in the test (#2030): it waits for every part above More to be read before the tap, makes the tap again if a component still moved More, and sets the 0.85 speed it reads, so it holds alone in the repeat. 20 repeats in CI: the run linked on #2030. |
| #1705 | `agent-advanced-settings.spec.ts` an Administrator changes a text, a number, a yes/no and a choice setting | The test made the number, yes/no and choice saves without waiting for each other, so the Activity log's rows could be kept in another order than the changes were made. | Fixed in the test (#2030): each save is waited for by the toast it raises. 20 repeats in CI: the run linked on #2030. |
| #1723 | `agent-screen.spec.ts` the Owner wakes an Agent's Screen from its card, watches it refresh in the large view | The card's next picture replaced the one on the page and revoked its blob at once, so a read of the picture being replaced failed with "Failed to fetch". | Fixed in the page (#2030): a picture is let go only after the next is drawn (`app/agent-screen.tsx`). 20 repeats in CI: the run linked on #2030. |

## Recording an unstable test (#1220)

CI retries a failed browser test once (`playwright.config.ts`), and Playwright marks a test that then passes as flaky in
its report. After the browser suite, in a run on `main`, the `flaky-record` job reads every shard's own JSON report (`scripts/flaky-record.mjs`). For each test that passed only on its retry it
opens an issue labelled `flaky` and `needs-triage`, titled `Flaky browser test: <file> › <name>`, or uses the open one
with that title, and adds a comment with the run, each shard and the first line of the failure. The same test met again
adds another comment to the same issue. A pull request's own run records nothing, so a fault the pull request
introduced is not filed as the test's. A run for a group of the merge queue (`merge_group`) records the same way. `check` does not wait for the job, and no step of it can
change the run's verdict.

The retry stays, and nothing is set aside by itself. Hermes reads every open `flaky` issue at its triage round (the
system-design thread, 2026-12-03): a test recorded once or twice is labelled `needs-info` and keeps collecting its
repeats on its issue; at three repeats within 7 days it moves to `ready-for-agent` with a brief, and its build session
fixes the test at its cause. Triage may also set it aside for 7 days by the rule below.

## Setting a test aside (#336)

A browser test that fails now and then may be set aside for 7 days at most, so one bad test does not block every pull
request (vault decision 0036). To set it aside:

1. Use the test's `flaky` issue that CI opened (Recording an unstable test, above), or open one for a test it has not
   recorded.
2. Skip it with Playwright's own skip, `test.fixme(...)` (or `test.skip(...)`), with a one-line comment naming the
   issue. No rerun lane exists, and nothing sets a test aside by itself.
3. Add it to `tests/set-aside.json`: its spec file, its full title as Playwright lists it, the issue number and the date
   it was set aside (`"since": "YYYY-MM-DD"`).

It must come back within 7 days of that date: fix it at its cause, take the skip off and remove its entry. If it cannot
be fixed in time, remove the test in a pull request that names what guards its promise instead (Removed tests above).
A sign-in or Company isolation test is never set aside: a spec whose file name says sign-in or isolation, or a case
whose "stays" row below names sign-in or isolation. `set-aside.test.mjs` turns red when an entry is older than 7 days,
names no issue or names such a test, and when a test Playwright skips is not listed or a listed test is not skipped.

## The browser suite, case by case (#218)

Each case of the `functional` project, as #218 asks. A case stays only when it needs the whole
app: sign-in and first run, a journey across pages, what a Role may do through the server, or Company isolation. Any
other case moved to a component, unit or database test that guards its promise now, or was removed because another test
already guarded it. A case that guards money, sign-in, permissions or Company isolation stays as it is, even where a
faster test guards part of its promise. A moved case's new test was seen failing on a broken version of the behaviour before the case left,
in the pull request that moved it. `testing-doc.test.mjs` checks that every case of a spec listed here has one row and
that only the cases that stay are still in the file. Each spec's case rows live in its row file in `tests/rows/`, under
`## Cases`, beside the file's own row (#229); a spec whose last case moved or was removed is gone from the tree, and its
case rows stay there. `node scripts/testing-doc.mjs --print` prints every spec's cases as a table, sorted by path.

## Money, sign-in, permissions and Company isolation, before and after (#218)

Every case of the `functional` project whose reason in the case rows above names one of these four promises stays in the
browser suite: money (tokens and usage) 9 cases, sign-in (sign-in, passwords, invitations and first run) 21,
permissions (what a Role may do or see through the server) 76, and Company isolation 22. A case can guard more than one.
The cases that moved or were removed and whose words touch these promises guard something else, each named in its own
row: a send stored once, a reply collected after a restart, the composer when the engine is unreachable, the shell's
language and direction, one face per Agent, the sign-in artwork's motion, touch-target sizes, secondary-text contrast
and activity times. The node tests in `static` and the database and row-level security tests in `supabase/tests/`
that guard the four promises lost nothing in any #218 slice: the one change to `supabase/tests/` was #233 adding two
assertions to `work.sql` ("a card is made from the reel template in Ideas" and "the reel template's checklist starts at
Script Ready", its plan from 46 to 48), and `tests/db.sh` is unchanged. After #218 these promises are guarded by the same
tests as before. #338 moved four of the cases that stayed, each checking only the server, to the database tests
(`tests/moved-tests.json` names each one and its new homes): one Company isolation case and three permissions cases, so
the browser suite keeps permissions 73 and Company isolation 21. #922 removed the Channel cases among them with the feature they guarded (Channels are switched off, spec #921): who reads and writes a Channel's rows, which stay until the removal spec, is still guarded in the database by `supabase/tests/channels.sql`, `team_channels.sql` and the other Channel tests there. #1034 removed the Projects page's three cases with it (a project is the name on a Card, which the Engine keeps): the Project filter on the board, the list and the calendar stays guarded by `kanban-card-edit.spec.ts` and `kanban-views.spec.ts`, and the page's old address opens the board (`projects-off.spec.ts`).

## Every file

Browser runtimes are from main's last full CI run before this change (run 43623167814, one worker); `node --test` runtimes
are one local run per file. Helpers are imported by tests and guard nothing alone. Each row lives in `tests/rows/`, as a
file of its own, the file's row first and a spec's case rows under `## Cases`: a new test writes its row beside it, and
`node scripts/testing-doc.mjs --print` prints every row as a table, sorted by path.
