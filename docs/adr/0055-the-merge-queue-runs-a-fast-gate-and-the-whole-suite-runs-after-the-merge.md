---
status: accepted
date: 2026-12-11
---

# The merge queue runs a fast gate, and the whole suite runs after the merge, until the first outside user

Omar's decision 0175 (2026-12-11, vault `businesses/gtmworks/decisions/0175-light-merge-gate-full-e2e-after-merge-until-first-users.md`,
#2800). This changes #2494, under which a pull request ran the light stage and the merge queue ran the whole suite.

> Amended on 2026-12-23 (#4182): a pull request that changes sign-in, sessions or Roles runs the whole suite on its own
> head, inside the required `check`, before it can enter the queue (`wholeSuite` in `scripts/ci-areas.mjs`). Such a change
> reaches every screen, and that day several turned `main` red though their own chosen specs were green. It costs those
> pull requests, about 8 in 100, some 25 minutes in place of 12. The queue's fast gate and every other pull request stay as
> below.

## Context

- On 2026-12-11 the merge queue merged 4 pull requests in 4 hours, where it had merged about 97 a day before. 17 of its
  last 51 group runs failed (about 42% later the same day). Each group run took about 25 minutes, and each failure
  rebuilt every group behind it.
- Almost all of that time and those failures came from the whole browser suite inside the queue: ten `integration`
  shards, `chat-open`, `cloud-verify`, twenty `install` areas and the image they load. A flake in any of them ejected good
  work. A group's `fast` job alone takes 7 to 8.5 minutes; the shards took 9 to 14.5, and an install area up to 16, after
  an image build of 5 to 6 (runs 48839185801 and 48839104940).
- gtmworks has no outside user yet. A fault that reaches `main` costs the next ticket, not a customer.

## Decision

1. **The merge queue and a push to `main` run a fast gate**, and the required check stays the single `check` (plus
   `review`). The ruleset does not change. The gate is `changes`, `fast` (types, lint, the unit and component tests),
   `database` (every migration on an empty database, RLS, grants), `boot`, `smoke` and, for a title or body edited alone,
   `edit-code-result`:
   - `boot` builds the app image from the layer cache while a stack starts, then runs `scripts/ci-image.sh`: the app and
     its worker start from the image and answer their health check with the database reached. It is one area, not the
     install matrix.
   - `smoke` runs the browser smoke set, `tests/smoke.json`: sign-in, a Conversation where the Agent replies, and the
     day's main flow. The set was chosen from the specs that passed every queue run of the measured week, so the gate does
     not inherit a flake. The quarantine (`tests/quarantine.json`, #2747) applies to it in the queue as it did to the shards.
2. **The whole suite runs after the merge**, in the workflow named exactly `Full suite after merge`
   (`.github/workflows/full-suite.yml`). It runs on each push to `main`, nightly and by hand. It calls CI with `full`, so
   each job is defined once, and it runs everything the queue ran before: every `integration` shard, `chat-open`,
   `cloud-verify`, every `install` area, the navigation budgets and the profile measurement. Nothing requires it, and
   Hermes's dispatcher leaves it out of `main_reds()` by that name.
3. **Each failure there becomes a ticket by itself**: one `priority:p0`, `ready-for-agent` issue per failing test, and one
   per failing job whose failure names no test (`scripts/full-suite-tickets.mjs`). A failure whose ticket is still open
   comments on it, found by its title. A test that passed only on its retry goes to its `flaky` issue (`flaky-record`), as
   before.
4. **The whole gate returns to the queue when gtmworks has its first outside user.** That day the shards, `chat-open`,
   `cloud-verify` and the install matrix go back into `check` on `merge_group`, and this record is superseded.

## Consequences

- A group of the queue is expected to finish in about 10 minutes, which allows more than 100 merges a day. Omar judges
  the effect on 2026-12-18: more than 100 merges a day, and `main` red no more than once a day.
- A fault that only the whole suite catches now reaches `main`. It is found within one run of `Full suite after merge`
  and filed as a p0 ticket, so it is fixed before new work. A session that wants the whole verdict before it queues still
  dispatches CI with `full=true` on its branch.
- The `CI` workflow on `main` is red only when the fast gate is red. Hermes reads `main`'s reds from it and not from
  `Full suite after merge`.
- `Release` still follows CI's green push run on `main`, now the fast gate's. The release workflow keeps its own install
  from the release files.
