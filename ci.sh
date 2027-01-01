#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
# The browser suite runs one lane per worker, each on a whole stack of its own (tests/lane.mjs, #69); lane 0 is the stack
# every other check uses. Each lane starts in the background and leaves its exit status beside its log.
lanes=${GTMWORKS_TEST_LANES:-1}
[[ $lanes =~ ^[1-7]$ ]] || { echo 'GTMWORKS_TEST_LANES must be 1 to 7' >&2; exit 2; }
# The areas `./ci.sh install` can name, one area of the install proof each (scripts/ci-install-check.sh); the whole proof
# is no area at all, never `all`, so a whole run is admitted only on its own measured floor and builds its fixed
# releases (#3710).
install_usage='install [first-install | companies | agents | agents-sandbox | backup | backup-engines | backup-store | proxy | rollback | update | previous-archive | release-update | sandbox-update | sandbox-update-failed | staged-update | staged-update-failed | sandbox-rollback | sizes | engines-update | one-line | updater | company-agents | measure | pages-switch | pair-handoff]'
usage() {
  echo "usage: ./ci.sh check | tree | fast | static | components | node | again <base> | database | images | integration | smoke | boot | plugin-before [base] | plugin-own [base] | plugin-store | specs | area-specs | flaky-repeat | disorder <seed> | chat-open | cloud-verify | budgets | $install_usage" >&2
}
install_chromium() {
  # The navigation budgets' browser and its system packages, as they have always installed them (#224); the browser
  # suite's shards get theirs from the workflow's cache, and install no system package (#404). It starts in the background
  # beside the budgets' npm ci (#359), so it runs the locked Playwright from a folder of its own: npm ci is rewriting the
  # checkout's node_modules meanwhile. The browser lands in the cache the checkout's Playwright reads.
  local version
  version=$(node -p "require('./package-lock.json').packages['node_modules/playwright'].version")
  mkdir -p playwright-report
  (cd "$(mktemp -d)" && npx --yes "playwright@$version" install --with-deps chromium) > playwright-report/chromium.log 2>&1 &
  chromium=$!
}
chromium_installed() {
  wait "$chromium" || { cat playwright-report/chromium.log >&2; echo 'Chromium did not install' >&2; exit 1; }
}
# Each lane's stack is the browser suite's (GTMWORKS_LANE_GATEWAY=true, #3814): its Auth names the lane's own address as its
# tokens' issuer, where the lane's gateway serves Supabase (scripts/local-db.sh). `start_lanes false` builds lane 0 on the
# stack's own address instead, for a run that serves lane 0 without the gateway first (the proxy suite, the image boot).
start_lanes() {
  local first=${1:-true} gateway
  mkdir -p playwright-report
  for ((n = 0; n < lanes; n++)); do
    rm -f "playwright-report/lane-$n.status"
    gateway=true
    if [[ $n == 0 ]]; then gateway=$first; fi
    nohup setsid bash -c 'GTMWORKS_LANE_GATEWAY=$2 LANE=$1 bash scripts/local-db.sh > "playwright-report/lane-$1-db.log" 2>&1; echo $? > "playwright-report/lane-$1.status"' _ "$n" "$gateway" < /dev/null > /dev/null 2>&1 &
  done
}
wait_lanes() {
  for ((n = 0; n < lanes; n++)); do
    second=0
    while [[ ! -s "playwright-report/lane-$n.status" ]] && ((second++ < 900)); do sleep 1; done
    if [[ $(cat "playwright-report/lane-$n.status" 2> /dev/null) != 0 ]]; then
      cat "playwright-report/lane-$n-db.log" >&2; echo "browser test lane $n did not start" >&2; exit 1
    fi
  done
}
# The cached Supabase images load while the packages install, and the stage ends by saying how many images the registry
# served (scripts/supabase-images.sh, #259).
load_images() {
  bash scripts/supabase-images.sh load &
  images_pid=$!
}
images_loaded() {
  wait "$images_pid" || echo 'supabase images: the cached archive did not load' >&2
  images_before=$(mktemp)
  bash scripts/supabase-images.sh list > "$images_before"
  trap 'bash scripts/supabase-images.sh pulled "$images_before" || true; rm -f "$images_before"' EXIT
}
# The fast steps' logs and the budgets job's test results go under ci-ledger/<job> (Playwright empties test-results/ when
# it starts); a failed budgets job on main reads its results back (scripts/budget-regression.mjs). Prints the folder.
ledger_dir() {
  local dir="ci-ledger/${GITHUB_JOB:-$1}"
  rm -rf "$dir" && mkdir -p "$dir"
  echo "$dir"
}
case "${1:-check}" in
 check)
  # Every stage in order, for local use. CI runs them as parallel jobs, each only when its files change
  # (.github/workflows/ci.yml, scripts/ci-areas.mjs).
  bash ci.sh fast
  bash ci.sh database
  bash ci.sh boot
  bash ci.sh plugin-before
  bash ci.sh plugin-own
  bash ci.sh smoke
  bash ci.sh budgets
  bash ci.sh integration
  bash ci.sh chat-open
  bash ci.sh cloud-verify
  ;;
 fast | static | components | node)
  # The fast layer's steps at the same time, each with its own result (scripts/ci-fast.mjs, #258): `static` leaves out
  # the component tests and `components` runs only them. CI restores the dependencies and the browser before this
  # (.github/workflows/ci.yml), and COMPONENTS=false, the first job's answer, skips the component tests. `node` runs only
  # the node tests, a share of them with NODE_SHARD=<n>/<of>: CI's `node` job runs them so, and NODE_TESTS=false leaves
  # them out of its `fast` job (#4182).
  dir=$(ledger_dir "$1")
  case $1 in
   fast)
    chosen=()
    if [[ ${COMPONENTS:-} == false ]]; then chosen+=(--skip components); fi
    if [[ ${NODE_TESTS:-} == false ]]; then chosen+=(--skip node); fi;;
   static) chosen=(--skip components);;
   components | node) chosen=(--only "$1");;
  esac
  node scripts/ci-fast.mjs "$dir" ${chosen[@]+"${chosen[@]}"}
  ;;
 tree)
  # Before a push: the rules the repository holds its own files to, alone (treeSteps in scripts/ci-fast.mjs, #4182).
  node scripts/ci-fast.mjs "$(ledger_dir tree)" --tree
  ;;
 again)
  # The node and component tests a pull request adds or changes, up to ten times over (scripts/repeat-tests.mjs, #4182).
  # The logs stay apart from the job's own, which the node shard before this wrote.
  rm -rf ci-ledger/again
  node scripts/repeat-tests.mjs run "${2:-}" ci-ledger/again "${3:-1/1}"
  ;;
 database)
  # Migrations replayed and verified, row-level security and grants, on lane 0's stack.
  load_images
  if [[ "${CI:-}" == "true" ]]; then
    npm ci
  fi
  images_loaded
  bash scripts/local-db.sh
  # Every verify file in one psql session, each reported by name (#259).
  container=$(< supabase/.temp/lanes/0/db-container)
  # The committed schema snapshot is what the migrations produce (#780).
  node scripts/schema-snapshot.mjs check "$container"
  node scripts/verify-db-session.mjs "$container" supabase/migrations/*.verify.sql scripts/check-rls.sql
  # The session itself, on real psql: a file whose statement fails must fail with that statement's error.
  if canary=$(node scripts/verify-db-session.mjs "$container" tests/verify-db-session-canary.sql 2>&1) \
    || [[ $canary != *'tests/verify-db-session-canary.sql: division by zero'* ]]; then
    echo "$canary" >&2; echo 'the verify session did not fail its canary with its error' >&2; exit 1
  fi
  echo 'verify session canary: a failed statement failed its file with its error, as it must'
  npm run test:db
  ;;
 integration)
  # Any further arguments go to the browser suite; CI passes --shard=<i>/<n>, n its matrix's count (#335, #404, #653, #710, #755), and the proxy suite runs in
  # shard 1 only. A shard runs the spec files scripts/browser-shards.mjs gives it, split by measured time, in place of
  # Playwright's own --shard, which splits by test count (#653).
  # --light=<base> is for a session's own run (#2364): the specs the change touches or that import a changed file, chosen
  # by the same script, with no image and no proxy suite. No CI job runs it: a pull request runs no browser suite and the
  # full suite after the merge runs every shard (#2494, #2800).
  shift
  shard='' light='' args=()
  for arg in "$@"; do
    if [[ $arg == --shard=* ]]; then shard=${arg#--shard=}
    elif [[ $arg == --light=* ]]; then light=${arg#--light=}; [[ -n $light ]] || { echo 'the light check takes its base as --light=<ref>' >&2; exit 2; }
    elif [[ $arg == --light ]]; then light=origin/main
    elif [[ $arg == --shard ]]; then echo 'the browser suite takes its shard as --shard=<i>/<n>' >&2; exit 2
    else args+=("$arg"); fi
  done
  set -- "${args[@]}"
  # A shard is its spec files, which Playwright would add to any other filter given beside it rather than narrow.
  [[ -n $shard && $# -gt 0 ]] && { echo "the browser suite runs a shard with no other arguments: $*" >&2; exit 2; }
  [[ -n $light && $# -gt 0 ]] && { echo "the light check runs the specs its change names, with no other arguments: $*" >&2; exit 2; }
  [[ -n $shard && -n $light ]] && { echo 'the browser suite runs a shard or the light check, never both' >&2; exit 2; }
  proxy=true
  [[ -n $shard ]] && [[ $shard != 1/* ]] && proxy=false
  [[ -n $light ]] && proxy=false
  files=()
  if [[ -n $shard && -n ${CI_REPEAT:-} ]]; then
    # A manual run's `repeat` (#2566, scripts/ci-repeat.mjs): this shard runs its one entry, a spec file and perhaps a
    # grep, its share of CI_REPEAT_EACH (split by measured time to fit the job's hour, #2865) with no retry and a trace
    # kept for a failed repeat, on the same image and lanes as the
    # queue's shard. The proxy suite and the shard's own files are left out.
    proxy=false
    mapfile -t args < <(node scripts/ci-repeat.mjs args "$CI_REPEAT" "${shard%%/*}" "${CI_REPEAT_EACH:-}")
    [[ ${#args[@]} -gt 0 ]] || { echo "browser shard $shard has no entry of the repeat input" >&2; exit 1; }
    set -- "${args[@]}"
    echo "browser shard $shard repeats: $*"
  elif [[ -n $shard ]]; then
    list=$(GTMWORKS_TEST_LANES=$lanes node scripts/browser-shards.mjs "$shard")
    [[ -n $list ]] || { echo "browser shard $shard has no spec files" >&2; exit 1; }
    mapfile -t files <<< "$list"
    echo "browser shard $shard: ${files[*]}"
  elif [[ -n $light ]]; then
    # The change against the base the changes job read, through the same suite list the shards use. A change no spec
    # imports, or a diff that cannot be read, runs every spec: the light check never hides a journey it cannot place.
    changed=$(mktemp)
    if git diff --no-ext-diff --no-renames --name-only -z "$light...HEAD" > "$changed" 2> /dev/null; then
      list=$(node scripts/browser-shards.mjs affected < "$changed") || list=all
    else
      echo "browser light check: cannot read the change against $light, every spec runs" >&2
      list=all
    fi
    rm -f "$changed"
    if [[ -z $list || $list == all ]]; then
      echo 'browser light check: every spec file'
    else
      mapfile -t files <<< "$list"
      echo "browser light check: ${files[*]}"
    fi
  fi
  # CI restores the dependencies and the browser from the fast job's caches before this, and installs Chromium alone on
  # a miss: the runner image has its system packages and fonts, so nothing here reaches a package mirror (#404). A local
  # run uses the checkout's own node_modules and browser.
  load_images
  images_loaded
  # Lane 0 serves the proxy suite first, on the stack's own address, and is rebuilt for the browser suite below.
  start_lanes false
  wait_lanes
  # The image and the proxy suite run inside it belong to the full check (#403, #2364); the light check drives the app
  # scripts/web.sh builds below.
  if [[ "${CI:-}" == "true" && -z $light ]]; then
    bash scripts/ci-image.sh
  fi
  # The browser suite's build is made while lane 0 serves the proxy suite below; lane 0's web server then only starts it.
  (LANE=0 bash scripts/web.sh build > playwright-report/build.log 2>&1) &
  build_pid=$!
  # The production-shaped stack (proxy, https, public-looking host) runs on the database exactly as the seed builds it and
  # changes it (an enrolled authenticator, an invited member), so the seed is rebuilt before the main browser suite.
  if [[ $proxy == true ]]; then npm run test:e2e:proxy; fi
  GTMWORKS_LANE_GATEWAY=true bash scripts/local-db.sh
  wait "$build_pid" || { cat playwright-report/build.log >&2; echo 'the browser suite build failed' >&2; exit 1; }
  # The measured budgets run on their own (`ci.sh budgets`), on a GitHub-hosted runner.
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes GTMWORKS_HOSTED_ELSEWHERE=true npm run test:e2e -- "${files[@]}" "$@"
  ;;
 specs)
  # The browser specs a pull request adds or changes, each run ten times with no retry (#2342): a test that fails one run
  # in three passed a pull request's one run too often, then failed the merge queue and every pull request behind it.
  # --retries=0 makes every failed repeat count, and Playwright's own report names the spec, the line and how many
  # repeats failed. Only the pull request's own spec files repeat, never the specs that import a changed helper (#2432):
  # that selection is often the whole suite, whose ten repeats cannot fit this job's hour, and the merge queue runs the
  # whole suite once. A helper-only change has nothing to repeat
  # and skips the stage, and so does a change to more spec files than the budget below. A changed spec of the `alone` or
  # `measured` project (chat-steps, message-drawn, face-frames, settings-engine-fanout, navigation) is repeated apart
  # from the others, after them, with the machine to itself as `chat-open` and `budgets` give it (#3598): every lane but
  # lane 0 is stopped first and the run has one lane. Run beside the other lanes' stacks, its first opens read 1.2 to 1.5
  # seconds on a cold, shared machine against a one-second budget, where `chat-open` reads 0.4 on the same commit.
  # SPECS_RUNNERS, the runners CI shares the ten repeats between (1, 2 or 5, #4182), leaves this one its share of them.
  shift
  base=${1:-}
  [[ $base =~ ^[a-f0-9]{40}$ ]] || { echo 'the specs stage takes the pull request base commit' >&2; exit 2; }
  repeats=$((10 / ${SPECS_RUNNERS:-1}))
  # The spec files this pull request adds or changes, from the one list the `area-specs` plan also leaves out (#3557). The
  # list's own status is read: a base the checkout lacks fails the stage, not a silent empty list.
  changed_file=$(mktemp)
  if ! bash scripts/pr-specs.sh "$base" > "$changed_file"; then
    rm -f "$changed_file"
    echo 'the specs stage cannot read the spec files this pull request changes' >&2
    exit 1
  fi
  changed=()
  while IFS= read -r -d '' spec; do changed+=("$spec"); done < "$changed_file"
  rm -f "$changed_file"
  if (( ${#changed[@]} == 0 )); then
    echo 'this pull request adds or changes no browser spec; the merge queue runs the whole suite' >&2
    exit 0
  fi
  # Past the budget the repeat cannot finish (#2317, #3745): ten repeats of ten spec files are about a thousand test runs
  # (the Plan board's ten specs, 960 runs, took 55.5 minutes in run 48607156510), and two slow files ran out the 90 minutes
  # alone (run 50475165640). The first job (scripts/ci-areas.mjs, which holds the budget of files and of measured minutes)
  # has already asked such a pull request for the browser suite once, in its shards, instead of this stage.
  over=$(node scripts/ci-areas.mjs --over-spec-budget "${changed[@]}")
  if [[ $over == true ]]; then
    echo "this pull request's ${#changed[@]} browser specs are past the budget of files or minutes the repeat takes; its browser verdict is the sharded suite's" >&2
    exit 0
  fi
  # Playwright takes a positional argument as a regex over the test's path, not a file name: escape each, so a path with
  # a regex character still selects its own file. The files it lists are then checked against the pull request's before
  # the repeats count as passed: a spec the filter missed would otherwise pass unrun.
  filters=()
  for spec in "${changed[@]}"; do filters+=("$(printf '%s' "$spec" | sed 's/[.[\*^$()+?{}|]/\\&/g')"); done
  expected=$(printf '%s\n' "${changed[@]##*/}" | sort)
  listed=$(npx playwright test "${filters[@]}" --list --reporter=json | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);const f=new Set;const w=x=>{for(const y of x.suites||[]){for(const t of y.specs||[])f.add(t.file.replace(/^.*\//,""));w(y)}};w(r);console.log([...f].sort().join("\n"))})')
  [[ $listed == "$expected" ]] || { echo "the specs stage selected other files than the pull request's specs: $listed" >&2; exit 1; }
  # The measured ones are the files Playwright lists for the `alone` and `measured` projects; the rest are functional.
  measured_files=$(npx playwright test "${filters[@]}" --project=alone --project=measured --list --reporter=json --pass-with-no-tests | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);const f=new Set;const w=x=>{for(const y of x.suites||[]){for(const t of y.specs||[])f.add(t.file.replace(/^.*\//,""));w(y)}};w(r);console.log([...f].sort().join("\n"))})')
  functional=()
  measured=()
  for i in "${!changed[@]}"; do
    if grep -qxF -- "${changed[i]##*/}" <<< "$measured_files"; then measured+=("${filters[i]}"); else functional+=("${filters[i]}"); fi
  done
  # Only the functional repeats need more than lane 0.
  (( ${#functional[@]} > 0 )) || lanes=1
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  status=0
  if (( ${#functional[@]} > 0 )); then
    GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes npx playwright test "${functional[@]}" --repeat-each=$repeats --retries=0 || status=$?
  fi
  if (( ${#measured[@]} > 0 )); then
    # A lane that does not stop leaves its stack beside the measured repeats, so their times are no verdict: the stage
    # fails, saying so (#3609's review).
    for ((n = 1; n < lanes; n++)); do
      if ! npx --no-install supabase stop --project-id "repo-lane-$n" > "playwright-report/lane-$n-stop.log" 2>&1; then
        echo "::error::browser test lane $n did not stop, so the measured specs did not have the machine to themselves (playwright-report/lane-$n-stop.log)" >&2
        status=1
      fi
    done
    # The functional repeats' report and lane 0's server log stay where the job uploads them (playwright-report/
    # html-functional, playwright-report/*.log): the measured repeats write a report and a server log of their own over
    # the same paths.
    if (( ${#functional[@]} > 0 )); then
      rm -rf playwright-report/html-functional
      [[ ! -d playwright-report/html ]] || mv playwright-report/html playwright-report/html-functional
      [[ ! -f playwright-report/server.log ]] || mv playwright-report/server.log playwright-report/server-functional.log
    fi
    GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=1 npx playwright test "${measured[@]}" --project=alone --project=measured --no-deps --repeat-each=$repeats --retries=0 || status=$?
  fi
  exit "$status"
  ;;
 area-specs)
  # The browser specs of the app areas a pull request changes, each run once (#3536): the workflow's `changes` job lists
  # them (scripts/area-specs.mjs, which holds the map and the time budget) and passes them here as arguments. They run as the
  # shards run them, with the suite's own retry and the measured and alone projects left to their jobs. A first argument
  # --shard=<i>/<n> runs one runner's part of them, as scripts/browser-shards.mjs splits them (#4182).
  shift
  shard=
  if [[ ${1:-} == --shard=* ]]; then shard=${1#--shard=}; shift; fi
  (( $# > 0 )) || { echo 'the area-specs stage takes the spec files to run' >&2; exit 2; }
  for spec in "$@"; do [[ $spec =~ ^tests/[A-Za-z0-9._-]+\.spec\.ts$ && -f $spec ]] || { echo "the area-specs stage takes spec files in tests/: $spec" >&2; exit 2; }; done
  if [[ -n $shard ]]; then
    list=$(GTMWORKS_TEST_LANES=$lanes node scripts/browser-shards.mjs "$shard" "$@")
    [[ -n $list ]] || { echo "area specs shard $shard has no spec files" >&2; exit 1; }
    mapfile -t part <<< "$list"
    set -- "${part[@]}"
    echo "area specs shard $shard: $*"
  fi
  # Playwright takes a positional argument as a regex over the test's path: escape each, so the file selects itself alone.
  filters=()
  for spec in "$@"; do filters+=("$(printf '%s' "$spec" | sed 's/[.[\*^$()+?{}|]/\\&/g')"); done
  # The files Playwright lists for those filters must be exactly the ones given, as in `specs`: a spec the filter missed, or
  # another it caught, would otherwise pass unrun or run unasked. A piece of a file, `<file>:<line>`, lists its file.
  expected=$(printf '%s\n' "${@##*/}" | sed 's/:[0-9]*$//' | sort -u)
  listed=$(GTMWORKS_HOSTED_ELSEWHERE=true npx playwright test "${filters[@]}" --list --reporter=json | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);const f=new Set;const w=x=>{for(const y of x.suites||[]){for(const t of y.specs||[])f.add(t.file.replace(/^.*\//,""));w(y)}};w(r);console.log([...f].sort().join("\n"))})')
  [[ $listed == "$expected" ]] || { echo "the area-specs stage selected other files than it was given: $listed" >&2; exit 1; }
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes GTMWORKS_HOSTED_ELSEWHERE=true npx playwright test "${filters[@]}"
  ;;
 flaky-repeat)
  # The tests of every `flaky` issue a pull request closes, each run 50 times with no retry (#2545, docs/testing.md). The
  # workflow's `changes` job reads the closed issues and shares the repeats between runners (scripts/flaky-repeat.mjs plan);
  # the file holds one runner's tests, each with its share of the 50 (`each`; all 50 when it names none). Each is
  # Playwright's file filter and an exact-title --grep. The script says how many repeats ran and how many failed, and
  # exits 1 on one.
  shift
  tests=${1:-}
  [[ -n $tests && -s $tests ]] || { echo 'the flaky-repeat stage takes the file of tests to repeat' >&2; exit 2; }
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes node scripts/flaky-repeat.mjs run "$tests"
  ;;
 disorder)
  # The disorderly fake Engine (#2756, tests/fake-hermes-disorder.mjs) and Plan board (#3082, addons/plan-board/disorder.mjs):
  # the Conversation, Settings › Apps and Plan board specs, and the seed's share of the rest (scripts/disorder.mjs files) under one seed, with no retry, so a race in the page fails with the seed that replays it.
  # Its Playwright report is playwright-report/disorder-<seed>/report.json, which the nightly workflow turns into issues.
  shift
  seed=${1:-}
  [[ $seed =~ ^[A-Za-z0-9-]+$ ]] || { echo 'the disorder stage takes a seed: letters, digits and dashes' >&2; exit 2; }
  mapfile -t files < <(node scripts/disorder.mjs files "$seed")
  left_out=$(node scripts/disorder.mjs left-out); [[ -n $left_out ]] || { echo 'scripts/disorder.mjs names no test to leave out' >&2; exit 1; }
  ((${#files[@]})) || { echo 'scripts/disorder.mjs names no spec file' >&2; exit 1; }
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  mkdir -p "playwright-report/disorder-$seed"
  FAKE_ENGINE_DISORDER=$seed PLAN_BOARD_DISORDER=$seed PLAYWRIGHT_JSON_OUTPUT_FILE="playwright-report/disorder-$seed/report.json" GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes npx playwright test "${files[@]}" --grep-invert "$left_out" --retries=0
  ;;
 smoke)
  # The fast gate's browser smoke set (#2800, decision 0175): the spec files tests/smoke.json names
  # (scripts/smoke.mjs reads and checks the list), on as many lanes as GTMWORKS_TEST_LANES, with no image and no proxy
  # suite, as one build of the app from the checkout. The merge queue's run leaves out the tests of tests/quarantine.json
  # (#2747, GTMWORKS_QUARANTINE). The whole browser suite runs after the merge, in `Full suite after merge`.
  mapfile -t files < <(node scripts/smoke.mjs files)
  ((${#files[@]})) || { echo 'tests/smoke.json names no spec file' >&2; exit 1; }
  echo "smoke set: ${files[*]}"
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=$lanes GTMWORKS_HOSTED_ELSEWHERE=true npm run test:e2e -- "${files[@]}"
  ;;
 plugin-before | plugin-own)
  # The app on the pinned Engine with the plugin of the main build before the change (#4491, scripts/plugin-before.mjs),
  # about a minute and a half once the Engine's image is here. The base is named, or CI's (PLUGIN_BASE), or where this
  # branch left main; on main itself, the commit before.
  # `plugin-own` is this app with its own plugin, where the change has another than the base's (#5950).
  base=${2:-${PLUGIN_BASE:-}}
  if [[ -z $base ]] || ! git cat-file -e "$base^{commit}" 2> /dev/null; then
    base=$(git merge-base HEAD origin/main)
    if [[ $base == "$(git rev-parse HEAD)" ]]; then base='HEAD^1'; fi
  fi
  # The Engine of `plugin-own` is this checkout's own.
  named=$base; proof=prove
  if [[ $1 == plugin-own ]]; then named=HEAD; proof=own; fi
  # Both Engines need the one pinned image and their stack its Node image, as the base names them, since the base's stack
  # runs: read through the mirror first (scripts/ci-install-machine.sh), so the stack pulls nothing itself (#4623).
  engine_image=$(git show "$named:scripts/engine-template.yml" | sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' | head -1)
  node_image=$(git show "$named:docs/engine-probes/engine-stack/stack.sh" | sed -n 's/^NODE=//p' | head -1)
  bash scripts/ci-install-machine.sh pull "$engine_image" "$node_image"
  node scripts/plugin-before.mjs "$proof" "$base"
  ;;
 plugin-store)
  # The plugin's first openings of a new store at once, in the pinned Engine (#4962), about 15 seconds once its image is here.
  bash scripts/ci-install-machine.sh pull "$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' scripts/engine-template.yml | head -1)"
  sh docs/engine-probes/plugin-store/run.sh
  ;;
 boot)
  # The fast gate's boot proof (#2800): the app image runs on a fresh stack, answers its health check with the database
  # reached, and its worker polls without an error (scripts/ci-image.sh). `--start` starts the stack in the background,
  # so CI builds the image meanwhile; `boot` alone waits for that stack (or starts one) and runs the proof, building the
  # image itself unless CI_IMAGE_PREBUILT=true.
  lanes=1
  if [[ ${2:-} == --start ]]; then
    mkdir -p playwright-report
    rm -f playwright-report/lane-0.status
    touch playwright-report/boot-started
    nohup setsid bash -c 'bash scripts/supabase-images.sh load; LANE=0 bash scripts/local-db.sh > playwright-report/lane-0-db.log 2>&1; echo $? > playwright-report/lane-0.status' < /dev/null > playwright-report/boot-images.log 2>&1 &
    exit 0
  fi
  if [[ ! -e playwright-report/boot-started ]]; then
    load_images
    images_loaded
    start_lanes false
  fi
  rm -f playwright-report/boot-started
  wait_lanes
  bash scripts/ci-image.sh
  echo 'the app and its worker boot from the image'
  ;;
 chat-open)
  # The chat's open time (project `alone`, #346) with a machine to itself, on the pull request too (#421): one lane's
  # stack, one build of the app and the one test, whose budget is one second (decision 0042).
  lanes=1
  # CI restores the dependencies and the browser from the fast job's caches before this, as the shards do (#404).
  load_images
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=1 npx playwright test --project=alone --no-deps
  ;;
 cloud-verify)
  # The walk a cloud session runs before a push (docs/agents/cloud-verify.md), as a stage of its own (#1221, vault
  # decision 0100): `npm run cloud:up` brings the stack up with the fake Engine and signs the seeded Owner in, and
  # `npm run cloud:verify` walks first run, sign-in, a message, Numbers, the board and Apps, writing a screenshot of each
  # step to test-results/cloud-verify, which the job keeps with the run. The stack is stopped afterwards, however the
  # bring-up or the walk ended; its logs stay in $TMPDIR/gtmworks-cloud.
  # CI restores the dependencies by the lock file's hash and the browser from the fast job's caches before this, as the
  # shards do (#404), and records the dependencies as the lock file's, so cloud:up installs nothing again.
  if [[ "${CI:-}" == "true" ]]; then
    bash scripts/cloud-session-setup.sh stamp
  fi
  load_images
  images_loaded
  walked=0
  npm run cloud:up || walked=$?
  if [[ $walked == 0 ]]; then npm run cloud:verify -- --out test-results/cloud-verify || walked=$?; fi
  npm run cloud:down
  exit "$walked"
  ;;
 images)
  # Every Supabase image the jobs use, pulled once and archived for the Actions cache (the supabase-images job, #259).
  # The stack starts on an empty project with this configuration (no migrations, an empty seed), so a broken migration
  # cannot stop the archive; one throwaway test pulls pgTAP's runner.
  if [[ "${CI:-}" == "true" ]]; then
    npm ci
  fi
  project=$(mktemp -d)
  mkdir -p "$project/supabase"
  cp supabase/config.toml "$project/supabase/"
  : > "$project/supabase/seed.sql"
  npx --no-install supabase start --workdir "$project"
  printf '%s\n' 'begin;' 'create extension if not exists pgtap with schema extensions;' 'select plan(1);' \
    "select pass('the pgTAP runner is here');" 'select * from finish();' 'rollback;' > "$project/images.sql"
  npx --no-install supabase test db --workdir "$project" "$project/images.sql"
  bash scripts/supabase-images.sh save
  ;;
 budgets)
  # The measured navigation budgets (#224), which need a machine of their own: one lane's stack, one build of the app and
  # the `measured` project. In CI the browser installs beside the dependencies and the stack (#359).
  lanes=1
  if [[ "${CI:-}" == "true" ]]; then
    install_chromium
  fi
  load_images
  if [[ "${CI:-}" == "true" ]]; then
    npm ci
  fi
  images_loaded
  start_lanes
  wait_lanes
  LANE=0 bash scripts/web.sh build
  if [[ "${CI:-}" == "true" ]]; then
    chromium_installed
  fi
  dir=$(ledger_dir budgets)
  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=1 PLAYWRIGHT_JSON_OUTPUT_FILE="$dir/measured.json" npx playwright test --project=measured --no-deps
  ;;
 install)
  # One area of the install proof (scripts/ci-install-check.sh, #406) on an isolated Docker machine of its own, in a
  # throwaway checkout of HEAD: `./ci.sh install proxy` runs the proxy area alone; without an area the whole proof and
  # the profile-size measurement (#408) run.
  # The proof writes into the checkout it runs in, as it does on a CI runner, so commit first: uncommitted changes are
  # not run. The work folder sits under the git directory: the Docker machine hides /tmp, so a checkout there reaches
  # its containers empty.
  # The proof is Docker only, so without a daemon say what is missing in one line, before a machine is started.
  shift
  # An area outside the list is refused before anything is built: `all` would be taken for one area, admitted on one
  # area's floor with no fixed release built, and fail later in an update area (#3710).
  areas=${install_usage#install [}; areas=${areas%]}
  # One whole name of the list: a name is letters and hyphens only, so an argument holding the list's own separator, as
  # `update | sandbox-update`, never matches part of it.
  [[ -z ${1:-} || ( $1 =~ ^[a-z-]+$ && " | $areas | " == *" | $1 | "* ) ]] || { usage; exit 2; }
  docker info > /dev/null 2>&1 || { echo 'the install proof needs Docker: docker info cannot reach a daemon' >&2; exit 1; }
  # The update area updates an install from HEAD's source, which an update downloads from GitHub: HEAD must be pushed to some branch.
  git fetch -q origin "$(git rev-parse HEAD)" 2> /dev/null \
    || { echo "Push HEAD to a branch on GitHub first: the install job downloads it ($(git rev-parse --short HEAD))." >&2; exit 2; }
  work=$(mktemp -d "$(git rev-parse --absolute-git-dir)/install-lane.XXXXXX"); port=${INSTALL_DOCKER_PORT:-2375}; here=$PWD
  # The machine, its checkout and the work folder go however the run ends (scripts/install-lane-machine.sh, #416): the
  # EXIT trap after a pass, a failure or SIGINT, SIGTERM or SIGHUP, which first stops this shell's own commands (a signal
  # to this shell alone would leave the proof's areas running on), and a guard outside the lane's process tree after a
  # kill that runs no trap, or for what the trap could not remove. Both are in place before anything is made. `set -e`
  # holds inside the trap too, so nothing in it may fail before the removal.
  lane="$here/scripts/install-lane-machine.sh"
  trap 'bash "$lane" remove "$work" $$ || true' EXIT
  bash "$lane" guard $$ "$work"
  # What an earlier interrupted run left (its machine, its work folder and checkout) goes first, before this run's builds
  # and the room check below: a leftover that fills the disk would otherwise stop every run at that check (#3636).
  bash "$lane" reclaim "$work"
  git worktree add -q --detach "$work/src" HEAD
  export RUNNER_TEMP=$work/tmp INSTALL_REF
  INSTALL_REF=$(git rev-parse HEAD)
  mkdir -p "$RUNNER_TEMP"
  # Pulls inside the machine stall here (the nested network behind rootless Docker), so every image the job runs comes
  # from this host's Docker: built or pulled here first, before the machine starts (#3624), then loaded in, by digest
  # where the install pins one. The list is scripts/ci-install-machine.sh's, which also starts CI's machine (#608).
  images=$(bash scripts/ci-install-machine.sh images)
  # The work sandbox image every Company's sandbox runs (#392, #393): CI builds it in the run's image job and loads that
  # build; here it is built on this host from the committed checkout's sandbox/Dockerfile on every run (Docker reuses the
  # layers that did not change), so the lane runs HEAD's image, never an earlier commit's tag or uncommitted files.
  # The exit runs the same image (#394), so the template names it twice: the first is the sandbox's. It is built through
  # scripts/docker-build.sh too, as the app image is, so a step that fetches over TLS trusts a cloud session's CA (#562).
  sandbox_tag=$(sed -n 's/^ *image: ${SANDBOX_IMAGE:-\(.*\)}$/\1/p' scripts/engine-template.yml | head -n 1)
  bash scripts/docker-build.sh -q -t "$sandbox_tag" "$work/src/sandbox" > /dev/null
  # The app image the same way, as CI's install jobs load the image job's build under the compose file's tag and set
  # GTMWORKS_IMAGE_PREBUILT (#411): built here through scripts/docker-build.sh, so a cloud session's CA reaches its npm
  # steps (#562), and never inside the machine, whose nested network stalls.
  web_tag=$(sed -n '/^  web:$/,/^  [a-z]/s/^    image: //p' "$work/src/docker-compose.install.yml" | head -n 1)
  bash scripts/docker-build.sh -q -t "$web_tag" "$work/src" > /dev/null
  # The Plan board Add-on's image (#1817), for the areas that install it on a source install, `backup` and `proxy` (the
  # whole proof, without an area), and for every area whose publish_releases pushes it (#3640): a cloud session's CA
  # and its HTTPS proxy, on this host's 127.0.0.1, cannot reach a build inside the machine, so it is built here through
  # scripts/docker-build.sh and loaded under the compose file's tag, and install.sh and publish_plan_board use it
  # instead of building it. An area that uses no Add-on is not blocked by its build.
  images="$images $sandbox_tag $web_tag"
  case "${1:-}" in
    '' | backup | proxy | pages-switch | pair-handoff | update | previous-archive | release-update | sandbox-update | sandbox-update-failed | staged-update | staged-update-failed | sandbox-rollback | engines-update | one-line | updater | company-agents)
      addon_tag=$(sed -n '/^  plan-board:$/,/^  [a-z]/s/^    image: //p' "$work/src/docker-compose.install.yml" | head -n 1)
      bash scripts/docker-build.sh -q -t "$addon_tag" "$work/src/addons/plan-board" > /dev/null
      images="$images $addon_tag" ;;
  esac
  # The fixed release an area updates from (#3640), built here as CI's step before the proof builds it
  # (keep_release_image, through scripts/docker-build.sh) and loaded under gtmworks-release:<commit>, which the area's
  # release_image then finds on the machine instead of building it there, out of reach of the session's proxy. The
  # whole proof builds one area of each fixed commit; an area with no fixed release builds nothing.
  # With INSTALL_ROOM_SAMPLES naming a file, the run is sampled for the floor of the room check (#3681): the free space
  # where this host's Docker keeps its data every 5 s from that check to the proof's end, with what ran marked in it (the
  # commit and area, each fixed release built, the machine's image store, each area's start and the proof's end), which
  # `node scripts/install-lane-room.mjs FILE` judges: only a whole run that reached its end certifies a floor.
  if [[ -n ${INSTALL_ROOM_SAMPLES:-} ]]; then
    INSTALL_ROOM_SAMPLES=$(realpath -m "$INSTALL_ROOM_SAMPLES"); export INSTALL_ROOM_SAMPLES
    : > "$INSTALL_ROOM_SAMPLES"
    bash "$lane" note "$INSTALL_ROOM_SAMPLES" run "$(git -C "$work/src" rev-parse HEAD)" "${1:-all}"
  fi
  release_areas=${1:-update sandbox-update}
  for area in $release_areas; do
    commit=$(cd "$work/src" && bash -c '. scripts/ci-install-lib.sh; area_release_commit "$1"' _ "$area")
    [[ -n $commit ]] || continue
    (cd "$work/src" && bash -c '. scripts/ci-install-lib.sh; keep_release_image "$1"' _ "$area")
    images="$images gtmworks-release:$commit"
    [[ -z ${INSTALL_ROOM_SAMPLES:-} ]] || bash "$lane" note "$INSTALL_ROOM_SAMPLES" release "$area" "$commit"
  done
  # The isolated pair handoff proof's candidate B (#3502): the same commit with one presentation-only change, built here
  # as the app image is, and loaded under its own tag; nothing publishes it.
  # The pages' switch (#4495) moves to the same candidate: a second, real build of the app.
  if [[ ${1:-} == pages-switch ]]; then
    bash scripts/pair-handoff-candidate.sh "$work/src" gtmworks-pair-candidate:b "$work"
    images="$images gtmworks-pair-candidate:b"
    # Its evidence file outlives the work folder and names the commit it ran, as the pair proof's below (#5322).
    export SWITCH_EVIDENCE_OUT=$here SWITCH_REVISION=$(git -C "$work/src" rev-parse HEAD)
  fi
  if [[ ${1:-} == pair-handoff ]]; then
    bash scripts/pair-handoff-candidate.sh "$work/src" gtmworks-pair-candidate:b "$work"
    # And A's own source built once more, unchanged (#3525): a repeat build, whose identity must be its own.
    PAIR_CANDIDATE_KIND=repeat bash scripts/pair-handoff-candidate.sh "$work/src" gtmworks-pair-candidate:repeat "$work"
    images="$images gtmworks-pair-candidate:b gtmworks-pair-candidate:repeat"
    # Its evidence file outlives the work folder: copied into the checkout this was run from. The commit it runs, the one
    # its worktree was made at, is recorded in it (#3527), never the checkout's HEAD later.
    export PAIR_EVIDENCE_OUT=$here PAIR_REVISION=$(git -C "$work/src" rev-parse HEAD)
  fi
  export GTMWORKS_IMAGE_PREBUILT=true
  # Behind an HTTPS proxy (a cloud session) Node reaches GitHub through it, as curl and git do.
  [[ -z ${HTTPS_PROXY:-}${https_proxy:-} ]] || export NODE_USE_ENV_PROXY=1
  # A cloud session's GH_TOKEN is good only through that proxy, which the install's containers do not use: the update's
  # source download sent it to GitHub and got 401 (#3641). Behind an HTTPS proxy the proof runs without it, so that
  # download is the anonymous one a public repository serves, and the releases list is read anonymously too.
  [[ -z ${HTTPS_PROXY:-}${https_proxy:-} ]] || unset GH_TOKEN
  # Docker Hub's images through mirror.gcr.io, as CI's machine reads them, because a cloud session's anonymous pulls hit
  # Docker Hub's rate limit (#3624); Docker Hub answers what the mirror cannot serve. It prints the reference each image
  # is saved by: a pinned image's tag, which the machine's containerd store then finds by the digest too, never a Docker
  # Hub request for its digest (#3636, #3641).
  images=$(bash scripts/ci-install-machine.sh pull $images)
  # The machine takes a copy of them all: on a host short of room the run stops here, saying how to free some, rather
  # than half-way through the proof (#3624), after it has freed its own build cache and leftover images, all but this
  # run's (#3724).
  bash "$lane" room "${1:-}" $images
  sampler=
  if [[ -n ${INSTALL_ROOM_SAMPLES:-} ]]; then bash "$lane" sample "$INSTALL_ROOM_SAMPLES" & sampler=$!; fi
  # The release-update area installs the latest published release with that release's own install.sh, which pulls the
  # images it pins itself (#483): this machine must reach their registries, as CI's does, or the area stops there.
  bash "$lane" start "$work" "$port"
  # This shell's Docker stays the host's, so the trap removes the machine there; only the commands meant for the machine
  # are pointed at it (#416).
  machine=tcp://127.0.0.1:$port
  for attempt in $(seq 1 60); do DOCKER_HOST=$machine docker info > /dev/null 2>&1 && break; sleep 1; done
  DOCKER_HOST=$machine docker info > /dev/null
  [[ -z $sampler ]] || bash "$lane" note "$INSTALL_ROOM_SAMPLES" store "$(DOCKER_HOST=$machine docker info --format '{{range .DriverStatus}}{{index . 0}}={{index . 1}} {{end}}')"
  docker save $images | DOCKER_HOST=$machine docker load > /dev/null
  # The job's containers see only the checkout, so the test packages are a hard-linked copy in it, not a link out of it
  # (CI installs them there with npm ci).
  cp -al "$(readlink -f "$here/node_modules")" "$work/src/node_modules"
  cd "$work/src"
  # Under rootless Docker this machine's root is the invoking user and its `--user $(id -u)` is another one, unlike a CI
  # runner or a server: files the job makes are left writable to every user, so a container run as the user can write them.
  umask 0000
  export INSTALL_LANE_FOREIGN_OWNER=1
  # The install's own helper containers trust this host's extra CA too (#3641): install.sh hands GTMWORKS_EXTRA_CA to
  # its update download, which a cloud session's re-signing network would otherwise refuse.
  if [[ -n ${NODE_EXTRA_CA_CERTS:-} && -f $NODE_EXTRA_CA_CERTS ]]; then export GTMWORKS_EXTRA_CA; GTMWORKS_EXTRA_CA=$(realpath "$NODE_EXTRA_CA_CERTS"); fi
  DOCKER_HOST=$machine bash scripts/ci-install-check.sh "$@"
  # The proof passed: its end is marked with one last reading, before the trap removes the machine.
  if [[ -n $sampler ]]; then
    kill "$sampler"; wait "$sampler" 2> /dev/null || true
    bash "$lane" sample "$INSTALL_ROOM_SAMPLES" once; bash "$lane" note "$INSTALL_ROOM_SAMPLES" end
  fi
  ;;
  *) usage; exit 2;;
esac
