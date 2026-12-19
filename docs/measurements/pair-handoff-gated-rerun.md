# Isolated pair handoff, rerun on a clean baseline (#3652's follow-up)

**Verdict of the evidence: NO-GO.** On revision `5aafc88` (main `77b7581` with this follow-up's harness), `./ci.sh install
pair-handoff` ran to its end with no run error, caught all 82 expected broken fixtures (#3652's 80 and the follow-up's 2),
and judged **250 pass, 37 fail, 1 inconclusive**. The baseline gate is clean on every journey, so no continuity verdict is
held back as inconclusive. All 37 failures are requests that waited more than the 1000 ms limit for their answers. Nothing
was lost, duplicated, misrouted or served from a mixed pair. Every failover case was witnessed, including the dead
candidate during the commit. This is a technical evidence handoff to CAIO, not acceptance. A green check, a merge or an
issue closure is not the verdict, and nothing here authorizes the Updater, production or a successor (#3498 stays on HOLD;
#3503–#3506 stay held).

The evidence file is [`pair-handoff-gated-rerun/evidence-5aafc88.json`](pair-handoff-gated-rerun/evidence-5aafc88.json),
the run's own file compacted the same way as #3652's. It is judged to the same verdicts as the file the run wrote (Actions
run 50496398230, artifact `install-lane`). Judge it again, and draw every table below from it, with:

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-gated-rerun/evidence-5aafc88.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-gated-rerun/evidence-5aafc88.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-gated-rerun/evidence-5aafc88.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

## What the follow-up changed in the proof (CAIO's review on #3652)

- **Baseline gate.** Before the warm-up, A alone carries the same five probes at the same 100 ms cadence, with nothing else
  asked. The gate waits 20 s unjudged, so the baseline Turn's work drains first, then judges a 15 s window. A journey whose
  longest wait there is over 700 ms (`baselineLimit`) fails its gate (`cleanBaseline`), and every continuity verdict of
  that journey becomes `inconclusive: baseline not clean`. Broken twin: the member page's gate with one answer 900 ms late,
  caught. The 1000 ms limit is unchanged and absolute.
- **The probes' cost.** The 100 ms cadence is kept. On A alone the probes answer within 186–528 ms at most, on the standard
  runner. Their cost was not the problem: the baseline gate of this ticket's run 4 was dirty only because it began while
  the baseline Turn was still working, and the 20 s settle fixed it.
- **Dead during commit.** The routing is now written, checked and reloaded, and then the gateway's signed-out page is read
  on fresh connections until B answers it. That moment is the commit's `effective` time. The fault fires only then, before
  the routing's acknowledgment. A fault that lands before `effective` fails the case ("the fault landed N ms before the
  commit took effect, so the commit was not tested"). Broken twin: the dead candidate killed at the commit's start, caught.
- **Harness repairs found by runs 4 and 5.**
  - The failure matrix opens its own board stream. The baseline's stream had closed at 195 s with no close frame, and that
    voided all 20 cases.
  - The old tab's RSC reference is two reads taken back to back. One read before the switch and one after it differed by
    48 bytes, so the "delayed reply cut short" fixture was not caught.

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine (the standard 4-CPU
  runner), with synthetic people, the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No
  outside delivery, production access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 11 in flight per journey; blind limit 1000 ms; baseline limit
  700 ms; Turn hold 150 s. Times are on the run's monotonic clock in ms.
- **Revisions:** tested source `5aafc88a8f970a15c01895461923667ab589ea06`, main `77b7581` (#3743) with this follow-up's commits.
- **Presentation delta:** candidate B: one unused stylesheet rule appended to app/shell.css and app/settings.css.
- **Identities, read from what ran** (local image content IDs):
  - A (the owner): `sha256:4c4a06e6dd68b7b2af18a1da23e4c8b65cb888181af15783b93f6dbd96bfb15c`, build identity `gbc47540c1614e176fb65d9e6`, 36 Server Actions, 209 static files.
  - B (the page candidate): `sha256:e4826e9c59b374c25b278b8767b326efc4fcfa94c4bde052746799d6c85cadfd`, identity `gaaddf5913209fffdd2c78864`, 0/36 action ids shared with A, 20 of A's files missing in B.
  - The repeat build of A: identity `gad4ca0adecfc02ad77e3ee46`.
  - The Plan board Add-on (pinned, unchanged): `sha256:28086552455fb2ba2d22cc76751c5ca04f0ab13a0695a77a6f230de2b4302810`, version 0.9.0.
  - The Engine, the published pinned release, unchanged: `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`; the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## The baseline gate (observed)

From 61.6 s to 76.6 s, after 20 s with nothing asked, A alone answered every probe. The longest waits were: signed-out
page 241 ms, member page 273 ms, Add-on API 418 ms, health 186 ms, Plan board through the gate 528 ms. All are under
700 ms, so every gate passes and every continuity verdict below stands as judged. The "baseline gate" rows of the
usable-content table run from the gate's start to the warm-up, a little past the judged window, so their maxima can be
higher (Add-on API 488 ms).

## What failed (observed): 37 waits over 1000 ms on a clean baseline

None of the 37 requests failed, closed or was answered by the wrong build. Each one waited longer than 1000 ms.

| window | journeys over the limit | longest wait (ms) |
|---|---|---|
| warm-up to recovery | signed-out, member, Add-on API, Plan board | 1123, 1545, 2070, 2186 |
| an unready candidate and a broken pin | Plan board | 1154 |
| slow candidate, immediately after commit | all five | 1151–2912 |
| slow candidate, after an acknowledged write | all five | 1053–2234 |
| unready candidate, during commit / immediately after / after a write | 3 / 1 / 4 | 1044–1233 / 1098 / 1206–1890 |
| mismatched candidate, during commit / immediately after / after a write | 3 / 2 / 4 | 1147–1316 / 1081–1166 / 1267–1983 |
| dead candidate, immediately after commit / after a write | 2 / 3 | 1169–1307 / 1419–1628 |

**Where the time goes.** On the same host and code, A's waits depend on what else the run is doing:

| journey | A alone, gate (p50 / max) | A alone, baseline phase with tabs and a Turn (p50 / max) | warm-up to recovery (p50 / max) |
|---|---|---|---|
| signed-out page | 29 / 241 | 760 / 1099 | 234 / 1123 |
| member page | 65 / 273 | 886 / 1358 | 430 / 1545 |
| Add-on API | 150 / 488 | 1103 / 1619 | 818 / 2070 |
| health | 29 / 186 | 673 / 1024 | 135 / 785 |
| Plan board through the gate | 160 / 658 | 1240 / 1714 | 937 / 2186 |

With the probes alone, A is fast. While the run's own work runs (browser tabs, an Agent Turn, B being built and started,
the failure matrix's faults), even `/api/health` waits 673 ms at the median. The limit is crossed by the install's host
starving, not by the probes and not by the routing. As CAIO's review says, a wait over 1000 ms on a clean baseline is a
product failure. They are filed as an `area:install` finding, and #3498 stays on HOLD.

## What could not be established (inconclusive), and why

- **Coherent pairs:** one browser visit during the probes, a new tab and a voluntary refresh was not observed whole.

## Faults during the commit (witnessed)

In each of the four "during commit" cases, the fault was asked as soon as B answered through the new routing, 348–570 ms
after the routing was asked. It landed before the routing was acknowledged, and every routing was judged a pass, routed
back to A 135–419 ms after the fault. The slow, unready and dead candidates' marked reads fell back to A. The dead
candidate's 50 reads were: fell back 3, straight to A 34, outside the window 13. The mismatched cases carry no witness, as
in #3652's run.

## Earlier runs, kept separate

None is carried forward. #3652's rerun (`31ec5ff`, NO-GO, 271 pass, 8 fail, 2 inconclusive) keeps its own report,
[`pair-handoff-rerun.md`](pair-handoff-rerun.md), and evidence; it predates the gate. The counts below are each run's file
judged by this report's grader.

- **This follow-up's run 4, `8d83ef2`** (Actions run 50488034424): NO-GO, 151 pass, 6 fail, 131 inconclusive, 82 of 82
  fixtures caught.
  - The gate was dirty (843–1460 ms), so every continuity verdict was held as inconclusive. It began while the baseline
    Turn was still working, which the 20 s settle repaired.
  - The baseline's board stream closed at 195 s with no close frame, which voided the 20 failure cases. They are now
    given a stream of their own.
- **This follow-up's run 5, `ef7890e`** (Actions run 50492159937): NO-GO, 257 pass, 28 fail, 3 inconclusive. The gate was
  clean (69–299 ms). "A delayed reply cut short" was not caught, because its reference reads, taken before and after the
  switch, differed (41946 and 41898 bytes). The reads are now back to back.

**Judged again: NO-GO**, 250 pass, 37 fail, 1 inconclusive.

## Matrix by invariant

<details><summary><b>fail (37)</b></summary>

- continuity: signed-out page, warm-up to recovery: a request waited 1123 ms for its answer, over 1000 ms
- continuity: member page, warm-up to recovery: a request waited 1545 ms for its answer, over 1000 ms
- continuity: Add-on API, warm-up to recovery: a request waited 2070 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, warm-up to recovery: a request waited 2186 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: a request waited 1154 ms for its answer, over 1000 ms
- continuity: signed-out page, slow candidate, immediately after commit: a request waited 2076 ms for its answer, over 1000 ms
- continuity: member page, slow candidate, immediately after commit: a request waited 2912 ms for its answer, over 1000 ms
- continuity: Add-on API, slow candidate, immediately after commit: a request waited 1650 ms for its answer, over 1000 ms
- continuity: health, slow candidate, immediately after commit: a request waited 1151 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: a request waited 1836 ms for its answer, over 1000 ms
- continuity: signed-out page, slow candidate, after an acknowledged write: a request waited 1431 ms for its answer, over 1000 ms
- continuity: member page, slow candidate, after an acknowledged write: a request waited 2097 ms for its answer, over 1000 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: a request waited 2158 ms for its answer, over 1000 ms
- continuity: health, slow candidate, after an acknowledged write: a request waited 1053 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: a request waited 2234 ms for its answer, over 1000 ms
- continuity: member page, unready candidate, during commit: a request waited 1081 ms for its answer, over 1000 ms
- continuity: Add-on API, unready candidate, during commit: a request waited 1044 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, unready candidate, during commit: a request waited 1233 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: a request waited 1098 ms for its answer, over 1000 ms
- continuity: signed-out page, unready candidate, after an acknowledged write: a request waited 1206 ms for its answer, over 1000 ms
- continuity: member page, unready candidate, after an acknowledged write: a request waited 1889 ms for its answer, over 1000 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: a request waited 1668 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: a request waited 1890 ms for its answer, over 1000 ms
- continuity: member page, mismatched candidate, during commit: a request waited 1152 ms for its answer, over 1000 ms
- continuity: Add-on API, mismatched candidate, during commit: a request waited 1147 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: a request waited 1316 ms for its answer, over 1000 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: a request waited 1081 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: a request waited 1166 ms for its answer, over 1000 ms
- continuity: signed-out page, mismatched candidate, after an acknowledged write: a request waited 1267 ms for its answer, over 1000 ms
- continuity: member page, mismatched candidate, after an acknowledged write: a request waited 1914 ms for its answer, over 1000 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: a request waited 1878 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: a request waited 1983 ms for its answer, over 1000 ms
- continuity: Add-on API, dead candidate, immediately after commit: a request waited 1169 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: a request waited 1307 ms for its answer, over 1000 ms
- continuity: member page, dead candidate, after an acknowledged write: a request waited 1419 ms for its answer, over 1000 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: a request waited 1615 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: a request waited 1628 ms for its answer, over 1000 ms

</details>

<details><summary><b>inconclusive (1)</b></summary>

- coherent pairs: probes, new tab and voluntary refresh: 1 browser visits were not observed whole (document status, files and their bytes, failures, execution)

</details>

<details><summary>pass (250)</summary>

- the run reached its end: the run reached its end
- candidate start-up: first start, before traffic and while warming: no start-up effect in 51 samples; 4 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 103 samples; 10 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 45 samples; 19 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 230 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3110 ms for its answer, over 1000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 241 ms under the probes (at most 700 ms), 151 samples
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 258 ms
- broken fixture: service gap (member page): caught: a request waited 3390 ms for its answer, over 1000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 273 ms under the probes (at most 700 ms), 150 samples
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 290 ms
- broken fixture: service gap (Add-on API): caught: a request waited 4143 ms for its answer, over 1000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 418 ms under the probes (at most 700 ms), 152 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 668 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 176 ms
- broken fixture: service gap (health): caught: a request waited 3563 ms for its answer, over 1000 ms
- baseline: health, A alone under the probes: A alone answered every request within 186 ms under the probes (at most 700 ms), 150 samples
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3576 ms for its answer, over 1000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 528 ms under the probes (at most 700 ms), 153 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 20973 bytes, not A's whole 41946
- old tab: lazily loaded files of its own build: 209 files each their build's own bytes, and its deferred module ran
- old tab: API after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after rollback: 1 effects each read back exactly once
- old tab: no forced navigation after its Server Action: the tab kept its document
- old tab: no forced navigation on an in-app move after the switch: the tab kept its document
- old tab: draft kept across the switch, its Server Action and rollback: the tab kept its document
- old tab: every request served by the build that drew it, its API by the owner: 5 deliveries each reached their one owner, once
- candidate-era tab after rollback: files, RSC read and Server Action on its own build: 23 effects each read back exactly once
- candidate-era tab after rollback: its files are its build's own bytes: 20 files each their build's own bytes, and its deferred module ran
- candidate-era tab after rollback: no forced navigation: the tab kept its document
- fail closed: an unknown identity and a retired build are refused: 4 requests refused, none answered by another build
- no Server Action key exposed: client files, pages, image metadata, logs and evidence: 10 places read, none holds the key
- broken fixture: old tab routed to the other build, its files: caught: 20 of 20 files were not their build's own bytes
- broken fixture: misdirected Server Action: caught: 1 lost, 0 duplicated
- broken fixture: unintended navigation, an old tab's RSC read on the other build: caught: the tab was reloaded or navigated away
- broken fixture: lost draft, an old tab reloaded: caught: the tab was reloaded or navigated away
- broken fixture: API skew, an old tab's API answered off the owner: caught: 1 of 1 deliveries did not reach one owner once
- broken fixture: unknown identity served by the current build: caught: 2 were answered by another build
- broken fixture: the key in the server manifest that holds it: caught: the key is in A's server manifest, which holds it
- writes during the overlap, read back after rollback: 4 effects each read back exactly once
- moves: each intended move kept once, on its card, list and position, after the rollback: 2 moves each kept once on their card and list, after the rollback
- broken fixture: a move read back on another list: caught: 2 of 2 moves were not kept once as made
- lost acknowledgement and retry: comment exactly once: one comment, the one the retry named, with one history entry and one stream entry
- the Plan board composer, its answer cut: saved and drawn once, the box usable, nothing thrown: the cut comment sent once more under its key, saved and drawn once, the box let go; the next one saved and drawn once
- broken fixture: the composer stuck on a cut answer: caught: 1 errors thrown in the page; the box held after the first comment
- broken fixture: a retry refused while its comment was stored: caught: the retry was answered 503
- a page drawn by B draws an Agent mid-Turn working, read from the owner: 2 effects each read back exactly once
- Agent events exactly once: 2 effects each read back exactly once
- competing same-key writes from A and B, serialized by the one owner: write through B acknowledged and kept on both reads; the other refused as a conflict
- broken fixture: both competing writes refused, one of them stored: caught: 0 of the two competing writes acknowledged
- Screen control stays exclusive across generations against a second claim: one holder; the second claim was refused; the Engine's lease is that person's
- broken fixture: dual Screen claim through a second owner: caught: 2 holders at once, second claim granted
- broken fixture: the Owner's Screen socket closed between phases: caught: the Owner's Screen socket closed (1006) while it held control
- one owner and one effect per synthetic identifier: 10 deliveries each reached their one owner, once
- broken fixture: one delivery split into two rows: caught: 1 of 11 deliveries did not reach one owner once
- broken fixture: dual delivery to a second owner: caught: 1 of 1 deliveries did not reach one owner once
- broken fixture: a delivery routed to the page process: caught: 1 of 1 deliveries did not reach one owner once
- broken fixture: duplicate effect: caught: 0 lost, 1 duplicated
- broken fixture: lost write (a rewind): caught: 1 lost, 0 duplicated
- board stream on A: every move once, in order, across generations: 7 live events each received once, in order
- broken fixture: missing live event: caught: 1 live events missing
- single owners: gateway, web A, worker, Add-on, Engine, database: gateway, web, worker, addon, engine, db unchanged
- database: roles, grants and migrations unchanged: roles, migrations, addonMigrations, grants, subscriptions unchanged
- one worker, never a second: workers unchanged
- one Turn socket owner while B warms: turnSocketsOnB unchanged
- access: the private board stays refused: 4 denied reads stayed refused
- broken fixture: widened access: caught: 1 denied reads changed
- routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused: 3 attempts each accepted or refused as they should be
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 325 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 290 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 408 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 299 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 342 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 221 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 258 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 271 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 207 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 253 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 823 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 940 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 510 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 424 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 631 ms
- failure: slow candidate, during commit: routing: routed back to verified A 419 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- failure: slow candidate, immediately after commit: routing: routed back to verified A 699 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 534 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 323 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 314 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 463 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 254 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 430 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 376 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 323 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 546 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 300 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 583 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 486 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 277 ms
- failure: unready candidate, during commit: routing: routed back to verified A 256 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 471 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 554 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 390 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 507 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 180 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 335 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 171 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 313 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 394 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 447 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 269 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 477 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 234 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 252 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 300 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 206 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 293 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 369 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 170 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 140 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 467 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 356 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 218 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 139 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 329 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 307 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 134 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 160 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 199 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 146 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 203 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 178 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 260 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 325 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 169 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 332 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 236 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 274 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 330 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 225 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 403 ms
- failure: dead candidate, during commit: routing: routed back to verified A 135 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 379 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 243 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 334 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 200 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 94 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 817 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 807 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 98 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 46 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 11 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 11 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 11 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 398.3999999999942 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | fail | 2901 | 0 | 0 | 100 | 707 | 1123 |
| signed-out page, an unready candidate and a broken pin | pass | 114 | 0 | 0 | 100 | 230 | 434 |
| member page, warm-up to recovery | fail | 2884 | 0 | 0 | 100 | 980 | 1545 |
| member page, an unready candidate and a broken pin | pass | 115 | 0 | 0 | 100 | 258 | 659 |
| Add-on API, warm-up to recovery | fail | 2734 | 0 | 0 | 100 | 868 | 2070 |
| Add-on API, an unready candidate and a broken pin | pass | 118 | 0 | 0 | 100 | 290 | 972 |
| health, warm-up to recovery | pass | 2902 | 0 | 0 | 100 | 668 | 785 |
| health, an unready candidate and a broken pin | pass | 113 | 0 | 0 | 100 | 176 | 385 |
| Plan board through the gate, warm-up to recovery | fail | 2607 | 0 | 0 | 100 | 873 | 2186 |
| Plan board through the gate, an unready candidate and a broken pin | fail | 118 | 0 | 0 | 100 | 298 | 1154 |
| signed-out page, slow candidate, before routing | pass | 35 | 0 | 0 | 100 | 325 | 413 |
| member page, slow candidate, before routing | pass | 37 | 0 | 0 | 100 | 290 | 577 |
| Add-on API, slow candidate, before routing | pass | 38 | 0 | 0 | 100 | 408 | 736 |
| health, slow candidate, before routing | pass | 35 | 0 | 0 | 100 | 299 | 346 |
| Plan board through the gate, slow candidate, before routing | pass | 38 | 0 | 0 | 100 | 342 | 838 |
| signed-out page, slow candidate, between validation and commit | pass | 28 | 0 | 0 | 100 | 221 | 160 |
| member page, slow candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 258 | 245 |
| Add-on API, slow candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 271 | 332 |
| health, slow candidate, between validation and commit | pass | 28 | 0 | 0 | 100 | 207 | 134 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 253 | 376 |
| signed-out page, slow candidate, during commit | pass | 71 | 0 | 0 | 100 | 823 | 759 |
| member page, slow candidate, during commit | pass | 71 | 0 | 0 | 100 | 940 | 918 |
| Add-on API, slow candidate, during commit | pass | 72 | 0 | 0 | 100 | 510 | 876 |
| health, slow candidate, during commit | pass | 71 | 0 | 0 | 100 | 424 | 438 |
| Plan board through the gate, slow candidate, during commit | pass | 72 | 0 | 0 | 100 | 631 | 993 |
| signed-out page, slow candidate, immediately after commit | fail | 88 | 0 | 0 | 100 | 1356 | 2076 |
| member page, slow candidate, immediately after commit | fail | 81 | 0 | 0 | 100 | 2703 | 2912 |
| Add-on API, slow candidate, immediately after commit | fail | 92 | 0 | 0 | 100 | 918 | 1650 |
| health, slow candidate, immediately after commit | fail | 96 | 0 | 0 | 100 | 1122 | 1151 |
| Plan board through the gate, slow candidate, immediately after commit | fail | 91 | 0 | 0 | 100 | 831 | 1836 |
| signed-out page, slow candidate, after an acknowledged write | fail | 351 | 0 | 0 | 100 | 1399 | 1431 |
| member page, slow candidate, after an acknowledged write | fail | 333 | 0 | 0 | 100 | 1373 | 2097 |
| Add-on API, slow candidate, after an acknowledged write | fail | 310 | 0 | 0 | 100 | 875 | 2158 |
| health, slow candidate, after an acknowledged write | fail | 358 | 0 | 0 | 100 | 1042 | 1053 |
| Plan board through the gate, slow candidate, after an acknowledged write | fail | 296 | 0 | 0 | 100 | 919 | 2234 |
| signed-out page, unready candidate, before routing | pass | 33 | 0 | 0 | 100 | 323 | 318 |
| member page, unready candidate, before routing | pass | 34 | 0 | 0 | 100 | 314 | 484 |
| Add-on API, unready candidate, before routing | pass | 34 | 0 | 0 | 100 | 463 | 704 |
| health, unready candidate, before routing | pass | 33 | 0 | 0 | 100 | 254 | 264 |
| Plan board through the gate, unready candidate, before routing | pass | 34 | 0 | 0 | 100 | 430 | 899 |
| signed-out page, unready candidate, between validation and commit | pass | 37 | 0 | 0 | 100 | 376 | 329 |
| member page, unready candidate, between validation and commit | pass | 37 | 0 | 0 | 100 | 323 | 461 |
| Add-on API, unready candidate, between validation and commit | pass | 38 | 0 | 0 | 100 | 546 | 826 |
| health, unready candidate, between validation and commit | pass | 37 | 0 | 0 | 100 | 300 | 272 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 39 | 0 | 0 | 100 | 583 | 886 |
| signed-out page, unready candidate, during commit | pass | 72 | 0 | 0 | 100 | 486 | 640 |
| member page, unready candidate, during commit | fail | 73 | 0 | 0 | 100 | 1074 | 1081 |
| Add-on API, unready candidate, during commit | fail | 73 | 0 | 0 | 100 | 265 | 1044 |
| health, unready candidate, during commit | pass | 72 | 0 | 0 | 100 | 277 | 583 |
| Plan board through the gate, unready candidate, during commit | fail | 72 | 0 | 0 | 100 | 363 | 1233 |
| signed-out page, unready candidate, immediately after commit | pass | 74 | 0 | 0 | 100 | 471 | 652 |
| member page, unready candidate, immediately after commit | pass | 74 | 0 | 0 | 100 | 554 | 815 |
| Add-on API, unready candidate, immediately after commit | pass | 74 | 0 | 0 | 100 | 390 | 975 |
| health, unready candidate, immediately after commit | pass | 74 | 0 | 0 | 100 | 507 | 598 |
| Plan board through the gate, unready candidate, immediately after commit | fail | 75 | 0 | 0 | 100 | 342 | 1098 |
| signed-out page, unready candidate, after an acknowledged write | fail | 254 | 0 | 0 | 100 | 783 | 1206 |
| member page, unready candidate, after an acknowledged write | fail | 249 | 0 | 0 | 100 | 1715 | 1889 |
| Add-on API, unready candidate, after an acknowledged write | fail | 237 | 0 | 0 | 100 | 782 | 1668 |
| health, unready candidate, after an acknowledged write | pass | 256 | 0 | 0 | 100 | 335 | 672 |
| Plan board through the gate, unready candidate, after an acknowledged write | fail | 232 | 0 | 0 | 100 | 744 | 1890 |
| signed-out page, mismatched candidate, before routing | pass | 32 | 0 | 0 | 100 | 313 | 228 |
| member page, mismatched candidate, before routing | pass | 31 | 0 | 0 | 100 | 394 | 329 |
| Add-on API, mismatched candidate, before routing | pass | 32 | 0 | 0 | 100 | 447 | 663 |
| health, mismatched candidate, before routing | pass | 32 | 0 | 0 | 100 | 269 | 188 |
| Plan board through the gate, mismatched candidate, before routing | pass | 32 | 0 | 0 | 100 | 477 | 682 |
| signed-out page, mismatched candidate, between validation and commit | pass | 33 | 0 | 0 | 100 | 234 | 181 |
| member page, mismatched candidate, between validation and commit | pass | 34 | 0 | 0 | 100 | 252 | 271 |
| Add-on API, mismatched candidate, between validation and commit | pass | 34 | 0 | 0 | 100 | 300 | 408 |
| health, mismatched candidate, between validation and commit | pass | 33 | 0 | 0 | 100 | 206 | 155 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 34 | 0 | 0 | 100 | 293 | 447 |
| signed-out page, mismatched candidate, during commit | pass | 68 | 0 | 0 | 100 | 369 | 605 |
| member page, mismatched candidate, during commit | fail | 69 | 0 | 0 | 100 | 816 | 1152 |
| Add-on API, mismatched candidate, during commit | fail | 69 | 0 | 0 | 100 | 526 | 1147 |
| health, mismatched candidate, during commit | pass | 68 | 0 | 0 | 100 | 170 | 543 |
| Plan board through the gate, mismatched candidate, during commit | fail | 67 | 0 | 0 | 100 | 416 | 1316 |
| signed-out page, mismatched candidate, immediately after commit | pass | 71 | 0 | 0 | 100 | 467 | 625 |
| member page, mismatched candidate, immediately after commit | pass | 71 | 0 | 0 | 100 | 356 | 854 |
| Add-on API, mismatched candidate, immediately after commit | fail | 71 | 0 | 0 | 100 | 391 | 1081 |
| health, mismatched candidate, immediately after commit | pass | 71 | 0 | 0 | 100 | 218 | 539 |
| Plan board through the gate, mismatched candidate, immediately after commit | fail | 70 | 0 | 0 | 100 | 541 | 1166 |
| signed-out page, mismatched candidate, after an acknowledged write | fail | 264 | 0 | 0 | 100 | 713 | 1267 |
| member page, mismatched candidate, after an acknowledged write | fail | 255 | 0 | 0 | 100 | 1772 | 1914 |
| Add-on API, mismatched candidate, after an acknowledged write | fail | 247 | 0 | 0 | 100 | 725 | 1878 |
| health, mismatched candidate, after an acknowledged write | pass | 266 | 0 | 0 | 100 | 329 | 466 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | fail | 239 | 0 | 0 | 100 | 678 | 1983 |
| signed-out page, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 134 | 108 |
| member page, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 160 | 182 |
| Add-on API, dead candidate, before routing | pass | 34 | 0 | 0 | 100 | 199 | 364 |
| health, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 146 | 130 |
| Plan board through the gate, dead candidate, before routing | pass | 34 | 0 | 0 | 100 | 203 | 423 |
| signed-out page, dead candidate, between validation and commit | pass | 44 | 0 | 0 | 100 | 178 | 351 |
| member page, dead candidate, between validation and commit | pass | 44 | 0 | 0 | 100 | 260 | 518 |
| Add-on API, dead candidate, between validation and commit | pass | 44 | 0 | 0 | 100 | 325 | 794 |
| health, dead candidate, between validation and commit | pass | 44 | 0 | 0 | 100 | 169 | 268 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 45 | 0 | 0 | 100 | 332 | 935 |
| signed-out page, dead candidate, during commit | pass | 75 | 0 | 0 | 100 | 236 | 513 |
| member page, dead candidate, during commit | pass | 75 | 0 | 0 | 100 | 274 | 653 |
| Add-on API, dead candidate, during commit | pass | 76 | 0 | 0 | 100 | 330 | 882 |
| health, dead candidate, during commit | pass | 75 | 0 | 0 | 100 | 225 | 464 |
| Plan board through the gate, dead candidate, during commit | pass | 77 | 0 | 0 | 100 | 403 | 995 |
| signed-out page, dead candidate, immediately after commit | pass | 68 | 0 | 0 | 100 | 243 | 514 |
| member page, dead candidate, immediately after commit | pass | 68 | 0 | 0 | 100 | 334 | 737 |
| Add-on API, dead candidate, immediately after commit | fail | 68 | 0 | 0 | 100 | 359 | 1169 |
| health, dead candidate, immediately after commit | pass | 68 | 0 | 0 | 100 | 200 | 470 |
| Plan board through the gate, dead candidate, immediately after commit | fail | 66 | 0 | 0 | 100 | 341 | 1307 |
| signed-out page, dead candidate, after an acknowledged write | pass | 262 | 0 | 0 | 100 | 817 | 928 |
| member page, dead candidate, after an acknowledged write | fail | 256 | 0 | 0 | 100 | 1433 | 1419 |
| Add-on API, dead candidate, after an acknowledged write | fail | 246 | 0 | 0 | 100 | 1117 | 1615 |
| health, dead candidate, after an acknowledged write | pass | 263 | 0 | 0 | 100 | 807 | 902 |
| Plan board through the gate, dead candidate, after an acknowledged write | fail | 240 | 0 | 0 | 100 | 644 | 1628 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 151 | 241 | A alone answered every request within 241 ms under the probes (at most 700 ms), 151 samples |
| baseline: member page, A alone under the probes | pass | 150 | 273 | A alone answered every request within 273 ms under the probes (at most 700 ms), 150 samples |
| baseline: Add-on API, A alone under the probes | pass | 152 | 418 | A alone answered every request within 418 ms under the probes (at most 700 ms), 152 samples |
| baseline: health, A alone under the probes | pass | 150 | 186 | A alone answered every request within 186 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 153 | 528 | A alone answered every request within 528 ms under the probes (at most 700 ms), 153 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 11 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 11 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 11 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 398.3999999999942 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 21 | before validation |  |  |  |  |  | 404 |  |  | 577 (200 A) |
| slow candidate, between validation and commit | 96 | between validation and commit |  |  |  |  |  | 404 |  |  | 245 (200 A) |
| slow candidate, during commit | 532 | during commit | 147–532 | gave no answer within 300 ms +419 | 1511–2894 | true | 200 contributor | 404 | fell back | fell back 20 | 918 (200 A) |
| slow candidate, immediately after commit | 2583 | after commit | 1239–1389 | gave no answer within 300 ms +699 | 4006–5785 | true | 200 contributor | 404 | fell back | fell back 20 | 2912 (200 A) |
| slow candidate, after an acknowledged write | 19645 | after commit | 1176–1341 | gave no answer within 300 ms +534 | 20896–23163 | true | 200 contributor | 404 | fell back | fell back 20 | 2097 (200 B) |
| unready candidate, before routing | 16 | before validation |  |  |  |  |  | 404 |  |  | 484 (200 A) |
| unready candidate, between validation and commit | 302 | between validation and commit |  |  |  |  |  | 404 |  |  | 461 (200 A) |
| unready candidate, during commit | 1054 | during commit | 462–1054 | gave no answer within 300 ms +256 | 1326–3438 | true | 200 contributor | 404 | fell back | fell back 6, straight to A 8, outside the window 6 | 1081 (200 B) |
| unready candidate, immediately after commit | 631 | after commit | 428–613 | gave no answer within 300 ms +180 | 1364–3127 | true | 200 contributor | 404 | fell back | straight to A 12, fell back 3 | 815 (200 A) |
| unready candidate, after an acknowledged write | 12383 | after commit | 438–641 | gave no answer within 300 ms +171 | 12588–14984 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 4, straight to A 4, outside the window 9 | 1889 (200 B) |
| mismatched candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 329 (200 A) |
| mismatched candidate, between validation and commit | 621 | between validation and commit |  |  |  |  |  | 404 |  |  | 271 (200 A) |
| mismatched candidate, during commit | 726 | during commit | 266–726 | its name names another container +140 | 884–2954 | true | 200 contributor | 404 |  |  | 1152 (200 B) |
| mismatched candidate, immediately after commit | 621 | after commit | 358–608 | its name names another container +139 | 779–3014 | true | 200 contributor | 404 |  |  | 854 (200 A) |
| mismatched candidate, after an acknowledged write | 13097 | after commit | 377–678 | its name names another container +307 | 13423–15208 | true | 200 contributor | 404 |  |  | 1914 (200 B) |
| dead candidate, before routing | 592 | before validation |  |  |  |  |  | 404 |  |  | 182 (200 A) |
| dead candidate, between validation and commit | 903 | between validation and commit |  |  |  |  |  | 404 |  |  | 518 (200 A) |
| dead candidate, during commit | 1420 | during commit | 377–1420 | stopped +135 | 1556–3256 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 34, outside the window 13 | 653 (200 A) |
| dead candidate, immediately after commit | 1207 | after commit | 419–594 | stopped +94 | 1301–3088 | true | 200 contributor | 404 | fell back | straight to A 29, fell back 3, outside the window 15 | 737 (200 A) |
| dead candidate, after an acknowledged write | 13708 | after commit | 374–588 | stopped +98 | 13806–16266 | true | 200 contributor | 404 | fell back | fell back 5, straight to A 31, outside the window 13 | 1419 (200 B) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 381 | 0 | 0 | 760 | 959 | 1099 | 100 | 11 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 29 | 113 | 241 | 100 | 3 |
| signed-out page | warm-up, switch, owners and rollback | 2900 | 0 | 0 | 234 | 670 | 1123 | 100 | 11 |
| signed-out page | unready candidate and broken pin | 110 | 0 | 0 | 29 | 403 | 434 | 100 | 5 |
| signed-out page | failure matrix (20 cases) | 3799 | 0 | 0 | 64 | 588 | 2076 | 100 | 11 |
| member page | baseline (A alone, no update) | 372 | 0 | 0 | 886 | 1125 | 1358 | 100 | 11 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 65 | 181 | 273 | 100 | 3 |
| member page | warm-up, switch, owners and rollback | 2883 | 0 | 0 | 430 | 879 | 1545 | 100 | 11 |
| member page | unready candidate and broken pin | 109 | 0 | 0 | 64 | 517 | 659 | 100 | 7 |
| member page | failure matrix (20 cases) | 3752 | 0 | 0 | 160 | 789 | 2912 | 100 | 11 |
| Add-on API | baseline (A alone, no update) | 342 | 0 | 0 | 1103 | 1422 | 1619 | 100 | 11 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 150 | 350 | 488 | 100 | 5 |
| Add-on API | warm-up, switch, owners and rollback | 2730 | 0 | 0 | 818 | 1348 | 2070 | 100 | 11 |
| Add-on API | unready candidate and broken pin | 109 | 0 | 0 | 154 | 863 | 972 | 100 | 10 |
| Add-on API | failure matrix (20 cases) | 3694 | 0 | 0 | 350 | 1218 | 2158 | 100 | 11 |
| health | baseline (A alone, no update) | 381 | 0 | 0 | 673 | 867 | 1024 | 100 | 11 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 29 | 95 | 186 | 100 | 2 |
| health | warm-up, switch, owners and rollback | 2901 | 0 | 0 | 135 | 566 | 785 | 100 | 8 |
| health | unready candidate and broken pin | 110 | 0 | 0 | 29 | 332 | 385 | 100 | 4 |
| health | failure matrix (20 cases) | 3818 | 0 | 0 | 52 | 427 | 1151 | 100 | 11 |
| Plan board through the gate | baseline (A alone, no update) | 313 | 0 | 0 | 1240 | 1558 | 1714 | 100 | 11 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 160 | 427 | 658 | 100 | 6 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2601 | 0 | 0 | 937 | 1475 | 2186 | 100 | 11 |
| Plan board through the gate | unready candidate and broken pin | 109 | 0 | 0 | 143 | 994 | 1154 | 100 | 11 |
| Plan board through the gate | failure matrix (20 cases) | 3637 | 0 | 0 | 388 | 1336 | 2234 | 100 | 11 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 452 | 1450 | 1154 | 1491 | 1491 |
| a comment through the Plan board gate | 28 | 28 | 0 | 931 | 3799 | 821 | 1607 | 3496 |
| a card description | 6 | 6 | 0 | 425 | 798 | 1189 | 1290 | 1290 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 1119 | 1119 | 1119 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 1105 | 1759 | 1018 | 1655 | 1655 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 469 | 883 | 337 | 769 | 769 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 19241 | 200 | 1450 | 1 | 1266 |
| baseline | a comment through the Plan board gate | 20851 | 201 | 1187 | 1 | 1045 |
| baseline | a comment through the Plan board gate | 22039 | dropped, 201 | 1066 | 1 | 936 |
| switch | a comment through the Plan board gate | 192110 | 201 | 3799 | 1 | 3496 |
| switch | a card description | 224775 | 200 | 784 | 1 | 663 |
| switch | a comment through the Plan board gate | 225559 | 201 | 1316 | 1 | 1110 |
| switch | a card move | 227058 | 200 | 987 | 1 | 895 |
| switch | a comment from the Plan board composer | 243799 | cut 201, whole |  | 1 | 1119 |
| switch | a comment from the Plan board composer | 247743 | whole |  | 1 | 1085 |
| failures | a comment through the Plan board gate | 389001 | 201 | 867 | 1 | 755 |
| failures | a comment through the Plan board gate | 401191 | 201 | 387 | 1 | 311 |
| failures | a comment through the Plan board gate | 412993 | 201 | 307 | 1 | 266 |
| failures | a comment through the Plan board gate | 431028 | 201 | 931 | 1 | 682 |
| failures | a comment through the Plan board gate | 462473 | lost, 201 | 970 | 1 | 1364 |
| failures | a card description | 462473 | lost, 409 | 798 | 1 | 1290 |
| failures | a card move | 462473 | lost, 200 | 799 | 1 | 1491 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 466362 | 201 | 1008 | 1 | 947 |
| failures | a comment through the Plan board gate | 466760 | 201 | 1617 | 1 | 1536 |
| failures | a comment sent twice at once under one key | 476195 | 201, 201 | 883 | 1 | 769 |
| failures | a comment through the Plan board gate | 492072 | 201 | 571 | 1 | 407 |
| failures | a comment through the Plan board gate | 505743 | 201 | 947 | 1 | 821 |
| failures | a comment through the Plan board gate | 519135 | 201 | 819 | 1 | 697 |
| failures | a comment through the Plan board gate | 534791 | 201 | 940 | 1 | 821 |
| failures | a comment through the Plan board gate | 559123 | lost, 201 | 217 | 1 | 1174 |
| failures | a card description | 559123 | lost, 409 | 403 | 1 | 1216 |
| failures | a card move | 559123 | lost, 200 | 452 | 1 | 1154 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 562792 | 201 | 938 | 1 | 774 |
| failures | a comment through the Plan board gate | 562812 | 201 | 936 | 1 | 771 |
| failures | a comment sent twice at once under one key | 571335 | 201, 201 | 343 | 1 | 212 |
| failures | a comment through the Plan board gate | 585126 | 201 | 607 | 1 | 506 |
| failures | a comment through the Plan board gate | 591928 | 201 | 319 | 1 | 259 |
| failures | a comment through the Plan board gate | 599286 | 201 | 1087 | 1 | 959 |
| failures | a comment through the Plan board gate | 615118 | 201 | 978 | 1 | 869 |
| failures | a comment through the Plan board gate | 640014 | lost, 201 | 246 | 1 | 813 |
| failures | a card description | 640014 | lost, 409 | 425 | 1 | 822 |
| failures | a card move | 640014 | lost, 200 | 333 | 1 | 1011 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 643578 | 201 | 1759 | 1 | 1655 |
| failures | a comment through the Plan board gate | 643593 | 201 | 1728 | 1 | 1607 |
| failures | a comment sent twice at once under one key | 652271 | 201, 201 | 469 | 1 | 337 |
| failures | a comment through the Plan board gate | 666667 | 201 | 403 | 1 | 354 |
| failures | a comment through the Plan board gate | 679037 | 201 | 914 | 1 | 817 |
| failures | a comment through the Plan board gate | 692766 | 201 | 811 | 1 | 724 |
| failures | a comment through the Plan board gate | 709773 | 201 | 746 | 1 | 667 |
| failures | a comment through the Plan board gate | 733207 | lost, 201 | 270 | 1 | 1051 |
| failures | a card description | 733208 | lost, 409 | 228 | 1 | 1189 |
| failures | a card move | 733208 | lost, 200 | 174 | 1 | 1261 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 737194 | 201 | 1105 | 1 | 1018 |
| failures | a comment through the Plan board gate | 737902 | 201 | 1170 | 1 | 1093 |
| failures | a comment sent twice at once under one key | 746366 | 201, 201 | 253 | 1 | 212 |
| broken fixtures | a card move | 794033 | 200 | 223 | 1 | 181 |
| broken fixtures | a card description | 803523 | 200 | 288 | 1 | 243 |

</details>

## Writes across a failure after the candidate acknowledged one

| case | first attempts (answer lost) | seen stored before retry | retries answered | effects read back (count each) |
|---|---|---|---|---|
| slow candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| unready candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| mismatched candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| dead candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |

