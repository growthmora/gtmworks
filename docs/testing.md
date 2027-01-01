# Tests: what each file guards

Every file under `tests/` keeps its row beside it, in `tests/rows/` (#69, #229): the product promise it guards, how long it
runs, the other test that also guards that promise, and the decision. `node scripts/testing-doc.mjs --print` prints those
rows as two tables, sorted by path, and `./ci.sh static` fails when a test file has no row, a row names no file, a row
file keeps two rows for its own file, a row is one long table line, or an extension of a row is not its ticket's own new evidence (below). A test is removed or merged only when another test
already proves its promise, when it checks only implementation detail or wording nobody depends on, or when it re-proves a
step every other test walks through. The first-run setup link (#50), the release install and update (vault decision 0015),
and contrast checks are never removed.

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

A pull request runs the light stage only (#2494): `changes`, `fast` (the static checks and the component tests), `node` (the
node tests, in shards, #4182), `database` when the database changed, the repeated `specs` stage when a browser spec changed, `area-specs` (the
browser specs of the app areas it changes, once, #3536; a shared-shell change runs the cross-screen set, #3941; a change that can alter what a screen draws runs the layout walk, #4272; a change to any file the app is made of runs the first run and fresh install journeys, #5096) when it
changes a file the app is made of, and `flaky-repeat`
when the pull request closes an issue labelled `flaky`; `check` is still the one required status, and it reads those. A
pull request that changes sign-in, sessions or Roles runs the whole suite before it merges, every shard and install area
(`wholeSuite` in `scripts/ci-areas.mjs`, below). No
browser shard, image, chat's open time or install area runs on any other pull request's head (the cloud walk does when the change can break it), whatever the change touches, a change to the CI definition, `ci.sh`, `scripts/`, the `Dockerfile`
or the install path included: the merge queue tests the pull request on the newest `main`, so a head's own full run is
thrown away whenever `main` moves, and its result decides no merge. Until gtmworks has its first outside user (#2800, decision 0175,
[ADR 0055](adr/0055-the-merge-queue-runs-a-fast-gate-and-the-whole-suite-runs-after-the-merge.md)), the merge queue and a
push to `main` run a fast gate only: `changes`, `fast`, `node`, `database`, `boot` (the app image boots, `scripts/ci-image.sh`) and
`smoke` (the browser smoke set, below), so a group finishes in minutes and a flake elsewhere in the suite ejects no good
work. The whole suite (every shard, the chat's open time, the cloud walk, every install area, the budgets and the profile
measurement) runs after the merge in `Full suite after merge` (`full-suite.yml`), on each push to `main`, nightly and by
hand, and blocks nothing; each of its failures opens a `priority:p0`, `ready-for-agent` ticket by itself (below, "The
fast gate and the full suite"). A fault only the whole suite catches is found on `main`, after the merge. A session that wants the whole suite's verdict before it queues (for a change to the CI
definition, `scripts/`, the `Dockerfile`, the install path, the Engine's driver or a migration) runs it on its branch with
`gh workflow run ci.yml --ref <branch> -f full=true`. That run's `check` shows on the pull request's head beside the pull
request's own, and its jobs count in the commit's code result that a title or body edited alone rests on (#2443): a red or
running full run holds such an edit.

| Check | What it proves | Pull request | Merge queue | Push to `main` | Nightly | Release |
|---|---|---|---|---|---|---|
| `changes` | which suites a change needs | yes | yes | yes | | |
| `node` | the node tests (`tests/**/*.test.mjs`), in shards (#4182); on a pull request also the node and component tests it adds or changes, up to ten times over ("Changed tests are repeated" below) | yes | yes | yes | `Time zones` and `Clock ahead`, as below | |
| `fast` | lint, types, unused code, the catalogues, OpenAPI, the Engine probes' syntax, the screens as components | yes; the component step when screens, `lib/`, the dependencies or their tests change | yes | yes | `Time zones`: the node and component tests in two zones; `Clock ahead`: the same with the clock 3 days ahead | |
| `database` | the schema snapshot, row-level security, grants, migrations replayed on legacy data | when `supabase/` or a database test changes | yes | yes | | |
| `supabase-images` | nothing: it warms the stacks' image cache and never fails a run | with the whole suite | yes | yes | in `Full suite after merge` | |
| `image` | the app image builds, once for the run | when it changes sign-in, sessions or Roles, or is past the specs budget | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `sandbox-image` | the work sandbox image builds, once for the run, beside the app image, for the install areas alone (#4182) | when it changes sign-in, sessions or Roles | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `smoke` | the fast gate's browser smoke set, `tests/smoke.json`: sign-in, a Conversation the Agent replies in, the day's main flow (#2800) | never | yes | yes | | |
| `boot` | the app image builds, and the app and its worker start from it and answer their health check (`scripts/ci-image.sh`, #2800) | never | yes | yes | | |
| `plugin-before` | the app works on the pinned Engine with the plugin of the main build before the change, as an install does whose Agents are not updated yet: the app of that build and this one do the same walk on it, and one of the plugin's routes taken out must fail it; a change to the plugin is walked with its own plugin too, where every step has to work (#5950) (`scripts/plugin-before.mjs`, `scripts/plugin-walk.mjs`, #4491) | when `lib/` outside the messages, the plugin, the walk or what its Engine is started from changes (`pluginBefore`, `scripts/ci-areas.mjs`) | the same | the same | in `Full suite after merge` | the plugins of the builds `main` published in the last 48 hours, before the image is built (#5815, "The plugins a release is proven with" below), and only one it works with is named in `release-source/plugin-revisions` |
| `integration` | the whole-app browser suite: the proxy suite, the journeys, first run | when it changes sign-in, sessions or Roles, or is past the specs budget; on any other pull request that changes a file the app is made of, `area-specs` walks first run and the fresh install before the merge (#5096) | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `specs` | the browser specs a pull request adds or changes, each ten times with no retry | when a browser spec changes | never | never | | |
| `area-specs` | the browser specs of the app areas a pull request changes, each once (#3536), split over as many runners as their measured time asks for (#4182): each changed file under `app/c/[slug]/<area>/`, `app/api/<area>/` and `lib/<area>*` maps to that area's specs (`scripts/area-specs.mjs`, the one map, with the stage's time budget beside it), an Add-on's folder maps to its area (`addons/plan-board/` → `plan-board*`), a shared component to the area whose specs cover it (`components/paperclip/KanbanBoard.tsx` → `kanban*`), and a shared-shell file (`app/shell/**`, `app/shell.tsx`, `app/frame.tsx`, `app/layout.tsx`, `app/tokens.css`, `lib/design-tokens.mjs`) selects the cross-screen set (`layout-walk`, `role-check`, `app`, `design-components`, `member-load`, `member-page-reads` and the smoke set, #3941), the text contrast spec runs beside the areas whose screens it measures (Settings and its Routines, Chat, Agents, Numbers, the board and the shared shell, #3958), the layout walk runs beside any change to a `.tsx` or `.css` file under `app/`, `components/` or `lib/`, to the interface's words (`lib/messages/`) or to an Add-on's `public/`, `messages/` or page modules (`*pages.mjs`) (#4272), the first run and fresh install journeys (`first-run`, `first-owner`, `fresh-install-journey`) run before the merge here, after the runner's other specs, beside a change to any file the app is made of, whatever its name (`appSource`, `scripts/ci-areas.mjs`: everything but documents under `app/`, `lib/`, `components/` and `addons/`, with the worker, `public/`, the migrations, the dependencies and the server's and build's own files), on top of the time budget, so it never leaves them out, and beside a change list CI could not read (#5096), every spec whose name starts with the first word of a changed file's runs too, whatever its area (`app/conversation/shelf.tsx` → `conversation-*`, `conversation-shelf` first, #4182), an area whose folder the change deletes included, leaving out the specs the `specs` stage repeats, read from that stage's own list (`scripts/pr-specs.sh`, #3557); past the budget the layout walk and the role check are taken first when they are selected, then the specs that share the most words with a changed file's name, from the shortest, each one that still fits the stage's planned time (#4272, #4182), and the job names the specs it left, only those with no room, to `Full suite after merge` | when a changed file is one the app is made of, or the change list cannot be read (#5096) | never | never | | |
| `flaky-repeat` | the tests of every `flaky` issue the pull request closes, each 50 times with no retry (#2545), shared between runners planned at 15 minutes or less each (#5097) | when the body closes a `flaky` issue, on every event of the pull request; an edit alone repeats only the tests no run on the head answers for (#4674) | never | never | | |
| `chat-open` | the chat opens within a second; sixteen moving faces keep their frame rate | when it changes sign-in, sessions or Roles, or is past the specs budget | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `cloud-verify` | the main journey, walked on the dev server a cloud session uses | when a file under `app/`, `components/`, `lib/` or `addons/`, or one of the walk's own scripts (`scripts/cloud-*`), changes (`cloudWalk`, `scripts/ci-areas.mjs`) | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `install` | the Docker install, update, backup, restore, release and one-line install, one area per entry | when it changes sign-in, sessions or Roles | never (#2800) | never; in `Full suite after merge` | in `Full suite after merge` | |
| `flaky-record` | a browser test that passed only on its retry is written to the flaky test ledger, and its issue opens or reopens when it is due (#2902); judged by nothing | never | after the smoke set | after the smoke set and `chat-open`, and after the browser suite in `Full suite after merge` | in `Full suite after merge` | |
| `budgets` | the measured navigation budgets; a failure opens `budget-regression` | never | never | in `Full suite after merge` | in `Full suite after merge` | |
| `install-measure` | the disk and memory Agent profiles take, for the README; judged by nothing | never | never | in `Full suite after merge` | in `Full suite after merge` | |
| `install-lane` | the install lane by hand on one runner: with `install_room` its floor (#3681), one complete `./ci.sh install` sampled for the free space its Docker keeps, judged by `scripts/install-lane-room.mjs`; with `install_area` one area alone, as `pair-handoff` (#3694); the sample and the pair proof's evidence kept as artifacts | never | never | never | never | with `install_room` or `install_area` |
| `Disorderly Engine` (`disorder.yml`) | every spec that promises no time and walks no screen, the ones that read most under every seed and a fifth of the rest under each, with the fake Engine delaying and reordering its answers and frames from a seed (#2756) | when the mode or its run changes | never | never | five seeds of the night's own day; each failing test is a finding on `area:tests`'s findings ticket (`scripts/finding.mjs`, #2903, #3130) | |
| `Clock ahead` (`clock-ahead.yml`) | a test holds no calendar date the calendar will pass: the node and component tests with the runner's clock 3 days ahead (#3773) | when the run or its scripts change | never | never | one finding on `area:tests`'s findings ticket for a red night (`scripts/finding.mjs`) | |
| `check` | the one required check: every stage asked for passed (`scripts/ci-verdict.mjs`), and the edit-alone job's answer | yes, once the title follows Conventional Commits, the body's boxes are ticked and no quarantined test's issue is closed with its entry kept or its entry removed without its issue closed (#2747) and no flaky issue it closes leaves its shape unknown (#2757) | yes | yes | | |
| `edit-code-result` | a title or body edited alone rests on the commit's code result: it waits, bounded, for the code run it raced and fails on a failed or cancelled suite (#2407, #2443) | when a title or body is edited alone | never | never | | |
| `Full suite after merge` (`full-suite.yml`, #2800) | the whole suite after the merge, CI called with `full`; each failure opens or comments on a `priority:p0`, `ready-for-agent` ticket (`scripts/full-suite-tickets.mjs`); blocks nothing | never | never | yes, every push | 01:17 UTC | and by hand |
| `Release` (`release.yml`) | the commit's provenance, the image for both architectures, an install from the two release files alone | never | never | the main build, after CI's green push run | | a `vX.Y.Z` tag (`release-tag.yml`) |
| `Desktop program` (`desktop.yml`, #5782) | the Desktop program against stand-ins and against two whole test installs, and its unsigned Windows installer as an artifact, whose program is started on Windows and updates itself there to a newer one (#5798); `check` does not read it | when `desktop/` or the install's side of its contract changes | never | never | | by hand (`workflow_dispatch`) |
| `Design compare` | a screen beside its design reference, as an artifact; judges nothing | when the tool or the reference changes | | | | |
| `Flaky move` (`flaky-move.yml`, #2902) | once: each open `flaky` issue nobody holds has its recordings of the last 14 days written to the flaky test ledger and closes as not planned, or moves to `ready-for-agent` when its test is due; a second run changes nothing; judges nothing | never | never | never | | a push to `main` that changes it, and by hand |
| `Flaky shape` (`flaky-shape.yml`, #2757) | a `flaky` issue closed as completed by a person is counted by its shape, and a shape set on 3 issues within 14 days opens one `priority:p0` design issue, a fourth adding to it; every open `flaky` issue with no `Shape:` line is given `Shape: unknown`; judges nothing | never | never | never | | `issues: closed`, and a push to `main` that changes `scripts/flaky-shape.mjs`, from the default branch |
| `Quarantine` (`quarantine.yml`, #2747) | a test whose failure fails the queue's groups of 2 different pull requests within 4 hours is added to `tests/quarantine.json` by a pull request with auto-merge armed; judges nothing | never | never | never | | `workflow_run`: a failed group of CI, from the default branch |
| `Quarantine daily` (`quarantine-daily.yml`, #2747) | an entry older than 7 days reopens its issue at `priority:p0`, and the run fails | never | never | never | | every day, from the default branch |
| `Spec auto-close` (`spec-auto-close.yml`, #2548) | a spec closes when its last ticket closes, and reopens when one of its tickets reopens, climbing to a map above it in the same run; judges nothing | never | never | never | | `issues: closed, reopened`, from the default branch |
| `Issue state` (`issue-state.yml`, #2903) | an issue opened with no state (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) gets `needs-triage`; a `flaky` one is left to its recorder, a wayfinder map or ticket stays stateless (#5543); judges nothing | never | never | never | | `issues: opened`, from the default branch |

A manual run (`gh workflow run ci.yml`) runs what its own bullet in the list below says; with `-f full=true` it runs the whole suite, as `Full suite after merge` does, and with `-f repeat='<spec file>[:<grep>] ...'` it repeats the browser tests it names and nothing else (#2566, under "Recording an unstable test").

- `changes` decides which suites a change needs (`scripts/ci-areas.mjs`, like Hermes `detect` and T3 Code `Changes`).
  On a pull request it asks only for the light stage's suites (#2494): the components when screens, `lib/`, the
  dependencies or their tests change, the database when `supabase/` or a database test changes, and the repeated specs
  when a browser spec changes, up to the budget of spec files `scripts/ci-areas.mjs` sets (`specFileBudget`, with the run it was
  measured on) and of their ten repeats' minutes on the job's four lanes, planned from `tests/browser-shard-times.json`
  scaled to the job's slower pace (`specMinutesBudget` and `specJobSlowdown`; #3745: the role check and the layout walk
  alone ran out the job's 90 minutes, and #3756: the role check alone did). A pull request past
  either, a mechanical change to every fixture for one (#2317), cannot repeat in any time limit: it is asked for no repeat and for the
  browser suite once instead, as the whole suite runs it (the image, the shards, the chat's open time and the cloud walk),
  so its own `check` gets a real verdict from every spec on its head, and `ci.sh specs` skips with one line if it is ever
  started over the budget. A pull request that changes sign-in, sessions or Roles is asked for the whole suite, the browser
  suite and every install area, beside its repeated specs (`wholeSuite`, ADR 0055 as amended): every screen stands on them,
  so no choice of specs finds what such a change breaks. The files are listed there; a migration is told by its SQL (a
  function that says who a person is or what they may do, a rule on the Members' table or the auth service's, what the API
  checks before each request), and `lib/route-permissions.mjs` and its folder are left out, as nearly every change to them adds a new route's
  row. It is about 8 in 100 pull requests (44 of the 560 of 2026-12-13 to 23), and their `check` takes about 25 minutes
  in place of 12. A test that is red on `main` too is red there as well, so its fix goes first. No other change asks for the install
  proof or the browser suite, so a change to the CI
  definition itself (`ci.yml`, `ci.sh`, anything under `scripts/`), the `Dockerfile`, the install's own path or the proxy
  suite's files runs the light stage too, and an empty, malformed or unreadable change list asks for the light stage's
  suites alone. A push to `main` runs the fast gate (`smoke` and `boot` in place of the shards and the install proof,
  #2800) unless every changed file is a document, and so does a group of the merge queue over the group's own change
  (#1219); `Full suite after merge` runs every suite whatever changed. The areas the browser suite covers stay listed there:
  `scripts/browser-shards.mjs` reads them to place a changed file on the specs that drive it, for `./ci.sh integration
  --light`, which a session can run by hand (#2364); no workflow job runs it.
- A draft pull request runs what a ready pull request runs (#405, replacing the draft rule of #333): the database,
  browser and install suites start when their own files change, on a draft as on a ready one, and `check` is red when
  one of them failed or was skipped while its files needed it. Marking a draft ready starts nothing by itself.
  `tests/ci-draft.test.mjs` evaluates the real workflow and area script for each of these events.
- A title or body edited alone starts `changes`, the edit's code-result job and `check`, and no suite (#2407, #2443): the
  first job asks for none, the fast job and every long suite skip, and `check` reads the title and the body again, so one
  fixed in place turns `check` green without a push. It passes only on the commit's green code result: a job of its own
  reads the commit's check runs (`scripts/pr-edit-code-result.mjs`), and a failed or cancelled result of a judged job
  that is not skipped fails it, so an edit can never turn a code failure green. A result still running when the edit
  arrives is waited for, bounded (#2443): GitHub judges a workflow's newest check suite on the commit, so this edit's
  verdict is the final one and it must not be red while the code run it raced is still working; a wait that runs out
  fails, naming the result still running. A code run that has registered no judged job yet is waited for the same way
  (#2567), and only a commit still empty when the bound runs out fails, as having no finished code result. A cancelled run
  is no code result while another run tested the head, and an edit's run never is, finished or cancelled (#2866): it is told
  by its `fast` skipping, so an edit run a later edit cancelled before its own job started is none either (#2881); a head whose
  only runs were cancelled is waited for the same way and fails at the bound with "cancelled, rerun the code". A manual
  `repeat` run is never the code result either, however it ended (#3662): it tested chosen specs, and is told by the name
  a run by hand gets (`CI, repeat by hand`); a `repeat` of only spaces fails its planner rather than run the ordinary suites
  under that name, and a run with `full` keeps the whole suite's name and is judged by its ordinary jobs. A code run
  counts only once it has finished (#2648): the jobs it has registered so far can all be green while one that needs `changes`
  or the image is still to come, so the edit waits until that run's own `check`, which needs every judged job, has registered
  after them, and fails at the bound naming the run; a run cancelled between two jobs, whose registered jobs are all green,
  is told by its workflow run's own conclusion and counts as cancelled. The required
  `check` reads that job's answer, so its own ceiling stays short.
  It runs in a concurrency group of its own, so its quick re-run cancels no suite run, a bot's body edit
  included. An edit that retargets the pull request moves the diff, so it classifies as a push does.
- `node` runs on every change `fast` runs on: the `node --test` files, in the shards the workflow's matrix names, each on a
  runner of its own (#4182). Until then they ran inside `fast`, where they shared four cores with lint, types and Chromium:
  `fast` was nearly all of a queue group's time, and a test that met the crowded cores failed good pull requests. Each
  shard runs `NODE_SHARD=<n>/<of> ./ci.sh node`; `./ci.sh node` alone runs them all, and `./ci.sh fast` still runs them
  beside its other steps. Its failing tests are kept as the `node-tests-<n>` artifact, which names them in `Full suite after
  merge`'s tickets.
- `fast` runs on every change, as one job (#258): lint, types, the unused-code check (`knip`,
  `knip.json`, as T3 Code runs it, #81), the catalogue and OpenAPI checks, the Device app's build and
  the budget of its first load (`device-size`, #5783), the `stale-words` check
  (a browser spec that still asserts words the change took out of the catalogues, #4675), the `temporary` check (a line of `ci.sh` or
  `ci.yml` marked `TEMPORARY` fails it, so a proof hack never reaches `main`, #2566), a `node --check` of every `.mjs` under
  `docs/engine-probes/` (#2209), and the screens as components in headless
  Chromium (Vitest browser mode, `vitest.config.mts`, `tests/components/`, in one run, no shards). The files share one
  browser tab, so each test starts with its session and local storage empty (`tests/components/fresh-storage.ts`, #1001). `./ci.sh fast`
  starts them all at once (`scripts/ci-fast.mjs`), but the Device app's build, which uses every core and waits for the types so
  the component tests' browser can start (#5791), and the node tests that make a Docker network (`networkTests`), which run
  after the component tests: Chromium drops its pending requests, localhost's too, when a network interface comes or goes
  (`net::ERR_NETWORK_CHANGED`, #5075). A module the browser could not load is named with its reason in the step's output
  (`scripts/vitest-modules.mjs`). When the browser never connects ("Failed to connect to the browser session"), the step's
  log and the `fast-tests` artifact hold `components-start.log`, the timeline of its start with the page's requests and
  console (`scripts/vitest-start.mjs`, #5898). It prints each one's output whole when it ends and lists each one's
  result; `check` lists them again, so a red lint shows beside the green rest. `./ci.sh static` is the same without
  the component tests, `./ci.sh components` is the component tests alone, and `./ci.sh tree` is what reads the checkout
  alone, for before a push (`docs/agents/checks.md`, #4182). The job restores `node_modules` by the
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
  lines of `supabase/config.toml` that choose images (`scripts/supabase-images.sh`). On the full check,
  `supabase-images` keeps it: with the key cached it only looks the key up, and after a key change it pulls the images
  on an empty project (no migrations, so a broken one cannot stop it) and saves them. `database` and a GitHub-hosted
  `integration` restore the archive when it is there and otherwise pull for themselves, without waiting; `budgets`, on
  main only, waits for it. A pull request's light stage starts no such job and the jobs it runs (`database`, `specs`) pull for themselves on a miss (#2494). A
  warm cache makes no registry call, the job never fails a run, and each job log ends with how many images the registry
  served.
- `image` builds the app image once per run, when the full browser suite or the install proof is asked for, and on every
  manual run, where the profile-size measurement runs (#403, #406, #408),
  with its layers kept between runs (`cache-from: type=gha`, `cache-to: type=gha,mode=max,ignore-error=true`), so a
  change that leaves the dependencies alone restores them, and a save GitHub's cache refuses fails no build (#4552). It passes `NEXT_SKIP_CHECKS=true`, so `next build` repeats no lint and no type check
  `fast` already ran (`next.config.mjs`); a release image and a local build keep both. It uploads the image as the
  `gtmworks-image` artifact, kept for a day and stored uncompressed. `integration`, the install proof and the
  measurement job wait for it and load that image from the artifact: no shard and no install area builds an image of its
  own, and `check` is red when the build failed or was cancelled. A pull request that asks for neither builds no
  image (#2494).
- `integration` is the whole-app browser suite: the production-shaped proxy suite, then the functional journeys and
  first run, on the image the `image` job built, loaded from its artifact (a shard builds nothing, #403). A pull
  request runs none of it (#2494) unless it changes sign-in, sessions or Roles or is past the specs budget (above): the shards belong to `Full suite after merge` (#2800) and a manual run with `-f full=true` (or
  `-f e2e=true`), and a session that wants a browser verdict on its own change before it queues runs `./ci.sh integration
  --light` here, or dispatches the full run. A browser spec a pull request adds or changes still repeats in `specs`.
  It runs as shards at the same time, as many as the workflow's matrix names (#335), each running the
  spec files `scripts/browser-shards.mjs` gives it, split by measured time (#653) and a file in parallel mode in pieces, by
  the line its tests are declared at (#4182), on a GitHub-hosted runner with
  stacks of its own; the proxy suite runs in shard 1 only, and each shard uploads its screenshots, report and server
  logs under its own number. Its dependencies and its browser come from the caches the `fast` job keeps, restored by
  the same keys (the
  lock file's hash for `node_modules`; Playwright's version and the runner image for the browser), and a miss installs
  Chromium alone: the runner image has its system packages and fonts, so no shard downloads a browser, a package or a
  font during a run (#404). `check` is green only when every shard passed: with fail-fast off, the matrix's one result is red
  when any shard is (`scripts/ci-verdict.mjs`). The queue and `main` run all of it unless every changed file is a document; its own area is: a browser spec or
  its helpers, the fake engines, the Playwright configs, the stacks it runs on (migrations, stack configuration, local
  default privileges, the first-run reset helpers, the image the proxy suite runs in), the seed, `public/`, and the code
  the journeys drive that no component test covers. That code is the server code under `app/` (its `.ts` route handlers
  and server actions, where the server checks permissions), `lib/` outside the catalogues, `worker/` and the root files
  the build and server read. Its suite runs on `GTMWORKS_TEST_LANES`
  lanes (as many as the workflow sets), one per Playwright worker:
  each lane is a whole local Supabase stack and an app server of its own (`tests/lane.mjs`, `scripts/local-db.sh`,
  `scripts/web.sh`), so spec files run side by side and never share data.
  Every test reaches its lane through the install's own gateway (#3789, ADR 0071): the production nginx image with
  `scripts/install-nginx.conf` unchanged listens on the lane's address and the web server behind it on 3100+n
  (`scripts/lane-gateway.mjs`), so a gateway limit fails a test as it fails a person; an answer nginx made itself (a 502
  or 504 that never reached a page) is written to `playwright-report/gateway[-n].log` and fails the run in its teardown,
  named by its request and reason. A proxy layer added in front of the app joins this path in the same pull request.
  The browser and the web server reach the lane's Supabase there too, through the gateway's `/auth/v1`, `/rest/v1` and
  `/storage/v1` (#3791, #3814): the gateway's network names the lane's own Auth, REST API and Storage containers as an
  install's names its own, and the browser suite's stacks are built with `GTMWORKS_LANE_GATEWAY=true`, which makes the
  lane's Auth name the lane's address as its tokens' issuer, as an install's names its own (`scripts/local-db.sh`).
  A port a server from an earlier run still holds stops that lane's stack at start (#2555): `scripts/web.sh` waits a few
  seconds (`GTMWORKS_START_WAIT_SECONDS`, 10 by default) for the Plan board Add-on to answer the gate's key with its contract and the worker to be alive, and otherwise
  exits with `the Plan board Add-on did not start on <address> (held by PID <n>)`; stop that process (`kill <n>`) and run again.
  A local run on a lane database that lacks a migration of the tree (a branch that merged `main` with new migrations)
  stops before the build and its first spec (#3459): `scripts/lane-migrations.mjs` names each missing version and the
  command that rebuilds that lane, `GTMWORKS_LANE_GATEWAY=true LANE=<n> scripts/local-db.sh`; it stops the same way on a
  lane whose Auth names another issuer than the lane's address (a stack `cloud:up` or `npm run dev` built, #3814). CI
  builds a fresh database for each run and skips it.
  Each functional spec file starts from the seed (`tests/fresh-seed.ts`); tests inside one file still run in order,
  unless the file is in parallel mode (`test.describe.configure({mode:'parallel'})`, `conversations.spec.ts`, `layout-walk.spec.ts` and
  `role-check.spec.ts`): each of its tests then takes a worker and that worker's lane, and each lane that takes the file
  up runs its `beforeAll` on its own stack. The role check (#3929) runs its four Roles at both widths and the Plan
  board, card and pages-around checks that way: each test is independent, its oracle tests put back the rows they plant,
  and its tests spread over a shard's lanes instead of holding one worker for a serial group of 30 to 55 minutes.
  The order is functional, then `device` (the specs of the screens that moved to the Device app, once more through its door:
  `tests/doors.ts` names them and is the one way a spec chooses its door, #5783), then first run; the chat's open time, a sent message's draw and the faces' frame rate and the Settings sections' read time (project `alone`,
  `chat-steps.spec.ts`, `message-drawn.spec.ts`, `face-frames.spec.ts`, `settings-engine-fanout.spec.ts` and `takeover.spec.ts`, one worker and no other browser beside it, #346, #697) and the navigation time budgets (project `measured`) are empty here: they run in
  their own jobs with the machine to themselves (`chat-open`, #421, and `budgets`), and a failure in one group skips none
  of the next.
- **Changed tests are repeated** (#4182): the `node` shards of a pull request also repeat the node and component test files
  it adds or changes, each shard its own part and the first the component tests (#4492), up to ten rounds with no retry and none
  begun after two minutes (`./ci.sh again <base sha> [<shard>/<shards>]`,
  `scripts/repeat-tests.mjs`). Repeated alone on a quiet runner, the tests that had broken the merge queue passed every time, so
  a round of component tests is ten copies of each file side by side in one browser (fewer when many files changed, one of a file that pastes for real, as
  the browser has one clipboard), and node
  tests run at a low priority beside a busy process on every core. The first red round fails the job with its failing tests
  named: a wait on the machine's clock, or a box measured while it still moves, is fixed there and not by the next session
  whose pull request meets it (#4362). A round still running at the step's limit of 20 minutes is stopped, and the log says so when
  its output names no failed test: the changed tests then need to do less, or one of them never ends (#5910).
- `specs` repeats the browser specs a pull request adds or changes (#2342), ten times each with no retry: a test that
  fails one run in three would still pass a pull request's one run often enough to reach the merge queue, where every
  pull request behind it paid. `./ci.sh specs <base>` takes the spec files the pull
  request adds or changes (`git diff --name-only` against its base), starts the lanes the workflow sets, builds the app,
  and runs `npx playwright test <those files> --repeat-each=10 --retries=0`, the ten shared between two or five runners
  when they are planned past ten minutes (#4182); Playwright's own report names the spec, the
  line and how many repeats failed. Only those files repeat, never the specs that import a changed helper (#2432): that
  selection is often the whole suite, whose ten repeats cannot fit the job's hour, and the whole suite runs after the merge. A pull request that changes only a helper has no spec to
  repeat, so the stage is skipped, and so is it for a pull request over the budget of spec files (#2317), which runs the
  browser suite once in its shards. It runs only on a pull request whose files include a browser spec,
  and never in the merge queue or on `main`. `check` is red when it was asked for and failed, and passes when it was
  not asked for (`scripts/ci-verdict.mjs`).
- `flaky-repeat` repeats the tests of every issue labelled `flaky` that a pull request closes, 50 times each with no retry
  (#2545; why, under "Recording an unstable test"). The `changes` job reads the body from the event (`Closes`, `Fixes` or
  `Resolves #n`, as GitHub reads them, so "#2225 closed #2178" in prose closes it too and repeats its test; #2578's own body did, and
  its run found a 1 in 50 fault in #2178's test) and each closed issue once, for its title, labels and body, and
  `scripts/flaky-repeat.mjs plan` writes the tests of each issue labelled `flaky` as the job's matrix. A pull request that
  closes no `flaky` issue skips the job in seconds. A test is the issue's title without `Flaky browser test: ` and every
  line of its body's `## Also records` list (#2544), each `<file> › <describe …> › <name>`, which `./ci.sh flaky-repeat
  <file>` passes to Playwright as its file and an exact-title `--grep` with the title's regex characters escaped (a title
  GitHub cut at 256 characters ends in `…` and is matched by its leading part), with `--repeat-each=<n> --retries=0`.
  The 50 repeats of each test are shared between as many runners as their planned time needs (#5097, `planRunners`), each
  planned at 15 minutes or less, its start of about 5 included: a repeat is planned by its test's own time in
  `tests/browser-shard-times.json`, at the pace of a job that repeats specs, on the runner's four lanes, and a runner with
  room takes another test's repeats too. (A test whose one repeat is longer than a runner's 9 minutes of tests takes a runner for each
  four repeats.) On one runner two slow tests took 51 minutes. Each runner says, for each of its tests, how many repeats
  ran and how many failed, and `check` is red when one failed or one did not run on any of them. A
  test that no longer exists is named in a warning and repeats nothing, so a fix that removes its test is not held, and so
  is a `flaky` issue whose title names no test and whose body lists none. An opened,
  pushed, reopened or retargeted pull request repeats every one of these tests. A title or body edited alone changes no
  code, so it repeats only the tests that no run on the same head has passed, failed or is still repeating (#4674): a
  closing line added after the code run, or tests whose repeat was cancelled (a later edit cancels an earlier edit's run).
  For the others `edit-code-result` judges the newest result the head has, and waits for one still running, so a bot that
  rewrites the summary repeats nothing, and a failed repeat keeps `check` red after any number of edits; a push, or a
  re-run of the failed job and then of the edit's run, answers it. A failed repeat of a test the body no longer closes
  holds nothing; the tests one runner repeated share its result. A runner's name carries its place among the run's runners
  and a mark for each test it repeats (`flaky-repeat 2/5 (1a2b3c4d)`, `markOf` in `scripts/flaky-repeat.mjs`), which is how
  an edit reads them from the commit's check runs: a test has passed on a run once every runner of that run that names it
  has, and one that failed is its answer at once. An edit that arrives before the code
  run has registered its `flaky-repeat` runners waits for it in `changes`, 15 minutes at most, and then repeats the tests
  itself. It is a job of its own because
  `specs` already runs into its limit (#2530), and it never runs in the merge queue or on `main`.
- `chat-open` is the chat's open time (#346, #421) with a machine to itself, with the full browser suite: `./ci.sh chat-open`
  starts one lane's stack, builds the app, and runs `npx playwright test --project=alone --no-deps`, so the test in
  `tests/chat-steps.spec.ts` measures the click-to-steps time with no other browser, stack or worker beside it. The
  budget is one second (vault decision 0042) and is never raised. `tests/message-drawn.spec.ts` measures a sent message
  drawn within 200 ms of the press there too (#756); on a shard four lanes made it 204-274 ms (#1438, #1945). On the same quiet machine `tests/face-frames.spec.ts`
  measures sixteen moving faces on a CPU slowed four times: 50 frames a second or more, and no long task of their own
  (#697). `tests/settings-engine-fanout.spec.ts` measures the six Settings sections it visits (Models, Apps, Company, Learning, Routines and Company knowledge) of a Company of 20 Agents, each with no "Reading…" left one second after its page drew and every read of it answered, none in an error, with every Engine call taking 150 ms (#2478, #2521); on a shard four lanes left Models past that second. `tests/takeover.spec.ts`
  measures the longest wait of each journey while one web server takes over from another, 2 seconds at most (#4494); on a shard four lanes, each with a second web server, made a send 0.7 to 4.2 seconds. A change to it runs it with the full browser suite's own area, in the merge queue and on main, and on a manual run
  with `-f full=true` (#2494), and `check` is red when its job failed or was cancelled or was skipped while
  the full browser suite was asked for (`scripts/ci-verdict.mjs`). Its report is kept as `browser-times-chat-open`, which
  `flaky-record`, the quarantine watch and the full suite's ticket job read as they read a shard's.
- `cloud-verify` is the product's main journey, walked as a cloud session would (`npm run cloud:verify`,
  `docs/agents/cloud-verify.md`), as a stage of its own (#1221, vault decision 0100): `./ci.sh cloud-verify` brings the cloud
  stack up (`npm run cloud:up`: the local stack with its seed, the fake Engine `scripts/cloud-hermes.mjs`, the app and
  its self-hosted worker under `next dev`) and walks first run, sign-in, a message to Lead, Numbers, the board, Apps and a
  Routine's run with its steps (#1825).
  It proves the product's main journey works end to end as a person walks it, on the dev server a cloud session uses,
  which no browser spec walks whole. Its screenshots are kept with the run as `cloud-verify-screenshots`, passed or
  failed, and the stack's logs as `cloud-verify-logs` when it fails. It runs with the full browser suite's own area (the
  cloud scripts are in it), on a pull request that changes the app's screens, their code or the walk itself (#4300 merged with
  the walk skipped and broke it on `main`), in `Full suite after merge` (#2800), and on a manual run with `-f e2e=true` or `-f full=true`
  (#2494), and `check` is
  red when its job failed or was cancelled or was skipped while it was asked for. A cloud session runs it
  itself only when its change touches a screen or step the journey walks (#1702).
- `budgets` is the measured navigation budgets (project `measured`, `tests/navigation.spec.ts`, #224), on `main` and
  on a manual run only, with a machine no other job shares: `./ci.sh budgets` starts one lane's stack, builds the app
  and runs `npx playwright test --project=measured --no-deps`. `check` does not wait for it (Omar, 2026-11-17, #257). A
  failure on `main` opens or updates one issue labelled `budget-regression` that names each failed budget
  (`scripts/budget-regression.mjs`), or, when none failed, quotes the end of the job's output; a green push to `main`
  closes it (#1223).
- No CI job compares a screenshot with an approved image (Omar, 2026-11-25, #805, which removed the visual lane of
  #257). A screen is held to the design system: `DESIGN.md`, the tokens and the approved reference in
  `design-reference-layout/`. Text contrast is still measured, from the drawn styles and not from a picture
  (`tests/contrast.spec.ts`, in the functional project).
- The design system's values are checked as values (#808). `tests/design-values.test.mjs`, a node test in `./ci.sh
  fast`, holds `DESIGN.md`'s front matter and `app/tokens.css` to the same values in the one dark theme (ADR 0070), the Paperclip
  values it names to the stylesheet, Tailwind and `lib/agent-look.ts`, and every stylesheet under `app/` to tokens for
  its colours, shadows, radii and fonts, past a list of exceptions that only shrinks; it also holds each part of the
  design (`DESIGN.md` and a screen's own file, `lib/design-parts.mjs`, ADR 0054) to its own names. `tests/design-components.spec.ts`,
  in the functional project, reads every component `DESIGN.md` and its parts name from the computed styles where a screen draws it,
  (`docs/agents/checks.md`, "The design system's values").
- Design parity is checked once, at delivery, outside CI (Omar, 2026-11-17, #257). The worker that delivers a screen
  compares it with its design in `design/` in T3's preview, motions included, at the widths and in the languages the
  design shows, and attaches the evidence (side-by-side images, and a recording for each motion) to the pull request
  that delivers it. No CI job compares a screen with `design/`, and no animation frame is sampled in CI.
- `install` is the Docker install, update, backup, restore, release and one-line install. The proof is one job of one
  matrix entry per area of the repo's proof, each on a fresh isolated Docker machine of its own and named for its area
  (#406): `install-first-install` (the first install and its repeat), `install-companies` (Companies and their Engines,
  #407), `install-agents` (Agents on their Engines, #408), `install-agents-sandbox` (an Agent's work in its Company's
  sandbox, #553), `install-backup` (backup and restore, #409), `install-backup-engines` (every Company's Engine backed up
  and restored, #553, and a Conversation read through a backup slowed in its copy and compression, with no gateway
  error and the hold, readiness and longest wait in the job's summary, #3079), `install-backup-store` (the same install and
  writes backed up twice into a bucket and restored on an empty install from its address, keys and password, with what each
  backup sent in the summary, #5818; the updater area ends with an update whose new version does not come up, put back from
  a bucket in place, with how much of the backup that brought back in the summary, #5819),
  `install-proxy` (the public address behind a proxy, and an Agent working a Card on the Engine's own Kanban board, moved there by #911), `install-rollback` (a failed update rolled back, #389),
  `install-update` (an update from the last release before the Engines, whose one Engine runs in the old `hermes` container, refused before it changes anything: for two Companies, an Agent on an old profile, and, since #1296, the drop whose backup cannot hold that release's Engine; it names v0.3.0 to pass through first. It stays its own area because only it installs that release, and this release has no code that moves its Engine, #1349), `install-previous-archive` (the previous release's own archive restored, #389), `install-release-update` (the latest published release, read from the releases list on every run, installed from its own two files and updated to this one, #483; and v0.3.0, the release the update area's refusal names, updated the same way whatever the latest is, its update backing the install up and checking the archive before the old board's drop, #1296, one update while v0.3.0 is the latest; the update from v0.3.0 also proves a Good morning job sent to the main Agent's team chat, #1030, and the updated Engine's dashboard in gtmworks's theme, #872, and a second update from v0.3.0 the main mark moved off the Company's own Agent: refused while no Agent is on the Company's own profile, then put back and logged once, #1096, a second install because the first update's Good morning switch reads the main Agent before this cutover puts the mark back; all three moved from the update area by #1349), `install-sandbox-update` (an install the release before the work sandbox made, with two Companies, updated to this one after an update whose second Company's sandbox does not start, #397, #479), `install-sandbox-update-failed` (that install's two updates that fail before they begin anything, split from it by #1446), `install-staged-update` (the staged removal of Agent levels' cutover, ADR 0023, and a table dropped only after a checked backup, #1295), `install-staged-update-failed` (its updates that fail after the first step, split from it by #1446), `install-sandbox-rollback` (a failed update of an install with two sandbox-enabled Companies rolled back, each Engine reaching its own sandbox over SSH again, #504, and the install recording the release that keeps serving, so backup runs with that release's files, #583), `install-sizes` (the measured sizes: idle memory, one short render at the default sandbox limits, and a render stopped at a low limit while the other Company's sandbox answers, #400), `install-engines-update` (a release that changes only
  the pages, which leaves every Engine and work sandbox running, one that changes only the plugin, one only a
  managed setting, #4499, and one only the work sandbox, #4490, then one that pins another Engine image, #389) and
  `install-one-line` (the one-line install) and `install-company-agents` (each Company's Agents updated by themselves, #4492:
  the pages move while an Agent works, the idle Company follows and the busy one after its Run ended whole, a Routine due
  while its Engine restarts runs once, an Engine that does not start is put back, and a run killed halfway is put right by
  the next one). Each entry is one command of the repo, `bash scripts/ci-install-check.sh
  <area>`; here `./ci.sh install first-install`, `./ci.sh install companies`, `./ci.sh install agents`, `./ci.sh install agents-sandbox`,
  `./ci.sh install backup`, `./ci.sh install backup-engines`, `./ci.sh install backup-store`, `./ci.sh install proxy`, `./ci.sh install rollback`, `./ci.sh install update`, `./ci.sh install previous-archive`, `./ci.sh install release-update`, `./ci.sh install sandbox-update`, `./ci.sh install sandbox-update-failed`, `./ci.sh install staged-update`, `./ci.sh install staged-update-failed`, `./ci.sh install sandbox-rollback`, `./ci.sh install sizes`, `./ci.sh install engines-update`, `./ci.sh install one-line` and `./ci.sh install company-agents` each run one
  area, and `./ci.sh install` runs the whole proof (`docs/agents/checks.md`) — and holds no check of its own, so a red
  entry's name is the area that failed and fail-fast is off: one red area leaves the others running to their end. A new area is one more
  matrix entry and one more case of the script. Every area is independent: each makes the install, its first run, the
  Companies, the archives, its local registry and its release files itself, so no area needs another to have run (#406,
  #407, #408, #409); the profile-size measurement is the `install-measure` job below, and the isolated pair handoff
  proof (`./ci.sh install pair-handoff`, #3502) is a case of the script with no matrix entry, run by hand alone, as is the pages'
  switch proof (`./ci.sh install pages-switch`, #4495, ADR 0088). Every
  entry loads the one image
  the `image` job built, tagged as the source install's own compose file names (read from `docker-compose.install.yml`,
  #411), and the installer skips its build for it and says so in one line (`GTMWORKS_IMAGE_PREBUILT`, tests only); the
  update area still builds the previous release, the last one before the Engines at a fixed commit, which is a different
  image (#378, C1), so only it checks the history out in full. A job on a GitHub-hosted runner does not wait for its Docker machine's removal. It
  On a pull request it runs only when the install's own files change: the image and its build inputs, the install
  and release files and its own checks (#1544). The code it drives against the real bundled Hermes (`lib/` outside
  the catalogues, `worker/`, `next.config.mjs`, `server.js`, the migrations it applies) meets every area in `Full suite after merge` after
  the merge (#2800), whose failure opens a `priority:p0` ticket naming the area. Before #1544 such a change ran
  the areas on the pull request and again in the queue; with 20 jobs at once that left the queue's own runs waiting
  past their time limit (2026-12-04: one merge in six hours).
  The one exception is the code that starts an Agent's Turn (#2368): a pull request that changes `lib/engine/**` (the
  Engine driver and the socket holder), `lib/open-turns.mjs` (the state an open Turn is kept in) or
  `lib/conversation-start.mjs` (the send that opens it) runs `install-agents` and `install-companies` only, the two
  areas that start a Turn on a real install. A Turn one of them breaks otherwise meets the proof first in a group of
  the merge queue, where one entry holds the whole queue (#2318, 2026-12-09); every other area still meets it there
  and on `main`.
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
- `install-lane` runs the install lane by hand on one runner's emptiest disk (`scripts/ci-install-room.sh`), as a person
  runs it, as root, when a cloud session's disk is too small for it. With `install_room` it measures the lane's floor
  (`scripts/install-lane-machine.sh`, #3681): one complete default `./ci.sh install`, every area on one machine (the
  `install` matrix gives each area a machine of its own, so it measures no such run), with `INSTALL_ROOM_SAMPLES`;
  `scripts/install-lane-room.mjs` judges the sample, and only a whole run that reached its end certifies a floor. With
  `install_area` it runs that one area, as the isolated pair handoff proof (#3694); `all` is refused, since the whole
  proof is `install_room` or no area (#3710). With both set, `install_room` wins: the area is cleared and the whole proof
  runs, so an area such as `pair-handoff`, no part of a whole run, needs a dispatch of its own. `check` does not wait
  for it.
- A manual run (`gh workflow run ci.yml --ref <branch>`) runs the fast job and the database; the browser suite and the install
  run only with `-f e2e=true` and `-f install=true`, both off by default (like Hermes `e2e` and `e2e_upgrade`), and
  `-f full=true` (#2494) asks for the whole suite at once, as `Full suite after merge` runs it: every shard, the chat's open time, the cloud walk
  and every install area, on the branch's own head. Its `check` shows on the pull request like a pull request run's, so a
  session reads one verdict before it queues. The profile-size measurement and the image it loads run on every manual run,
  except on a run with `-f repeat=…` (#2566), which runs the fast job, the image and only the shards its planner counts (#2865).
- `check` is the one required check (like Hermes `all-checks-pass`): a suite `changes` did not ask for passes only when
  it was skipped; one it asked for must succeed; a failed or cancelled stage is red; it lists each step of the fast job
  and every step must succeed (`scripts/ci-verdict.mjs`). A pull request run a newer one superseded (a newer head, or a
  newer edit for an edit's run) passes naming it, which judges the pull request; any other cancel is red (#2867). Only a run
  that GitHub lists this pull request on counts, not another pull request's on the same branch; a fork's run lists none and is told by its head repository (#2881).
  The install proof is one stage (#406): its matrix is red when any area failed or was cancelled, and it passes skipped only when the install proof was not asked for. The chat's open
  time is one stage too (#421): it passes skipped only when the full browser suite was not asked for; a pull request
  asks for neither it nor the cloud walk (#2494). The
  profile-size measurement is no stage: `check` never waits for it (#408). On a pull request, `check` first fails a
  body that leaves a box unticked (`scripts/pr-body-ticked.mjs`, #1332): the ticket's acceptance list, the Hermes
  charter included, is ticked before it opens. It reads the body the event carried, so a body ticked later is read by
  the next push or edit. It also fails a title that does not follow Conventional Commits
  (`scripts/pr-title-conventional.mjs`, #2407): one of feat, fix, test, docs, refactor, perf, ci, build or chore, an
  area in parentheses, `!` for a breaking change, then `: ` and a sentence. It reads the title the event carried, so a
  title edited to fix it is read by the edit's own run.
  It also fails a change to the Plan board contract that does not raise the Add-on's version
  (`scripts/check-plan-board-version.mjs`, #2892), and runs it again in a group of the merge queue against the group's
  base: a diff against the merge commit's first parent that touches
  `addons/plan-board/contract.mjs` while `addons/plan-board/package.json`'s version is not past the newest `plan-board-v*` tag
  (unless it puts back the contract that version's own tag published), or is not past a version its base already
  raised and no tag published yet (#2899: that tag goes on the raise's merge commit), the tags read from `origin`, so the Release's pair gate (`scripts/check-plan-board-pair.mjs`) no longer finds it only after
  the merge (#2888).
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
- A browser test fails when the page reports an error it did not expect (#2343). `tests/offline-browser.ts` reads what the
  app already reports, with no new reporting added: every `POST /api/client-errors` a page sends (its message, its source
  — `error-page`, `promise`, `server-action` — and the page's path) and Chromium's own `pageerror`. After the test's own
  assertions it fails naming each error the test did not declare, so a page a person would meet broken is that test's
  failure. A retry does not hide it: an error that repeats fails every attempt; one only the first attempt met fails it,
  and the retry that passes is reported as flaky with the error named. A test that provokes an error on purpose (a thrown
  page error, an aborted request, an offline step) declares it: `clientErrors.expect('Failed to fetch')` for a message, a
  string or a RegExp, `clientErrors.expect({ source: 'error-page' })` for a source, or both. No error is allowed in every
  test: React's hydration error #418 was one until #2392 fixed it at its source (`tests/hydration-lag.spec.ts` holds the
  rest of the page's HTML back after each of its first 23 flight-data rows, fewer on a page with fewer, and fails on it). An error a hook's page raised is kept for the worker, with the test before it, and fails the worker when it ends.
- A browser test fails when a page holds two elements with the same `id` (#2554). A duplicate makes a locator by id or by
  label match twice (a strict-mode violation that fails one run in many: `section#md-jobs` twice on Settings → Models,
  #2504) and points `aria-labelledby` and `label for` at the wrong one. `tests/offline-browser.ts` reads every frame of
  each page a test used after its own steps (when a context it opened is closed, which is where the test's own `page`
  is still open; just before a page the test closes itself, which its context could no longer read (#2576); and for the
  contexts still open when the test ends) and fails the test naming the id, how many elements
  held it and the page's URL, in the light stage of a pull request and in the merge queue alike, with no opt-in in a
  spec. A test that already failed is not read and keeps only its own error, even when a duplicate was read before it
  failed (#2576), and a page that is gone or does not answer in 3 s is not a duplicate. A
  duplicate is fixed in the page, never allowed in a test.
- The nightly `Disorderly Engine` workflow (`disorder.yml`, #2756, spec #2749) runs the Conversation and Settings › Apps
  specs, and the screens that read their state more than once, under every seed, and a fifth of the other specs under each,
  so a night goes through them all (`node scripts/disorder.mjs files <seed>`, #4455; the ones it never takes stand there
  with why), once per seed, five seeds a night made from the day (`20261211-1` …), each
  seed a job running `./ci.sh disorder <seed>` with no retry. `FAKE_ENGINE_DISORDER=<seed>` puts the fake Engine in its
  disorderly mode (`tests/fake-hermes-disorder.mjs`): each HTTP answer and each frame of its chat socket may come up to
  250 ms late, so the answers of two calls and the frames of two sessions reach the page in either order, while the events
  of one session keep theirs, as the real Engine's do. A delay is drawn from the seed, what is delayed and how many of it
  came before in that spec file, so `FAKE_ENGINE_DISORDER=<seed> npx playwright test <spec> --retries=0` replays a failure
  (the page keeps its own speed, so a race that also hangs on it may need a second run).
  On `main` each failing test is a finding of `area:tests` naming the spec, the seeds and that command,
  filed complete on the area's `ready-for-agent` findings ticket (`scripts/finding.mjs`, #2903, #3130): a line there, or a comment when the test
  is listed already; a run by hand takes its own seeds. It blocks nothing. A change to the mode or its run runs it on
  its own pull request.
  Under the same seed the page's own reads are disordered too (`tests/page-disorder.ts`, #4455): each answer of gtmworks's API to a
  page comes up to 250 ms late, and of two reads of one address out together the newer is answered first, so a screen that
  draws its reads as they land fails on the first run. The run takes the screens that read their state more than once with
  it: the Team chat, the Kanban board, the lists and projects, Numbers, and Settings' and an Agent's parts that read again.
- The browser suite waits on no fixed time or count of steps (`tests/fixed-waits.test.mjs`, #2753): a rule of the server
  timed by `Date.now()` is passed by moving the lane's web server clock on (`moveServerClockOn`, `tests/server-time.ts`;
  `GTMWORKS_TEST_CLOCK`, which `playwright.config.ts` alone sets, `lib/test-hooks.mjs`), and "a worker pass later" waits
  for each loop's `worker pass: <name>` line in the lane's log (`workerPasses`; `GTMWORKS_WORKER_PASSES`).
- A browser test starts no synchronous child process (`tests/blocking-calls.test.mjs`, #2659): the fake Engine answers
  from the worker's own process, so `execFileSync`, `execSync` and `spawnSync` leave it silent for the call's length, 3 to
  6 s a call on a loaded runner, and the page meets a 503 or a 40 s hold of the Engine's test queue. Read and write the
  lane's database with `laneRowsAsync` and `laneRunAsync` (`tests/fresh-seed.ts`), or a child process with `execFile`.
  The seed's restore (`tests/seed-restore.ts`) is the one named exception. `tests/blocking-calls.json` lists today's uses
  and only shrinks: a new use fails, a line whose use is gone fails, and a pull request fails until a spec it changes has
  no synchronous call left and its line is removed. A local run (`GTMWORKS_BASE_SHA` unset) compares the working tree
  with its merge base with `origin/main`, so it fails as its pull request would (#3537); without `origin/main` it checks
  the tree alone.
- The nightly `Time zones` workflow (`time-zones.yml`, #266) runs the node tests (`npm test`) and `./ci.sh components`
  under `TZ=Africa/Cairo` and `TZ=America/Sao_Paulo`. The day boundary is checked with fixed instants in the runner's
  zone, so it holds whatever the hour; the run is set for an hour when Sao Paulo is still on the day before Cairo and
  UTC, so code that reads the real clock also meets a date that differs from UTC's. It writes each zone's local start and end, whether the run crossed local midnight and each step's outcome
  to the job summary. It holds `contents: read` only and reads no secret. Day boundaries are checked with
  `tests/clock.mjs` in the runner's own zone (`sidebar.test.mjs`), so the same check meets a different midnight in each
  zone. A change to the workflow or its test runs it on its own pull request.
- The nightly `Clock ahead` workflow (`clock-ahead.yml`, #3773) runs the node tests and `./ci.sh components` with the
  runner's system clock 3 days ahead of the real one (`scripts/clock-ahead.sh`: its time sync stopped, the clock set,
  checked once set and again after the tests, then put back). The clock itself moves, not libfaketime: every process reads
  the same time whatever environment a test starts it with, a file's times agree with it, and no lock shared between
  processes can be killed with one of them and hang the rest. A test that writes a calendar day into a fixture fails here
  3 days before that day, never on the day on every pull request's `fast` check, as `tests/plan-board-addon.test.mjs`'s
  card due 2026-12-20 did (#3743): derive a fixture's date from `Date.now()`, never write a calendar day. On `main` a red
  run is one finding of `area:tests` filed through `scripts/finding.mjs file` under the same title every night
  (`scripts/clock-ahead.mjs` writes its brief). Its tests' job holds `contents: read` only and reads no secret. A change
  to the workflow, its scripts or its test runs it on its own pull request.

Every job has a time limit (#1635). A job of the full check has a ceiling for a hang, not a limit near its own time:
well clear of the slowest green run of any job on `main`, so a job is never cancelled for being slow: a slow run is not
a wrong one (#1558, Omar, 2026-12-04). Until then each job had a limit near its own minutes (#410), and on 2026-12-04
that limit ended healthy install areas and emptied the merge queue (#1446). With no limit at all GitHub's own, six
hours, applied: on 2026-12-05 a hung `fast` job of a push to `main` held every later push to `main` behind it in its
concurrency group, each cancelled before a job started, and a hung job in a group of the merge queue would hold every
pull request behind it as long (#1635). A job that reaches its ceiling ends as cancelled, and `check` is red.
`tests/ci-budgets.test.mjs` fails when a job has no limit, or a job of the full check has one under the ceiling. Each
limit is written in `.github/workflows/ci.yml` and nowhere else. No step of the full check has a limit but each job's
first checkout (#5113): one that hangs ends as a failure there and is tried again, so its limit cancels no job.
Inside `fast`, `scripts/ci-fast.mjs` has a limit of its own that ends before the job's: a step still running then is stopped and red, and the job's log lists
the processes still running under it, so a hung test file is named, which the six-hour run's log could not do, since
a step's output is printed when it ends. The listing and the kill cover that step's session, a process that moved to a
process group of its own included; a child that started a new session of its own is neither listed nor stopped, and on a
hosted runner GitHub's orphan cleanup ends it. The listing reaches the log only when the job's setup, before the script,
fits in the margin between the script's deadline and the job's limit: it took at most 4 minutes on the 30 green runs
measured, and past that margin the job still ends red at its own limit, but without the listing.

A pull request that changes only screens runs the fast job with its component tests; its look is held to the design
system and checked once at delivery, with no screenshot compared in CI (#805). A change to the journeys'
area builds the app image once and runs the whole browser suite on it. The install proof runs on a pull request when
the install's own files change (#1544), every area, or when the code that starts an Agent's Turn changes (#2368),
`install-agents` and `install-companies` only: `lib/` outside the catalogues, `worker/`, the server and the migrations
meet it in `Full suite after merge`. Screens alone get their journeys and install proof there too, after the merge
(#2800), while every group and every push runs the fast gate unless every file is a document.

The tests that guard money, sign-in, permissions and Company isolation run as follows:

- The node tests in `static` (for example `route-permissions.test.mjs`, `hermes-usage.test.mjs`, `password.test.mjs`)
  run on every change.
- The database tests (row-level security, grants, the migration verifications, `tests/db.sh`) run in `database` when
  `supabase/` or a database test file changes.
- The browser specs (for example `conversations.spec.ts`, `agent-visibility.spec.ts`, `password.spec.ts`,
  `usage.spec.ts`, `proxy/production-shape.spec.ts`) run in `integration`, in `Full suite after merge` (#2494, #2800), and
  `password.spec.ts` in the fast gate's smoke set too. The
  journeys' area includes the server code under `app/` and `lib/` outside the catalogues, where the server checks roles
  and the caller's Company.
- Every run of `Full suite after merge` runs all three, every push to `main` and every group of the merge queue the first two and the smoke set, and a manual run with `-f e2e=true` or `-f full=true` runs the whole browser suite. A pull request's head runs only the node tests and, when `supabase/` changes, the database tests (#2494).

## The fast gate and the full suite (#2800)

Until gtmworks has its first outside user, the merge queue keeps only a fast gate and the whole suite runs after the
merge (decision 0175, [ADR 0055](adr/0055-the-merge-queue-runs-a-fast-gate-and-the-whole-suite-runs-after-the-merge.md)).
On 2026-12-11 the queue merged 4 pull requests in 4 hours, and 17 of its last 51 group runs failed: each group ran the
whole browser suite for about 25 minutes, and a flake anywhere in it ejected good work.

- **The gate** is `check` on `merge_group` and on a push to `main`: `changes`, `fast`, `node`, `database`, `boot`, `smoke`, and
  `edit-code-result` for an edit alone. The ruleset and the required check (`check`, plus `review`) do not change. Its
  target is one group run in under 10 minutes, start to `check`.
- **`plugin-before`** (#4491) runs beside the gate's jobs when the change can break it, about three minutes on a runner of its own.
  A change that cannot work with the plugin before it says so in one place, a file it adds under `lib/engine/plugin-breaks/`
  (its README), and that proof then passes without running. By hand: `./ci.sh plugin-before [base]`. A change to the plugin is
  then walked with its own plugin too, where every step has to work, twice on one Engine (#5950), about two and a half minutes more, five and a half in all: with the plugin
  before it a new step only has to say that it needs the newer one. By hand: `./ci.sh plugin-own [base]`. The same job then has four of
  the plugin's files open new stores at once on the pinned Engine (#4962). By hand: `./ci.sh plugin-store`.
- **The plugins a release is proven with** (#5815, `scripts/plugins-proven.mjs`, `release.yml`) are those of the builds `main`
  published in the last 48 hours, the newest first: 24 at most, and never fewer than three where there are as many. An
  install's pages move alone, in seconds, only when the release names the plugin its Engines run, and 26 different plugins
  were counted in the builds of 48 hours, so the last three alone (#4544) were outrun within hours. `plugin-choice` picks
  them, `plugin-proof` proves them side by side in at most eight jobs of three, and `plugin-proven` names them and lists each
  in its summary. A proof takes about two and a quarter minutes and is tried twice, five minutes at most each, so the whole
  takes about seven to ten minutes, as three one after another did. A release whose change cannot break this (`pluginBefore`)
  takes over the answers of the build before it, and proves only what that build did not try. Which builds were published, and
  what each was proven with, is the annotation `io.gtmworks.plugins` of the published `main` image's index, which each release
  writes from the last; without one it can read, a release is proven with the last three plugins of `main`'s own history. A
  plugin whose proof fails twice, hangs or never starts is left out with a warning, and holds no release back.
- **`boot`** builds the app image from the layer cache the whole suite's `image` job writes, while a stack starts
  (`./ci.sh boot --start`), then runs `scripts/ci-image.sh`: the app and its worker start from the image and answer their
  health check with the database reached, and the worker logs its first finished poll within 90 seconds (#2807). It is
  the proof shard 1 of the whole suite runs first, and one area, not the install matrix.
- **The smoke set** is `tests/smoke.json`, one entry per spec file with the promise it covers, read and checked by
  `scripts/smoke.mjs` and run by `./ci.sh smoke` on two lanes, with no image and no proxy suite. Its files cover sign-in
  (`password.spec.ts`), a Conversation where the Agent replies (`reply-files.spec.ts`), and the day's main flow
  (`home-agents.spec.ts`, `board.spec.ts`). They were chosen from the measured week before 2026-12-11: none failed or was
  flaky in any of the 287 failed `merge_group` runs since 2026-12-04, read from their `browser-times-*` reports, and none
  had a `flaky` issue that week (`conversation-send.spec.ts` stayed out for #1880). A spec joins the set only on the same
  evidence. The quarantine (`tests/quarantine.json`, #2747) applies to it in the queue, and its report is kept as
  `browser-times-smoke`, which `flaky-record` and the quarantine watch read as they read a shard's.
- **`Full suite after merge`** (`.github/workflows/full-suite.yml`, the name exact: Hermes's dispatcher leaves it out of
  `main_reds()` by it) runs on each push to `main`, nightly at 01:17 UTC and by hand. It calls CI with `full`, so each job
  is defined once in `ci.yml`. On `main` it is never cancelled mid-run: a push that lands meanwhile waits, and a newer one
  takes its place. A run by hand on another branch is cancelled by a newer one there (#3626). Nothing requires it.
- **Each of its failures is a ticket by itself** (`scripts/full-suite-tickets.mjs`): one `bug`, `priority:p0`,
  `ready-for-agent` issue for the browser tests that failed every attempt in the same way (one root cause, each test an
  acceptance line, #3848): in one file, or in several when the failure names the element of the page that was wrong
  (`faultOf`, #4182), one for each other test, and one CI incident, also `area:ci`, for every
  failing job whose failure names no test (an install area, the cloud walk, a shard that never reached its tests): the
  jobs are evidence of one fault more often than not, so one session owns them, with a check for each job and the jobs
  grouped by the step they failed at (#3598; run 49889974857 had opened 22 job tickets and 22 sessions). Past ten ways of failing
  in one run, each failing job lists its tests in the incident instead. A ticket still open for the same title (`Full
  suite after merge fails: …`, every open `priority:p0` issue read), or whose acceptance lines hold each of the tests, gets a comment with the new run; a job new to the open
  incidents is added to the checks of the newest one nobody is building (`building`), read again just before the write,
  and otherwise opens an incident of its own, so it always has a ticket that holds it; a job whose own ticket from before
  is still open gets its comment there. An incident's body stays under GitHub's limit: failing tests it cannot hold go
  in comments on it, and it waits as `needs-info` until they all are, then turns `ready-for-agent`; a ready incident
  that takes new jobs waits as `needs-info` from before its checks are written until their evidence is on it, and a
  `needs-info` incident a later run comments in full turns `ready-for-agent`, so a write that fails never leaves it ready
  without its evidence nor waiting once it is posted (#3640). GitHub's REST has no
  conditional write, so an edit or a claim in the second between the read again and the write is the one window left. A test's run whose commit is older
  than the fix that closed the test's ticket failed for the fault already fixed: it comments on that closed ticket, which
  stays closed, and opens no new one (#3033: a run on a commit before #3015 ended after #3015 closed #3007, and opened
  #3033 for the same test). The ticket is the newest closed as completed, read from every page of the closed
  `priority:p0` issues; the fix is the commit of its last close, only when that close was as completed (the commit the
  close names, or the one that referenced it in the minute before, as a merge-queue close does), read from every page
  of its events, a history past the page cap holding nothing back; GitHub's compare says the run's commit is `behind`
  the fix and `main` is `ahead` of it or `identical`. A job of an incident that names failing tests is held back
  the same way when the newest closed incident that holds each of those tests was fixed after the run's commit, a test
  matched by its name, whatever job listed it and wherever a fix moved its line: it comments there and is left out of the
  incident (#3873: a run on a commit before #3865's fix opened #3873 for the test #3865 held). A job that names no
  test is held back the same way by the fault its log names: the sentence of the line an install area's `fail` ends it
  with (`install check failed: …`), with the checks it missed (`MISSED: …`) and the message of the assertion above it, the ids and times a run makes anew masked. The
  incident lists it under the job's line, and only a closed incident that held the same fault of the same job holds
  the job back (#4902: #4898 opened for the fault #4866 held). A closed incident holds what its body lists and what the
  workflow itself wrote on it for later runs, never anyone else's comment (#4953: #4947 named its fault in such a comment
  alone, and #4952 opened for it); the comments are read newest incident first, only of one closed after the run's commit
  whose body does not hold those tests or that fault, and comments that cannot be read hold nothing. Another fault of the job, a log that cannot be read, or
  one that names no such line opens the incident; so does the next run, which has the fix, when a second fault was
  behind the first. A job whose runner was shut down, with no such line in its log, names that as its fault and the step it was
  in, and always opens the incident, as no fix can have ended it (#5449). So does a job whose runner GitHub lost: it leaves
  no log, so its fault is read from its check run's annotation, and its step is the one still `in_progress` (#5650). A comment on the closed ticket that fails opens the ticket instead (#2927).
  A test whose file an open findings ticket
  names (`scripts/finding.mjs`), by its whole path or name, in a line not ticked yet or in that line's brief, opens no
  ticket either: the run's evidence is a comment there, so one fault is not built twice (#4592: #4580 was opened for the
  test #4574 already named). Tests of several files that failed the same way go there only when one line names every
  file, and comments that cannot be read, or a comment that fails, open the ticket. A test that passed only on its retry
  goes to its `flaky` issue. The navigation budgets keep their own `budget-regression` issue, opened as `bug`,
  `priority:p0` and `ready-for-agent` like these tickets (#2927). Only main's runs file
  anything: a push, the nightly run, and a run by hand on `main`; a run by hand on another branch is that branch's own
  diagnosis and files nothing.
- **The full gate returns** to the queue when gtmworks has its first outside user: the shards, `chat-open`,
  `cloud-verify` and the install matrix go back into `check` on `merge_group`, and ADR 0055 is superseded.

## The merge queue (#1219)

`main` takes pull requests through GitHub's merge queue (vault decision 0100): the `main` ruleset requires it since
2026-12-03, with squash its only method. So `main` only holds a result tested together: two pull requests that each
pass alone, such as two migrations with one version (#1071), no longer both merge.

- CI runs the fast gate for each group (`merge_group`, #2800, ADR 0055): `fast`, the database, the smoke set and the boot
  proof, unless every file of the group's change is a document. A group's change is its own entries only: its base is
  the head of the group ahead of it.
- `fast` (the static checks, the node tests and the component tests) runs on every group, on the whole combined tree.
- `check` and its verdict are the same; the budgets, the profile-size measurement and the release run after the merge
  only, the first two in `Full suite after merge`.
- A release is proven only by a green push run on `main` for its exact commit, never by a group's run
  (`tests/release.test.mjs`). The push that moves `main` to a group's head runs for that head only, so a commit inside
  a group of several, or of a group that merges with the group behind it, may have no push run to prove it (#1324).
- A pull request's own run is the light stage only (#2494), or the whole suite when it changes sign-in, sessions or Roles, and the queue's group runs the fast gate, which decides the
  merge. A fault only the whole suite catches is found after the merge, by `Full suite after merge`, which opens its
  `priority:p0` ticket and blocks nothing; a group the fast gate turns red is removed, and the groups behind it rebuild.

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
| components: Vitest in headless Chromium (tests/components/) | screen components | the composer's sending, retry and stop rules; an Agent's face | none | `app/`, `components/`, `device/`, `lib/` or its tests; every `main` push | new (#81); with them, screens alone run only the compared screens from the browser suite (#213) |
| static: lint, types, knip, catalogues, OpenAPI, node --test | fast, unit | rules in `lib/`, routes and permissions tables, wording, workflow and release files; no unused file, export or dependency (knip, #81) | 1.6 min, every run | 1.6 min, every run | keep |
| database: *.verify.sql, check-rls.sql, tests/db.sh (pgTAP, migration replays) | database | row-level security, grants, company isolation, migrations on legacy data | 1.5 min inside `integration` (plus the stack start), every non-document PR | own `database` job, when `supabase/` or a database test changes; every `main` push | moved to its own job; never removed (isolation and permissions) |
| proxy suite (tests/proxy/) | whole-app browser | sign-in, settings and invitations behind an https proxy | 0.7 min inside `integration`, every non-document PR | inside `integration`: the journeys' area, `main`, or `e2e` input; not for screens alone (#213) | gated |
| browser suite (playwright test on lanes of their own: functional, measured, first run; the chat's open time in its own `chat-open` job, #421) | whole-app browser | journeys, the 72 approved screens, the chat's open time, navigation budgets, first run | 13.3 min of `integration`'s 22.2 min (stack start 4 min, image 2.7 min), every non-document PR | inside `integration`: the journeys' area, `main`, or `e2e` input; screens alone run only the screens (`visual`, #213); the chat's open time in `chat-open` | gated; screens alone run the comparisons only (#213) |
| image health (scripts/ci-image.sh) | whole-app | the built image serves health and runs its worker | inside `integration` | inside `integration`, not for screens alone (#213) | gated with it |
| install | install end-to-end | install, repeat, backup, restore, release update, one-line install, rollback, Agents and their profiles | 15.2 min, PRs touching install files, `lib/`, `worker/` or the app build, every `main` push | its own files and `lib/` outside the catalogues, `worker/`, `next.config.mjs`, `server.js` (the code it drives against the real Hermes); every `main` push; or `install` input | gated as before on a PR; `app/` and `components/` alone still skip it |
| install-measure | install measurement | the disk and memory twenty Agent profiles take, printed for the README | inside `install`, 85 s of every install run | its own job on a push to `main` and on a manual run only, never a pull request, no stage of `check` (#408) | moved off the pull request's path (Omar, 2026-11-19) |
| compare-failures, flaky-tests | our own CI tooling | names failures inherited from main; files an issue per flaky test | 0.1 to 0.2 min after `integration` | none | removed (#81): Playwright's HTML report (uploaded by `integration`) and GitHub reporter show each failure and mark each flaky test |
| check | summary | the one required check | 0.1 min | 0.1 min | keep; judges every stage asked for |
| design-compare.yml | design tool | a screen against the design reference | by hand | manual workflow only | keep |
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
| `company-learning.test.mjs` "the mode is both write approvals: by itself is two offs, ask first is two ons, and one of each reads mixed" (#1483) | No mode is left to read: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `company-learning.test.mjs` "the Company's mode is applied to every Agent profile but never the shared space, and each Agent's two values read back" (#1483) | No mode is applied any more: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `company-learning.test.mjs` "the main Agent chooses its own mode on its `co-` profile, as any Agent does, and nothing is stored" (#1483) | No Agent chooses a mode: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration); the main Agent's tool refuses either approval: `plugin-learning.test.mjs`. |
| `company-learning.test.mjs` "the mode changes for the Owner only, before the Engine is asked; \"follow\", a Company-wide write here and an unknown mode write nothing" (#1483) | No Role changes a mode: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration) (refused before the Role check and before the Engine is asked, for every Role). |
| `company-learning.test.mjs` "what an Agent learned is read beside its mode: its learned Skills, and no rule or lesson" (#1483) | Renamed: no mode is read beside what was learned. | `company-learning.test.mjs` "what an Agent learned is read: its learned Skills, and no mode, rule or lesson". |
| `company-learning.test.mjs` "an Agent's own mode made during an apply of the Company's mode ends with the Engine holding that Agent's choice" (#1483) | No mode is applied, so no apply can race an Agent's own: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). The model's apply keeps its own race test in `company-apply.test.mjs`. |
| `company-apply.test.mjs` "the learning mode is both write approvals in every Agent profile, never the shared space, and a mixed profile is written whole" (#1483) | No mode is applied: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked" (the apply answers unknown, and each approval is held). |
| `company-profiles.test.mjs` "a new Agent profile starts with the main Agent's model and learning mode" (#1483) | Renamed: a new Agent starts with the main Agent's model and no write approval. | `company-profiles.test.mjs` "a new Agent profile starts with the main Agent's model, and learns by itself whatever the main Agent's profile holds"; `company-settings-apply.spec.ts` "a new Agent the main Agent makes starts with the main Agent's model and learns by itself, and its page shows its model". |
| `company-skill-page.test.mjs` "a Contributor reads the Skill's text from its Agent's own profile, with that Agent and its learning mode" (#1483) | Renamed: the page reads no mode. | `company-skill-page.test.mjs` "a Contributor reads the Skill's text from its Agent's own profile, with that Agent and no learning mode". |
| `components/skill-page.test.tsx` "one column under Steps: the Skill's name, whose Skill it is with its learning mode, and the text line by line" (#1483) | Renamed: the page names no mode. | `components/skill-page.test.tsx` "one column under Steps: the Skill's name, whose Skill it is, and the text line by line". |
| `components/skill-page.test.tsx` "Arabic draws the same one column with its own words, and a mode that cannot be read is left out" (#1483) | Renamed: no mode is drawn, read or not. | `components/skill-page.test.tsx` "Arabic draws the same one column with its own words, and names no mode". |
| `components/learning.test.tsx` "the Learning section shows the learning mode and nothing about rules or lessons" (#1483) | Renamed: the section shows no mode. | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons". |
| `components/learning.test.tsx` "the Owner applies the Company mode and picks one Agent's, each written through the settings route" (#1483) | The mode controls are removed: the learning mode is removed and both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" (no control and nothing sent); `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a reader below Owner sees the Company mode and each Agent's with no choice" (#1483) | No mode is shown to anyone. | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" (for a reader who manages and one who does not); `learning.spec.ts` "a Manager and a Contributor read what was learned with no control". |
| `components/learning.test.tsx` "the mode choices are one Tab stop and the arrow keys move and select them, left in Arabic" (#1483) | The mode choices are removed. | Nothing: no radio group is left on the section, which `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons" checks. |
| `components/learning.test.tsx` "one Agent's mode is one Tab stop and the arrow keys move and select it; a mode it has not chosen still has one" (#1483) | The per-Agent mode is removed. | As the row above. |
| `components/learning.test.tsx` "a Company mode shows on every Agent row it was written to, and an Agent changed alone then counts as differing" (#1483) | No mode is applied, so none differs. | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a mode save that fails goes back to the mode held before it and says why" (#1483) | No mode is saved. | `company-learning.test.mjs` "no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked"; `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/learning.test.tsx` "a Company with an Agent whose profile cannot be read names it, and that Agent has no control" (#1483) | The section reads no profile's settings and has no control. | `company-learning.test.mjs` "what an Agent learned is read: its learned Skills, and no mode, rule or lesson" (no `/api/config` read); `components/learning.test.tsx` "what the Agents learned says when it cannot be read, or is still on its way". |
| `components/learning.test.tsx` "\"Asks first\" says a new note or Skill is held unsaved, and the page never claims to list or approve it" (#1312, removed by #1483) | "Asks first" and the Learning suggestions section are removed: no Agent holds a note or Skill back, as both write approvals are held off for every Agent by the managed configuration (#1483, ADR 0062). | `components/learning.test.tsx` "the Learning section shows no mode choice, no Learning suggestions and nothing about rules or lessons"; `agent-toolsets.test.mjs` (both approvals held off in the managed configuration). |
| `components/settings-models.test.tsx` "an Agent's page shows the learning mode its profile holds as a fact, mixed and unread too" (#1483) | The fact is removed with the mode. | `company-settings-apply.spec.ts` "after the update every Agent's page shows the model its profile holds, and nothing was written" (no learning fact on an Agent's page); the Advanced tab shows both approvals held with their reason: `agent-toolsets.test.mjs`. |

## Flaky tests (#83)

Each flaky-test issue was repeated with Playwright's own `--repeat-each=20`, then fixed at its cause, closed with the
repeat that did not reproduce it, or left open when neither. The rows up to #1284 were repeated on `main` (from #79 on)
and each was fixed or closed. The rows from #1730, #1737 on (#1887) were repeated on #1898's branch, by temporary
commits to `ci.sh` that the pull request then reverted; four of them stay open. #1752's row was repeated the same way on #1958's branch, #1943's on its own branch, and #1348 on its own pull request's branch. No test was moved, removed or loosened,
and no retry was added. The Agent page's rows (#1567 to #1723, #1949) were repeated the same way, by a temporary
`ci.sh` commit on #2030's branch that was reverted before its pull request. The #1948 rows (#1597, #1239, #1560) were repeated the same way on #1957's branch, and #1594's on its own pull request's branch. The #1945
rows (#1438 to #1880) were repeated the same way on #2041's branch, each listed test alone (`--grep`) 20 times on every shard. The #1310 and #1593 rows (#1951) were repeated the same way, by a temporary `ci.sh` commit on #1951's branch that was reverted before its pull request. The #1947 rows (#1563, #1294, #1763, #1750) were repeated the same way on #1947's branch; #1750 stays open. The #1952 rows (#1564, #1755, #1937, #1758) were repeated the same way on #1952's branch. The #1952 rows (#1564, #1755, #1937, #1758) were repeated the same way on #1952's branch. The #2216 rows (#2114, #2056, #2058) were repeated the same way on #2216's branch, by a temporary `ci.sh` commit that the pull request then reverted: one test 20 times on each of shards 1, 2 and 3, with no retry. The #2215 rows were repeated the same way on its own branch, each listed test 20 times on every shard. #1907's row was repeated the same way on its own branch, by a temporary `ci.sh` commit that its pull request then reverted: the whole file 20 times on shard 9, with no retry. #2325's row (a component test) was repeated on its own branch, by a temporary commit to `scripts/ci-fast.mjs` that the pull request then reverted: the file 20 times in a row in CI's `fast` job, with no retry. #2302's row was repeated on its own branch by a temporary `ci.sh` commit that its pull request then reverted: shard 4 ran its own files and the test 12 times with no retry. The #2070 row was repeated the same way on its own branch, by a temporary `ci.sh` commit that the pull request then reverted: the test 20 times on each of the ten browser shards, with no retry. The #2546 rows (#2412, #2101, #2055, #2091, #1911) were repeated the same way on its own branch, by a temporary `ci.sh` commit that the pull request then reverted: each of the ten tests alone, 50 times in a row on its own shard, with no retry.

A fix is proved from now on by a manual run that repeats the named tests, and no change to a CI file (#2566): the command is under "Recording an unstable test".

Each row lives in a file of its own, `docs/testing/flaky/<issue>.md`, named after the row's first issue (#2095), in
the columns below. Two pull requests that add different rows never edit one file, so neither puts the other in
conflict, as `tests/rows/` keeps test rows (#229). The pull request that adds a row writes only its own file.
`node scripts/testing-flaky.mjs --print` prints the files as one table, sorted by issue; `./ci.sh static` fails when a
file is not one row named after its first issue.

| Issue | Test | Root cause | Outcome |
|---|---|---|---|

## Recording an unstable test (#1220)

CI retries a failed browser test once (`playwright.config.ts`), and Playwright marks a test that then passes as flaky in
its report. Such a test is a recording. After the browser suite, in a run on `main` or for a group of the merge queue
(`merge_group`), the `flaky-record` job reads every shard's own JSON report (`scripts/flaky-record.mjs`). A pull request's own
run records nothing, so a fault the pull request introduced is not filed as the test's. `check` does not wait for the job,
and no step of it can change the run's verdict: a step that fails is a warning, and the next one still runs.

An issue opens only when there is work (decision 0177, #2902). A test's first recordings are not work yet, so they go to
one ledger instead of an issue each:

- **The ledger** is one closed issue labelled `flaky-ledger`, titled `Flaky test ledger: …` (`scripts/flaky-ledger.mjs`).
  Each run writes its recordings to it as one comment: when, the commit and the run, the test, and each shard with the
  first line of its failure, and the same recordings as JSON in an HTML comment for the job to read back. A person reads
  it on GitHub; it is closed, so it is not in the open list. Comments are only ever added, so two runs that record at once
  lose nothing; two that find no ledger at once may each open one, and every issue with the label is read. A recording is
  keyed by its run and test, so a step or a job run again over the same run counts it once. It keeps every comment; the job reads the last 14 days,
  and a ledger issue with 2,000 comments is followed by a new one. Anyone may comment on an issue, so only a comment the
  workflows' bot (`github-actions[bot]`) wrote is read as recordings (#2960).
- **Due**: when the ledger holds 3 recordings of one test within 7 days, the test gets its issue, labelled `flaky` and
  `ready-for-agent`, titled `Flaky browser test: <file> › <name>`, naming the three recordings and carrying
  `Shape: unknown`. It never opens in `needs-triage` or `needs-info`. A test whose issue is open has each later recording
  commented on that issue as well; an open issue nobody holds (no `ready-for-*` or `priority:*` label) moves to
  `ready-for-agent` when its test is due. A test the merge queue's quarantine takes gets its issue the same way (below).
- **One issue per test, for good**: a due test that already has an issue, open or closed, by its title or by a line of an
  issue's `## Also records` list (below), has that issue reopened as `ready-for-agent` with one comment naming the
  recordings, never a fresh one. A closed issue counts only the recordings after its close (a person who closed it dealt
  with what came before), except the one-time move's close (below), and an open issue whose body carries a `Fix closed:`
  stamp (a fix's close a watch reopened, #2466) counts only the recordings after the stamp (#2927). The job reads every `flaky` issue, open and closed,
  and the whole ledger window on each run that records, so a test a failed run left due is handled by the next. Two runs
  that open the same test's issue at once are made one: the newer closes its own as a duplicate of the older.
- **A fix's close stays closed.** Nothing reopens an issue for a watch. If its test is recorded again within 7 days of the
  fix's close (the `Fix closed:` stamp `flaky-shape.yml` writes on a person's close as completed with a shape set; a close
  as completed with no stamp, such as the old sweep's, is no fix), the job reopens the issue as
  `ready-for-agent` at once, with a comment that the fix did not hold (#2544). A stamp names the merge of the pull request that
  closed the issue (`Fix closed: <time> at <commit> by #<pull request>`), which holds the fix, and a recording counts
  against the fix only when its run's commit holds that one (GitHub's compare): a run begun on a commit before the fix ran
  the code it replaced, though its recorder ran after the close (#3529), and a run on the merge itself or any later commit
  counts. The merge is read from the issue's timeline (the one pull request of this repository whose body closes it and
  that merged within 2 minutes before the close) and the default branch's commit whose title names it, never from the
  default branch's tip when the stamp runs, which may already hold a later merge (#3660). A close no such pull request
  made for sure (a person's, two of them, no commit found, a read that failed), a stamp of before that names no merge or
  only a commit, or a compare GitHub cannot answer, counts by time alone. A close older than the issue's stamp (its event
  came late) leaves the stamp. After 7 days, a recording counts in the ledger like any other.
- **The move of the issues of before** (`flaky-move.yml`, `scripts/flaky-move.mjs`): once, when it lands on `main` and by
  hand, each open `flaky` issue that no `ready-for-agent`, `ready-for-human` or `priority:*` label holds has the recordings
  its comments hold from the last 14 days written to the ledger, then closes as not planned with one comment saying where
  they went, so no shape count reads the close as a fix. A recording is keyed as the recorder keys it, by its run and
  test, so a run both met counts once. Its close is marked in its body, so the recordings it moved still
  count, and the same issue reopens when its test is due; a reopen takes the mark out of the body as it is then (read
  again just before, so a person's edit since is kept), so a later close counts from its own time (#2960). One whose test the ledger then shows due moves to
  `ready-for-agent` instead. A second run changes nothing.

Before a pull request reaches the queue, `specs` repeats every browser spec it adds or changes ten times with no retry
(#2342). A test that fails one run in three is therefore red on the pull request, where the fault is still the change's,
instead of passing its one run and then removing the pull request from the queue. The stage keeps Playwright's own
report: each failed repeat names the spec and the line, and the run says how many repeats failed. It does not record
anything and changes nothing about the retry below; it is the pull request's own proof, and the merge queue and `main`
run the whole suite as before.

A pull request that closes a `flaky` issue repeats that issue's tests 50 times, with no retry, before it can merge
(`flaky-repeat`, #2545): `specs` repeats only the spec files a pull request changes, so a fix made in the app's code or
in a helper repeated nothing, and ten repeats let a fault of 1 run in 24 through 65% of the time, where fifty let it
through 12% of the time. The issue's own title and every line of its `## Also records` list are the tests (the format
below, #2544). Measured on 2026-12-11, 21 times a flaky issue closed by a fix's pull request opened again for the same
test, and #2346 closed #2281 after ten clean repeats of `conversation-queue.spec.ts`, which came back that day as #2383.

A session proving a fix of its own asks CI for the repeats with one command and changes no CI file (#2566):

```
gh workflow run ci.yml --ref <branch> -f repeat='<spec file>[:<grep>] ...' -f repeat_each=<n>
```

Each entry of `repeat` is a spec file and, after a colon, a Playwright `--grep` pattern that narrows it to some of its tests
(a grep may hold spaces; a word that is no spec file belongs to the grep before it). The planner splits by time (#2865): each
entry's repeats go over as many shards as keep each shard under 35 minutes of tests, by the file's time in
`tests/browser-shard-times.json` on four lanes (a file it has not measured counts as 900 s a pass), so a 50-run proof of ten
specs needs one dispatch and no split by hand (as many run at once as on any other run, the rest waiting for a free leg); a plan past GitHub's 256 matrix jobs fails at the run's first job, naming the
limit. A spec the chat's open time or the budgets measure (`chat-steps`, `message-drawn`, `face-frames`,
`settings-engine-fanout`, `navigation`) matches no test on a shard, so naming one fails the same way. A shard runs its entry its share of `repeat_each` (20 when the input is left out) with `--retries=0` and
`--trace retain-on-failure`, in the same image, with the same four lanes, as the merge queue's shards; Playwright's own report
names how many repeats failed, and the report and the traces of the failed ones are uploaded with the run. The fast job and the
image run beside them; the database, the chat's open time, the cloud walk, the install proof and the budgets do not. A run with
no `repeat` is what it was. A proof hack that edits `ci.sh` or `ci.yml` and marks its line `TEMPORARY` is no longer needed,
and `./ci.sh static` fails on one, so it can never reach `main`.

The retry stays, and nothing is set aside by itself, except by the merge queue's quarantine below (#2747). An issue that is
due is built like any `ready-for-agent` ticket: its session fixes the test at its cause, or sets it aside for 7 days by the
rule below. No triage round, sweep or watch moves a `flaky` issue: the 7-day sweep of `needs-info` issues (#2398) and the
watch's reopen (`flaky-watch.yml`, #2544) are gone, since a test's count lives in the ledger.

### One problem, one issue (#2544)

Measured on 2026-12-11 over the 266 `flaky` issues ever opened, a test's issue closed and the same test later opened a fresh
one 30 times, 21 of them closed by a fix's pull request, and one fault was filed as several issues (a test's English and
Arabic runs, a hand-written diagnosis beside them), so no one issue reached three repeats in 7 days. Two rules keep one
issue per problem:

1. **A test keeps its issue, open or closed** (#2902): the recorder finds a test's issue among every `flaky` issue and
   reopens it when the test is due, and a recording within 7 days of a fix's close reopens it at once, because the fix did
   not hold ("Recording an unstable test", above). A fix's close is never reopened for a watch.
2. **Tests of one problem are merged into the oldest issue**: a test's English and Arabic runs, and a hand-written
   diagnosis of the same test. The session or person who merges them writes the other tests' titles in that issue's body,
   one per line, and closes the others as duplicates of it (`gh issue close <n> --duplicate-of <oldest>`):

   ```
   ## Also records
   - Flaky browser test: plan-board-checklists.spec.ts › a Member adds checklists … in Arabic (#1374)
   ```

   `flaky-record` records a test on the issue whose title is the test's title, or whose list holds that title: an open
   issue wins over a closed one, and a closed one over one closed as a duplicate; within each, the issue's own title wins
   over a list line, and of several matches the oldest issue wins (`recordingIssue` in `scripts/flaky-record.mjs`). The one
   list of `flaky` issues the job reads returns each body, so this adds no read. The ledger counts each test by its own
   title, and the recordings of tests one issue records make one plan for that issue.

### The shape of a flaky issue (#2757)

Of the 127 flaky issues closed by a merged pull request between 2026-11-27 and 2026-12-11, 76 were fixed in the app's own code, and the same few shapes kept coming back in new places (spec #2749). So each `flaky` issue names its shape, and a shape that comes back 3 times in 14 days opens one design issue instead of a fourth fix in a fourth place.

Each issue carries one `Shape:` line in its body. The recorder writes `Shape: unknown` (`scripts/flaky-record.mjs`); the pull request that closes the issue sets it to one of these, with the example the spec gives, or to `other` (below):

| Shape | The fault | Example |
|---|---|---|
| `several reads` | several reads of one screen's state land in any order, and the last one wins | the newest page's read drops a card the older page's read drew (#2372); Settings › Apps reads the Company's apps twice per open (#2634) |
| `socket order` | the chat socket's frames arrive in an order the page did not expect | a Turn's end arrives before its send is answered, so the message thinks for ever (#1759, #1795) |
| `render or timer` | a React render or timer fault | callbacks rebuilt on every render feed the live store until React's update limit (#2225); a timer starts before the frame that shows it (#1959) |
| `test wait` | the test waits on time or a count, not on an event | a fixed step count; a port worked out from another port |
| `acted before ready` | the test acted on a control the server drew before the page had wired it, and the act was lost | a click on a Settings › Models row's head before React hydrated it (#2720, #3271, #3275); a top-bar press before page/menus.js wired the button (#3091) |
| `CI` | CI itself | a cache that pushes `main`'s entry out; a file written into the checkout |

- **Acted before ready** (#3226): a press, a click or typing that met a control the server drew before the page's scripts gave it its handlers is its own shape, not `test wait`: the test waited on no time or count, it acted too early. Its source is fixed once: the page says when it is wired (`data-wired` on its root element, from the app's root layout, `lib/wired.tsx`, and the Plan board's last module, `addons/plan-board/public/page/wired.js`), and every act of a browser test (a locator's, a page's, the keyboard's and the mouse's) waits for that and for React's own mark on its control (`tests/wired.ts`, installed on every context by `tests/offline-browser.ts`), so no spec waits for it itself (`tests/hydrated.test.mjs`). A spec whose subject is a press made before then holds the page's scripts and says so with `test.use({ actBeforeWired: true })`; one that needs the page wired for something that is no act (a click timed inside the page, an error forced in it) waits with `expect(locator).toBeWired()`. #3226 moved #2720, #3271, #3275 and #3091 from `test wait` to it.
- **Several reads** (#4455): the order of ADR 0063 was on `main` when #2434, #3826 and #4413 failed, but only four files used it; every other screen kept a counter or a flag of its own, or nothing. Its source is closed by one door and one check: a screen asks each read through `ask` or `take` of `lib/read-order.ts` (`useReads()` of `app/settled.tsx` in a component, which also holds its region busy; `page/read-order.js` on the Plan board), and `scripts/ordered-reads.mjs` fails `./ci.sh tree` naming the file and line of a read that reaches a screen any other way. A component test lands the answers in the order it chooses with `holdReads` (`tests/components/held-reads.ts`).
- **Several reads, an answer about a part** (#4455): `settings-apps.spec.ts` "one sign-in connects an app for every picked Agent" failed under a disorder seed with one Agent's row reading Checking… for good. The list of Apps and each App's test are two reads of one state, and the server keeps a verdict for each Agent as its own test ends, so a list read halfway (or after one Agent's Connected tools were opened) said the App was connected while an Agent of it was not tested, and the page, which looked at the App's state alone, asked for no test. A read whose answer can be true of a part only is judged by its parts: the page now asks while any Agent of the App reads as checking (`awaited` in `app/company-apps-read.ts`). No check of the source sees this one: the read is ordered; what it says is incomplete.
- **Several reads, a form drawn anew** (#4455): `plan-board-list-menu.spec.ts` "a Member uses every act of a list's menu" failed under a disorder seed: the place chosen in Move list went back to the list's own when the move made just before it was answered and the board was drawn again, so Move moved nothing. An open form of a list (its copy's name, its place, its card limit) is now the same element while the board is drawn around it, and takes the lists the board has now (`keptMenu`, `page/list-menu.js`); every other form of the page already kept what is typed in it. No check of the source sees this one, as whether a part drawn anew holds a person's unsaved choice is in no one file: `tests/plan-board-list-forms.test.mjs` fills each form and reads the board again under it.
- **Several reads, an order told by the clock** (#4455): `company-apps.test.mjs` "Reconnect on one Agent restores every Agent" read "checking" for a refusal that is kept. An App's test is kept only when it began after the last write to the Engine, and both were compared by the millisecond, so a test that began in the write's own millisecond was dropped (`lib/settings-part-kept.mjs`). What is still on its way when a write ends is taken off its list, so the list says it, and no clock is asked. Where a clock must order two things, a tie falls to the side that is right either way, and a test holds the clock still (`t.mock.timers`).
- **Several reads, a change saved beside the order** (#4455): `plan-board-board-menu.spec.ts` "an Admin uses the board menu" failed under a disorder seed with the star it had pressed off again for good. The star and the watch are parts of the board the page holds, but were saved with `api('PUT', …)` and not by the board's own `write` (`page/board.js`), so a read of the board asked before the press knew of no change and took it back as it landed. `scripts/ordered-reads.mjs` (`savedBeside`) now names a function of the Plan board's page that changes `held.board` and saves it any other way.
- **Several reads, a drag begun as the board is drawn** (#5765): `plan-board-list-menu.spec.ts` "a list dragged toward the board's start" failed under a disorder seed: a read of the board answered between the press and the pointer's first step drew every list anew, and `page/drag.js` dropped the drag because the pressed element was gone. The drag now takes the list or the card by its id when it begins, as ADR 0064 has every control do (`plan-board-drag-redrawn.test.mjs`).
- **Test wait** (#3924): `aria-busy` and `fixed-waits` were on `main` when #2381, #3642 and #3883 failed; what each lacked was a shared wait for a signal the page already gives. A test measures an element only once its motion has ended through the one wait, `motionEnded` (`tests/settled.ts`: it waits for every finite animation, ignores an endless one, leaves out the ones a test names, has a limit and names the element), and `fixed-waits` refuses a test's own copy of it (a `Promise.all` over the `finished` of what `getAnimations` found, or an `expect.poll` that reads `getAnimations`). A file goes to a composer by its picker, a paste or a drop through one step, `giveFile` (`tests/composer-files.ts`), which waits for the composer to be free of the message before (`aria-busy="false"` on its box) and for the file's tile. #3642 measured a slow call from the wrong moment; its fix (25048fa) measures from the end of the call's deadline.
- **Test wait, a measure** (#4772): of the 88 browser tests that passed only on a retry from 2026-12-14 to 2026-12-24, ten read a box while its element moved or was replaced: `motionEnded` was one more wait a spec had to remember before each of about 330 measures. The wait is now every measure's own, as the wait for a control's handlers is every act's: `locator.boundingBox()`, and an `evaluate` whose function reads a place or a size, waits until the element is at rest and reads it in one step (`tests/at-rest.ts`, installed on every context by `tests/offline-browser.ts`), so no spec waits for it itself. A spec whose subject is the motion says so with `test.use({ measureInMotion: true })`.
- **Test wait, one look** (#4772): fourteen of the 88 read a value once, before what they expected was there. On the page, `fixed-waits` refuses `expect(await row.textContent()).toBe(…)` and its like: the locator's own matcher, or `expect.poll`, waits, and so is one kept in a value first when it waits for nothing at all (`const names = await rows.allTextContents()`). In the database, `laneRowsAsync` and `laneRunAsync` read once the writes the test's pages sent are answered (`tests/writes.ts`), since a route acts on the Engine, writes its Activity line and then answers. What neither sees, and a review has to: one look at the fake Engine's own state, and what a route writes after its answer.
- **Test wait, a page left early** (#4772): `agent-archive.spec.ts` failed under a disorder seed: it saw the fake Engine take the restore, opened the list of Conversations in the same moment, and the list was drawn before the route had answered, without the row, and stayed so. 54 places leave a page right after an `expect.poll` over the server's side of an act. `page.goto`, `reload`, `goBack` and `goForward` now wait until the writes the test's pages sent are answered (`tests/writes.ts`), so no spec waits for it itself; a spec whose subject is leaving in the middle holds its write, which is waited for once.
- **Test wait, an act made again** (#4772): some forty tests made a press, or typed a word, again until it took, from the time before an act waited for its target to be wired (`tests/wired.ts`). A second press hides one the page lost, which is a fault, and can undo the first (#4887). `fixed-waits` refuses an act inside `expect.poll`, `toPass` or `vi.waitFor`: act once, then wait for what it does. Two files mean it, and `ACTED_AGAIN` in `scripts/fixed-waits.mjs` says why.
- **Test wait, a press at a measured place** (#4772): a test measured a card, the board drew itself anew within 30 ms, and the press at the measured place landed on the column under it, so no drag began (`kanban-card-edit.spec.ts`, 1 run in about 20 under a disorder seed). A pointer that presses at a place the test measured with `boundingBox()` now goes to that element where it stands at that moment (`whereMeasuredIsNow` in `tests/at-rest.ts`, called by `mouse.down`, `click` and `dblclick` in `tests/wired.ts`); letting go forgets what was measured.
- **Test wait, a held lock** (#4772): a spec that shows two sessions meeting (a request that must wait for a removal under way) held the row in a transaction with `select pg_sleep(3)`, so on a slow machine the lock was gone before the test looked. `laneWaits(sql, ask, meanwhile)` (`tests/lane-db.mjs`) holds it until Postgres says that what was asked waits for exactly that transaction, runs `meanwhile`, then commits, and fails an ask that never waited; `laneHeld(sql, work)` holds it while `work` runs. `fixed-waits` refuses a `select pg_sleep` in a browser test.
- **Test wait, a node test** (#4857, #4772): `hermes-apps.test.mjs` waited for a call to reach the stand-in Engine for 200 pauses of 5 ms, went on without it when the runner took longer than that second, and took a pull request out of the queue. Fifteen waits of the node tests had that form; each now waits with `until` (`tests/until.mjs`), or for the event itself, and `fixed-waits` refuses a new one. What it does not see is one pause that stands for a wait (`await sleep(50)`, then what those 50 ms were for), since most pauses are there to see that nothing happens. To find those, run the file with each of its own pauses cut to nothing (`node --import ./scripts/cut-pauses.mjs --test tests/<file>.test.mjs`): a test that then fails was waiting. Four were found so among the 160 or so files that hold a timer, and wait for what they need.
- **Test wait, a failure nobody read** (#4772): some 300 calls that set a browser test up (`await call(…, 'POST', …)`) never look at their answer. When the server failed one, the test went on and failed lines later on a count or a name, passed on its retry, and was taken for a test that looked too early (`plan-board-notifications.spec.ts`: the database had ended a person's Undo over a deadlock, answered 503). A call a test makes itself that is answered 5xx now fails there, naming the call and the answer (`tests/offline-browser.ts`); one whose subject is that answer passes `failOnStatusCode: false`.
- **Test wait, a glance that waits** (#4772): `update-ready.spec.ts` "a failed update" moved its page's clock between two looks at a toast, and looked with `textContent().catch(() => null)`. That waits for a toast to come, so the clock was never moved, the test sat out the page's whole minute, half of its limit, and its check of "within a minute" compared 0. A glance that may find nothing uses `count()` or `allTextContents()`, and `scripts/fixed-waits.mjs` refuses the other. Once the clock moved, the same test showed two more of its own faults: it counted a toast's 8 seconds from its words and not from the frame they start at, and it expected an item to be gone that the product keeps (#3411), which held only before the page had read again.
- **Test wait, gone before it came** (#4772): a check that something is not there passes at once, so one made before the page has drawn it says nothing. `update-ready.spec.ts` held such a check of an item the product keeps, and `conversation-queue.spec.ts` "a queued message the Engine took" looked for the queue's panel before the reloaded page had drawn it. The source does not show it: the same line is right after an act and wrong before a read. A run does. On 2026-12-25 the whole browser suite ran once with every absence that passed looked at again 0.8 seconds later, the test standing still meanwhile (branch `lab/absent-probe`): one came back, that panel. So wait first for what comes after it: the request, the row, the words.
- **Set**: `node scripts/flaky-shape.mjs set <issue> "<shape>"` (needs `gh` and `REPO=growthmora/gtmworks`) writes the line. `unknown` is no shape: a line that is missing, empty or names none of the six reads as unknown.
- **Other** (#2891, #2902): a cause that fits none of the six is set as `Shape: other: <the cause it found, in one line>` (`set <issue> "other: <cause>"`). Both design issues opened before it (#2848, #2858) were built on shapes set to the nearest of five. `check` accepts `other` only with its cause: `Shape: other` with none fails it, naming the form. An `other` issue counts toward no design issue.
- **Check**: `check` reads each `flaky` issue a pull request's body closes, and fails the pull request that leaves one unknown, with one error per issue naming the six shapes, `other: <cause>` and the command (`node scripts/flaky-shape.mjs check-pr`). The issue is read from GitHub, so after setting the shape push or edit the pull request to have `check` read it again. An issue that is not `flaky` is not looked at.
- **Existing issues**: the `Flaky shape` workflow (`.github/workflows/flaky-shape.yml`) gives every open `flaky` issue with no `Shape:` line `Shape: unknown`, when `scripts/flaky-shape.mjs` lands on `main` and on demand (`gh workflow run flaky-shape.yml`); an issue that has the line is left alone, so it is a once. 
- **Counted**: when a person closes a `flaky` issue as completed with a shape set, the workflow's `stamp` job writes `Fix closed: <time> at <commit> by #<pull request>` into the issue (the merge that closed it, #3529, #3660, or the time alone when no merge closed it for sure; the issue's own record of the close, which the recorder reads for the 7 days a fix is held to, and which stays when a later reopen takes GitHub's closed time away; it reads the issue again first, so a later edit is kept), and its `count` job, one at a time, counts the stamped issues of each shape whose test last failed inside 14 days: an issue counts by its newest recording (the recorder's comments and the recordings it listed), or by its stamp when it has none, never by the close itself, so a pull request that only proves an earlier fix held opens no design issue (#2927: #2982, #3060, #3073, #3086, #3093 and #2780 closed old issues on 2026-12-12 and opened #3055 and #3068). The count reads every stamp and no event, so a run GitHub drops from its queue loses nothing. A close by CI's own tooling (`github-actions[bot]`) is not a fix, and an issue closed with its shape unknown or `other` counts toward none.
- **The ledger dates it too** (#3113): an issue's newest recording is also read from the flaky test ledger (its tests' entries, `ledgerOf`, of the ledger's 14 days), since the recorder writes the ledger first and only warns when its comment on the issue fails; a retry whose comment failed still dates its issue. An issue stamped before the window is read too when the ledger holds a retry of its test inside it, so a reopened issue whose fix did not hold counts by that retry; an issue closed as a duplicate sits out, as its test's retries date the issue it duplicates, so one problem is one vote (#3179). A ledger that cannot be read fails the count, which decides nothing until the next close's count.
- **Unread, not counted** (#3113): an issue whose comments cannot be read sits out that count, with a warning, so neither its body nor its stamp dates it on evidence the count never read; the count goes on for every other issue, and the next close's count reads it again.
- **Opened**: when one shape is set on 3 such issues, and no design issue of the shape is open, one issue opens at `priority:p0`, titled `design: fix the source of the "<shape>" flaky shape …`, naming the three and what the spec asks for at that shape's source. A fourth issue of the shape adds itself to that issue's list, with one comment, and opens no other; the design issue is found by its marker under any `priority:*` label, so triage may move its priority. A design issue that was closed has had its fix: the issues it named are not counted again, nor is an issue whose test last failed before that close, so the next one needs 3 new ones that failed after it. Only a close as completed or as a duplicate (triage's close of a source built under another issue: #2848, a duplicate of #2753) is the source fixed and moves that cutoff; a close as not planned moves no count (#3113). An issue named by a design issue of another shape, moved to this shape since, is not counted again for a failure before that design issue closed as its source fixed; a failure after that close is a recurrence and counts here, and while the design issue is open, or after it closed as not planned, the issue counts here (#3226). The design issue carries no `flaky` label, so the recorder leaves it alone.

## The quarantine (#2747)

A flaky test that fails the merge queue loses its throughput: on 11 Dec 2026, 39 of 144 group runs failed (27%), 18 of 25 sampled failures were a test and not a boot fault, and each failed group sends every entry behind it to run again, about 30 minutes each. A test therefore leaves the queue's run, and only the queue's, once its failure has failed the groups of 2 different pull requests, until its fix merges. Retrying a failed test inside the queue is not done: a retry hides the flake instead of fixing it (decision 0168).

- **The list** is `tests/quarantine.json`, each entry `{ "test": "<file> › <title>", "issue": <n>, "since": "<ISO date>" }`, the test written as its `flaky` issue's title writes it (`<file> › <describe …> › <name>`) and `issue` that issue. A group of the merge queue runs the browser suite with `GTMWORKS_QUARANTINE=true` (`ci.yml`), which makes `playwright.config.ts` leave the listed tests out (`scripts/quarantine-list.mjs`, Playwright's `grepInvert`). A push to `main` and a manual run with `full=true` run every test, the listed one included, and so does the `specs` stage of a pull request that changes its spec file; a pull request's light stage runs no other browser test ("What runs when"). A fix, or a fault the quarantine hid, therefore shows on `main` at once. A listed name that no test has fails the node tests, so an entry cannot quietly skip nothing.
- **In**: when a group of the queue fails, `quarantine.yml` reads every failed group of the last 4 hours (the same bar the queue watch raises its issue to `priority:p0` by): each shard's own Playwright report, the `browser-times-<n>` artifact, names the tests that failed after their retry, and the group's branch names its pull request. A test that failed the groups of 2 or more different pull requests, is not listed, and passed on a retry (the flaky test ledger holds a recording of it within 14 days, or the recorder commented on its open `flaky` issue within 14 days, #2902, #2960: a person's comment or edit shows no retry; the ledger's and the recorder's comments count only when the workflows' bot, `github-actions[bot]`, wrote them, and a recorder comment counts only when it was made, not edited, within 14 days and names the test in its hidden `flaky-retry` last line (a failure line above it that quotes a marker names nothing), as one issue may record several tests; a comment read that fails shows no retry of that test alone), is added by one pull request that arms auto-merge on itself and never closes the issue (it says "Quarantines #n"). A pull request opened with the workflow's token starts no `pull_request` run, so the workflow asks for `check` with a manual run of `ci.yml` on the branch, which shows on the pull request's head. A test that did neither is not listed: it never passed on a retry, so it is more likely a fault a change made than a flake, and it keeps failing the queue as before. The workflow opens or reopens the test's issue at `priority:p0` and `ready-for-agent` before it opens the pull request (a test the ledger shows with no issue yet gets a new one naming its recordings, opened only once the list is judged sound, and giving way to an older one the recorder opened at the same moment; one with a closed issue has it reopened), so its fix is built first. Several tests of one issue are added one pull request each: a pull request is waiting for a test only if its body names that test. Each proposal has its own branch (`quarantine/<day>-<issues>-<hash of its tests>`), the issue's labels are set before anything is pushed, and a branch left with no pull request by a failed step is written again by the next run. An open proposal is finished (its check asked for, auto-merge armed) on every run, whether or not a test is due, and a new one is built from `main` as it is then. One proposal is open at a time (two made from one list conflict when the second merges): a test that is due meanwhile is opened after it merges, which it is, as it keeps failing the groups.
- **Out**: only with the fix. `check` fails a pull request that closes the issue of a listed test and keeps its entry, and one that removes an entry and does not close its issue (`node scripts/quarantine.mjs check-pr`; the body is read again on every edit). The pull request that closes a `flaky` issue repeats its tests 50 times with no retry before it can merge (`flaky-repeat`, #2545), so the entry leaves only on a fix that held.
- **A limit**: at most 10 entries (the node tests fail an 11th, and the workflow leaves the test in the queue and comments on its issue), and an entry older than 7 days fails `Quarantine daily`, which reopens its issue at `priority:p0` and `ready-for-agent` with one comment. The list is never a second, weaker suite, and a sign-in or Company isolation test, by its spec's file name or by its case row, is never on it, as it is never set aside (the node tests fail such an entry, and the workflow leaves such a test in the queue). The workflow acts only on its own pull requests: a `quarantine/` branch of this repository into `main`.
- **Visible**: the `check` summary of every merge-queue run lists the tests it skipped, with their issues.

## Setting a test aside (#336)

A browser test that fails now and then may be set aside for 7 days at most, so one bad test does not block every pull
request (vault decision 0036). To set it aside:

1. Use the test's `flaky` issue (Recording an unstable test, above), or open one for a test that has none yet (its
   recordings are in the flaky test ledger).
2. Skip it with Playwright's own skip, `test.fixme(...)` (or `test.skip(...)`), with a one-line comment naming the
   issue. No rerun lane exists, and nothing sets a test aside by itself (the merge queue's quarantine, above, skips a test in the queue's run alone).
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
the browser suite keeps permissions 73 and Company isolation 21. #922 removed the Channel cases among them with the feature they guarded (Channels are switched off, spec #921): who reads and writes a Channel's rows, which stay until the removal spec, is still guarded in the database by `supabase/tests/channels.sql`, `team_channels.sql` and the other Channel tests there. #1034 removed the Projects page's three cases with it (a project is the name on a Card, which the Engine keeps): the filter on the board stays guarded by `kanban-card-edit.spec.ts` and `kanban-lines.spec.ts`, and the page's old address opens the board (`projects-off.spec.ts`).

## Every file

Browser runtimes are from main's last full CI run before this change (run 43623167814, one worker); `node --test` runtimes
are one local run per file. Helpers are imported by tests and guard nothing alone. Each row lives in `tests/rows/`, as a
file of its own, the file's row first, written a line to each thing it says (below), and a spec's case rows under `## Cases`: a new test writes its row beside it, and
`node scripts/testing-doc.mjs --print` prints every row as a table, sorted by path.

### How a row is written

A file's row is written a line to each thing it says (#2522), so that two pull requests that extend the same test add
two different lines and git merges them. A row kept as one long table line conflicts for certain between any two of them,
and each conflict costs a merge of `main` and a full CI run. A line is the cell's name, a mark and the text; the cells
come in this order, and `--print` joins their lines back into the one table row:

```
file: `activity-log.test.mjs`
promise: A step an Agent handed over has one row, its person's Done it (#139).
promise: A Card put back by "Undo" reads as "moved the card back" (#168).
runtime: 1.6 s
also guarded by: activity-log.spec.ts
decision: keep
decision, extended (#147)
decision, extended (#370)
```

- The mark `:` begins a cell, or continues it after a space. The marks `,` and `;` continue it after that mark and a space,
  so `decision, extended (#147)` below `decision: keep` reads as "keep, extended (#147)". A cell's first line uses a colon.
- The promise has a line for each sentence, and a long sentence one for each clause that ends in its ticket's `(#n)`;
  the guards and the decision a line for each entry. A comma inside a parenthesis is the text's, not a break.
- **A ticket that extends a test adds its own lines and edits no line of another ticket**: a clause for what it added
  to the promise, next to the line it extends rather than after the last one, and `decision, extended (#n)` for the
  decision. Rewording another ticket's line is the conflict this shape exists to avoid: if it is wrong, open an issue.
  Two lines added at exactly the same place (both after the last line of a cell) still conflict in git; an extension
  file (below) never does.
- **An extension file keeps a ticket's additions apart from every other ticket's** (#3278): instead of editing the row
  file, write your lines in `tests/rows/<test>.extensions/<n>.md`, n your ticket. It holds only your own new evidence:
  lines of the promise, the other guards and the decision, new case rows, and `case "<title>": <text>` lines that add
  to an existing case's reason. `--print` reads each extension's lines after their cell's own, its cases after the row
  file's, and its added reason at the end of that case's, in ticket order, so two tickets extending one test add two
  files and merge in either order. For #3244 extending `team-chat.spec.ts`, `tests/rows/team-chat.spec.ts.extensions/3244.md`:

  ```
  promise: Since #3244 the other Member's name is waited for as long as the message.
  decision, extended (#3244)
  | `team-chat.spec.ts` "a Member's name lands after the send" | stays | New (#3244): the writer's row is waited for. |
  case "two Members write in one team chat and each sees both messages with the right names": Changed (#3244): the name is waited for.
  ```

  `./ci.sh static` names an extension of no row file, one not named `<n>.md` or naming no `#n` of its own, a line
  that is no such line or touches the `file` or `runtime`, evidence written twice, a case another entry already has, and
  a reason added to a case with no row or already in it, a continuation (`,` or `;`) of a cell the row lacks, and an addition
  to a cell the row has as `—`. The file and runtime, replacing a `—`, and any rewording stay edits to the row file itself.
- `./ci.sh static` names a row that is one table line, a line out of its cell's place, and text that is no row line.
  A branch that wrote its row the old way converts it with `node scripts/testing-rows-lines.mjs`.
