file: `ci-verdict.test.mjs`
promise: `check` counts a suite as passed only when it was skipped because nobody asked for it, on a draft as on a ready pull request, which runs the same suites (#405)
promise, is red on any failed or cancelled stage, lists each fast step and is red when one fails (a red lint beside the green rest)
promise, passes skipped component tests only when nobody asked for them, reads no draft state at all (no live step, no `pull-requests` permission and no draft flag)
promise, and the browser and install inputs default to off; the fast job restores its dependencies by the lock file's hash and the browser by version, saved before any test runs and never with `node_modules/.vite`; the suites that start a stack wait for the image cache job, which cannot fail a run; the browser suite runs as 7 shards (6 until #653)
promise, each uploading its own artifacts, and `check` is red when one shard failed or was cancelled; the app image is a stage of its own (#403): it runs when the browser suite or the install proof is asked for and on every manual run (the measurement's)
promise, skipped passes only then, and a failed or cancelled build is red, and `check` reads the image job's result; a manual run with both inputs off still asks for that image, read from the real workflow's expression, so a skipped build there is red (#411)
promise; the install proof is one stage (#406) whose job runs one matrix entry per area with fail-fast off, so its one result is red when any area failed or was cancelled, `check` reads it, and skipped passes only when the install proof was not asked for; a job that ran past its limit turns `check` red, whether GitHub ended it as failed or cancelled, for the install proof, the browser suite and the chat's open time alike (#410)
promise; the chat's open time is a stage of its own (#421): its job runs one command, `./ci.sh chat-open`, with a machine to itself, skipped passes only when the full browser suite was not asked for (a pull request asks for neither it nor the cloud walk, nor a shard, the image or an install area, and passes with all skipped, while the queue asks for each and is red when one is not green, #2494)
promise, and `check` reads its one result; the cloud walk is a stage of its own (#1221): its job runs `./ci.sh cloud-verify` with the full browser suite's answer and uploads its screenshots, passed or failed; green passes, failed or cancelled is red, skipped passes only when the full browser suite was not asked for, and `check` reads its one result; the profile-size measurement is no stage, so `check` never waits for it (#408)
promise; a title or body edited alone passes with the fast job and every suite skipped, and a skipped fast job passes only there (#2407)
promise, and the required check waits for the `edit-code-result` job's answer (#2443).
promise: the flaky repeat is a stage of its own (#2545): `changes` reads the issues a pull request body closes and answers `flaky-repeat`, its job is skipped unless asked for (a pull request that closes no `flaky` issue, the queue, main and a manual run answer `false`).
promise; it takes the tests as a file and runs `./ci.sh flaky-repeat`, its ceiling is a hang's, and `check` is red when it was asked for and not green.
promise; its name carries the marks of the tests it repeats, and the tests an edit left to the head's runs reach `edit-code-result` (#4674).
promise: `ci.sh integration` turns `--shard` into the shard's spec files, passes every other argument on without one, and refuses them beside it, where Playwright would run the shard's files and theirs alike (#653).
promise: (#69, #76, #258, #259, #335, #403, #404, #405, #406, #408, #410, #411, #421, #653, #1221, #2494, #2407)
promise: a pull request run a newer run of the same pull request superseded (a newer head, or a newer edit for an edit's run; a same-named branch elsewhere is not it) passes naming that run, and any other cancel is still red, a push run followed only by an edit included (#2867); `check` asks only when a stage was cancelled, before any step can fail, with `actions: read`, and skips every judging step on a superseded run; the step's read of the branch's runs is proved through the real process with a `gh` stub.
runtime: 4.5 s
also guarded by: —
decision: keep
decision, extended
decision, extended (#2317): a pull request over the specs budget is judged by the browser suite, the image, the chat's open time and the cloud walk, with the repeat skipped.
decision, extended (#2600)
decision, extended (#2800): the smoke set and the boot proof are stages of their own, which the fast gate asks for and the whole suite does not; the gate passes with every stage of the whole suite skipped and is red when either is not green.
decision, extended (#2867)
decision, extended (#4674)
