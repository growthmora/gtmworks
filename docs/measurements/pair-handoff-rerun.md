# Isolated pair handoff, rerun with the measurement gaps closed (#3652)

**Verdict of the evidence: NO-GO.** On revision `31ec5ff` (main `de11cdd` with this ticket's harness), `./ci.sh install
pair-handoff` ran to its end with no run error, caught all 80 expected broken fixtures (the 77 of #3527 and #3652's 3), and
judged **271 pass, 8 fail, 2 inconclusive**. Every failure is a request that waited more than the 1000 ms limit for its
answer; nothing was lost, duplicated, misrouted or served from a mixed pair. This is a technical evidence handoff to CAIO,
not acceptance: a green check, a merge or an issue closure is not the verdict, and nothing here authorizes the Updater,
production or a successor (#3503–#3506 stay held).

The evidence file is [`pair-handoff-rerun/evidence-31ec5ff.json`](pair-handoff-rerun/evidence-31ec5ff.json), the run's own
file compacted (each continuity window names its journey's samples instead of copying them); it is judged to the same 281
verdicts as the file the run wrote (Actions run 50479894560, artifact `install-lane`). Judge it again, and draw every table
below from it, with:

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

Judged again by a later grader the numbers differ: #3652's follow-up (CAIO's review on #3652) gates each journey's
continuity on a clean baseline of A alone and lands a fault during the commit once it took effect, which this run
predates. Its eight failures still fail; its gate is reported missing and its faults during the commit are not
certified. The tables below are the grader's at `12dcd85`.

## What #3652 changed in the proof

- **Cadence.** Each journey is sent every 100 ms whatever its answers take: up to 11 requests in flight at once
  (`ceil(blind limit / cadence) + 1`), the journeys' sends staggered across the tick, each request judged on its own wait
  (`scripts/pair-probes.mjs`). `continuity()` takes a probe as on cadence only up to 1.5 x the cadence asked (it was 3 x),
  and `probedAtCadence` judges every window of every journey. Broken twin: the member page's own samples thinned to one
  every three ticks, caught ("the probe ran every 397 ms in warm-up to recovery, over 1.5 x the 100 ms asked").
- **Failover witness.** Marked signed-out reads go every 20 ms from the moment the fault is asked, each on a connection of
  its own, until 400 ms after the fault took effect; each gateway line is judged on its own (`failoverWitness`). A read
  tried on the failed candidate and not answered by A now fails the case; reads that went straight to A leave it
  inconclusive. Broken twin: the no-failover gateway, whose marked reads are tried on the dead candidate alone, caught for
  that reason.
- **Trigger to save.** Every write (51) is recorded with its journey, phase, trigger time, each attempt's answer and when
  its first row was written (`savedAfterTrigger`). Broken twin: a write timed by another write's row, caught.
- **Harness repairs found by this ticket's first two runs:** the Server Action every journey presses is now Your voice's
  longest recording (the theme buttons left with ADR 0070, #3718); the description and move rows are read (the query
  grouped by an aggregate); a press waits for its answer up to 10 s more (Your voice's answer redraws the section).

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine, with synthetic people,
  the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No outside delivery, production
  access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 11 in flight per journey; blind limit 1000 ms; Turn hold
  150 s. Times are on the run's monotonic clock in ms.
- **Revisions:** tested source `31ec5ff93285e803e1d5ce66bb10aac1736e4b7a`, main `de11cdd` (#3740) with this ticket's commits.
- **Presentation delta:** candidate B: one unused stylesheet rule appended to app/shell.css and app/settings.css.
- **Identities, read from what ran** (local image content IDs):
  - A (the owner): `sha256:0f12ef044978fe4b61a7de67b0bb0c038bd6b0540d55285ee8adfbf19b6d1e72`, build identity `ge918bca25954f55aba71387c`, 36 Server Actions, 209 static files.
  - B (the page candidate): `sha256:6a362f6a3ac951e14e938f34cc5b7e0c6dcac3618ac2fce722b1dc0eeb142b44`, identity `g01b65608755c73ffee0cfe5b`, 0/36 action ids shared with A, 20 of A's files missing in B.
  - The repeat build of A: identity `g0997b6da3a203b6151090d61`.
  - The Plan board Add-on (pinned, unchanged): `sha256:8ca54fbf28dc6ae5499f6dd63a25c828ed34cc69e6e599ca740be768a24cf5aa`, version 0.9.0.
  - The Engine, the published pinned release, unchanged: `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`; the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## What failed (observed)

All eight are single requests that waited over the 1000 ms limit; none failed, closed or was answered by the wrong build.

- **Warm-up to recovery:** Add-on API 1081 ms and Plan board through the gate 1256 ms, both on A (the owner keeps every
  API route), around 147–149 s, just after the page parts were routed to B.
- **Slow candidate, immediately after commit:** member page 1247 ms (answered by A), Add-on API 1069 ms, Plan board 1129 ms.
- **Slow candidate, after an acknowledged write:** member page 1269 ms (answered by B), Add-on API 1067 ms, Plan board 1221 ms.
  A slow candidate is detected once it gives no answer within 300 ms; the requests already sent to it wait for it.

**The probes' own load.** At 100 ms with requests overlapping, the five journeys send about 50 requests a second to a
4-CPU host. With A alone and no update (the baseline span) the Plan board already waited up to 939 ms (p95 824 ms) and the
Add-on API up to 838 ms, against p50s of 255 and 215 ms; in this ticket's second run, on the same code, the same baseline
reached 1574 and 1515 ms. So the limit sits within the probes' own load on this host, and the waits above are near it
(1067–1269 ms). They are reported as failures, as the limit says; the limit was not relaxed.

## What could not be established (inconclusive), and why

- **Failover witness, dead candidate during commit:** its 47 marked reads went straight to A (33) or fell outside the
  window (14). The fault landed at 827 ms, inside the commit (280–922 ms), so B was most likely not yet taking pages when it
  died and there was no failover to witness. The other 8 witnessed cases fell back (#3527: 4 of 9).
- **Coherent pairs:** one browser visit (a Team page at 198.9 s, as the owners phase began) was not observed whole.

## Earlier runs, kept separate

None is carried forward; #3527's integrated replay (`662c179`, NO-GO, 256 pass, 8 fail, 8 inconclusive) keeps its own
report, [`pair-handoff-replay.md`](pair-handoff-replay.md), and evidence.

- **This ticket's run 1, `ecd7803`** (Actions run 50472081130): NO-GO, 242 pass, 25 fail, 15 inconclusive; the cadence
  fixture (then a one-at-a-time probe, which pages answering under 100 ms keep on time) was not caught. It found the
  harness faults repaired above: the removed theme buttons, the unread description and move rows, and witness reads on
  kept-alive connections (39 of the dead-during-commit reads went straight to A).
- **This ticket's run 2, `2384824`** (Actions run 50476073945): NO-GO, 249 pass, 29 fail, 3 inconclusive, 80 of 80
  fixtures caught, all 9 failover cases witnessed. Two acknowledged choices were saved but no answer was seen within the
  fixed 2.5 s wait, and the private Settings check was filed under a name the grader does not know (both repaired). Its host was
  slower: the baseline's Plan board p50 was 1131 ms.

**Judged again: NO-GO**, 271 pass, 8 fail, 2 inconclusive.

## Matrix by invariant

<details><summary><b>fail (8)</b></summary>

- continuity: Add-on API, warm-up to recovery: a request waited 1081 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, warm-up to recovery: a request waited 1256 ms for its answer, over 1000 ms
- continuity: member page, slow candidate, immediately after commit: a request waited 1247 ms for its answer, over 1000 ms
- continuity: Add-on API, slow candidate, immediately after commit: a request waited 1069 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: a request waited 1129 ms for its answer, over 1000 ms
- continuity: member page, slow candidate, after an acknowledged write: a request waited 1269 ms for its answer, over 1000 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: a request waited 1067 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: a request waited 1221 ms for its answer, over 1000 ms

</details>

<details><summary><b>inconclusive (2)</b></summary>

- coherent pairs: probes, new tab and voluntary refresh: 1 browser visits were not observed whole (document status, files and their bytes, failures, execution)
- failure: dead candidate, during commit: routing: the marked reads around the fault went straight to A: the candidate was already marked down, so no failover was witnessed

</details>

<details><summary>pass (271)</summary>

- the run reached its end: the run reached its end
- candidate start-up: first start, before traffic and while warming: no start-up effect in 67 samples; 4 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 138 samples; 9 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 58 samples; 19 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 418 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 127 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3659 ms for its answer, over 1000 ms
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 558 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 173 ms
- broken fixture: service gap (member page): caught: a request waited 3251 ms for its answer, over 1000 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 194 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3821 ms for its answer, over 1000 ms
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 287 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 147 ms
- broken fixture: service gap (health): caught: a request waited 3063 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 174 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3433 ms for its answer, over 1000 ms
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
- competing same-key writes from A and B, serialized by the one owner: write through A acknowledged and kept on both reads; the other refused as a conflict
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 123 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 137 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 158 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 119 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 141 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 109 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 130 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 156 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 109 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 148 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 340 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 395 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 313 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 302 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 403 ms
- failure: slow candidate, during commit: routing: routed back to verified A 439 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 747 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 568 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 364 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 808 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 562 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 433 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 153 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 143 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 232 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 159 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 299 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 261 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 284 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 369 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 208 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 427 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 234 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 234 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 249 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 235 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 283 ms
- failure: unready candidate, during commit: routing: routed back to verified A 134 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 218 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 191 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 241 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 191 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 303 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 68 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 445 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 740 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 315 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 184 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 318 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 86 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 147 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 173 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 183 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 142 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 183 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 135 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 158 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 204 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 133 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 186 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 128 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 136 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 153 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 134 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 186 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 128 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 146 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 150 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 192 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 141 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 169 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 67 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 356 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 621 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 605 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 242 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 384 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 131 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 125 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 139 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 223 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 126 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 167 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 126 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 143 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 137 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 124 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 163 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 208 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 237 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 257 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 155 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 240 ms
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 158 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 276 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 232 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 149 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 264 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 188 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 432 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 536 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 246 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 204 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 297 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 98 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 36 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 22 windows (the slowest 100.29999999998836 ms), up to 9 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 5 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 22 windows (the slowest 100.40000000002328 ms), up to 11 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 397.20000000001164 ms in warm-up to recovery, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 2105 | 0 | 0 | 100 | 418 | 434 |
| signed-out page, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 127 | 38 |
| member page, warm-up to recovery | pass | 2105 | 0 | 0 | 100 | 558 | 672 |
| member page, an unready candidate and a broken pin | pass | 106 | 0 | 0 | 100 | 173 | 126 |
| Add-on API, warm-up to recovery | fail | 2105 | 0 | 0 | 100 | 548 | 1081 |
| Add-on API, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 194 | 156 |
| health, warm-up to recovery | pass | 2105 | 0 | 0 | 100 | 287 | 356 |
| health, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 147 | 64 |
| Plan board through the gate, warm-up to recovery | fail | 2103 | 0 | 0 | 100 | 504 | 1256 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 174 | 166 |
| signed-out page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 123 | 61 |
| member page, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 137 | 79 |
| Add-on API, slow candidate, before routing | pass | 25 | 0 | 0 | 100 | 158 | 138 |
| health, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 119 | 56 |
| Plan board through the gate, slow candidate, before routing | pass | 25 | 0 | 0 | 100 | 141 | 153 |
| signed-out page, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 109 | 20 |
| member page, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 130 | 57 |
| Add-on API, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 156 | 126 |
| health, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 109 | 22 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 148 | 116 |
| signed-out page, slow candidate, during commit | pass | 42 | 0 | 0 | 100 | 340 | 389 |
| member page, slow candidate, during commit | pass | 42 | 0 | 0 | 100 | 395 | 411 |
| Add-on API, slow candidate, during commit | pass | 43 | 0 | 0 | 100 | 313 | 602 |
| health, slow candidate, during commit | pass | 42 | 0 | 0 | 100 | 302 | 207 |
| Plan board through the gate, slow candidate, during commit | pass | 43 | 0 | 0 | 100 | 403 | 674 |
| signed-out page, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 747 | 883 |
| member page, slow candidate, immediately after commit | fail | 64 | 0 | 0 | 100 | 1290 | 1247 |
| Add-on API, slow candidate, immediately after commit | fail | 66 | 0 | 0 | 100 | 1123 | 1069 |
| health, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 568 | 474 |
| Plan board through the gate, slow candidate, immediately after commit | fail | 64 | 0 | 0 | 100 | 811 | 1129 |
| signed-out page, slow candidate, after an acknowledged write | pass | 245 | 0 | 0 | 100 | 808 | 747 |
| member page, slow candidate, after an acknowledged write | fail | 243 | 0 | 0 | 100 | 1329 | 1269 |
| Add-on API, slow candidate, after an acknowledged write | fail | 245 | 0 | 0 | 100 | 753 | 1067 |
| health, slow candidate, after an acknowledged write | pass | 245 | 0 | 0 | 100 | 562 | 476 |
| Plan board through the gate, slow candidate, after an acknowledged write | fail | 244 | 0 | 0 | 100 | 873 | 1221 |
| signed-out page, unready candidate, before routing | pass | 28 | 0 | 0 | 100 | 153 | 127 |
| member page, unready candidate, before routing | pass | 29 | 0 | 0 | 100 | 143 | 154 |
| Add-on API, unready candidate, before routing | pass | 29 | 0 | 0 | 100 | 232 | 353 |
| health, unready candidate, before routing | pass | 28 | 0 | 0 | 100 | 159 | 118 |
| Plan board through the gate, unready candidate, before routing | pass | 29 | 0 | 0 | 100 | 299 | 415 |
| signed-out page, unready candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 261 | 192 |
| member page, unready candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 284 | 272 |
| Add-on API, unready candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 369 | 417 |
| health, unready candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 208 | 137 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 427 | 478 |
| signed-out page, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 234 | 229 |
| member page, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 234 | 317 |
| Add-on API, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 249 | 468 |
| health, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 235 | 192 |
| Plan board through the gate, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 283 | 573 |
| signed-out page, unready candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 218 | 130 |
| member page, unready candidate, immediately after commit | pass | 40 | 0 | 0 | 100 | 191 | 211 |
| Add-on API, unready candidate, immediately after commit | pass | 40 | 0 | 0 | 100 | 241 | 486 |
| health, unready candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 191 | 109 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 303 | 485 |
| signed-out page, unready candidate, after an acknowledged write | pass | 193 | 0 | 0 | 100 | 445 | 369 |
| member page, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 740 | 699 |
| Add-on API, unready candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 315 | 746 |
| health, unready candidate, after an acknowledged write | pass | 193 | 0 | 0 | 100 | 184 | 268 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 318 | 796 |
| signed-out page, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 147 | 62 |
| member page, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 173 | 103 |
| Add-on API, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 183 | 177 |
| health, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 142 | 58 |
| Plan board through the gate, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 183 | 197 |
| signed-out page, mismatched candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 135 | 58 |
| member page, mismatched candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 158 | 99 |
| Add-on API, mismatched candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 204 | 176 |
| health, mismatched candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 133 | 57 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 186 | 199 |
| signed-out page, mismatched candidate, during commit | pass | 35 | 0 | 0 | 100 | 128 | 52 |
| member page, mismatched candidate, during commit | pass | 35 | 0 | 0 | 100 | 136 | 95 |
| Add-on API, mismatched candidate, during commit | pass | 36 | 0 | 0 | 100 | 153 | 213 |
| health, mismatched candidate, during commit | pass | 35 | 0 | 0 | 100 | 134 | 56 |
| Plan board through the gate, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 186 | 233 |
| signed-out page, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 146 | 59 |
| member page, mismatched candidate, immediately after commit | pass | 33 | 0 | 0 | 100 | 150 | 100 |
| Add-on API, mismatched candidate, immediately after commit | pass | 33 | 0 | 0 | 100 | 192 | 181 |
| health, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 141 | 56 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 33 | 0 | 0 | 100 | 169 | 231 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 356 | 305 |
| member page, mismatched candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 621 | 617 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 605 | 679 |
| health, mismatched candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 242 | 182 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 196 | 0 | 0 | 100 | 384 | 699 |
| signed-out page, dead candidate, before routing | pass | 27 | 0 | 0 | 100 | 125 | 41 |
| member page, dead candidate, before routing | pass | 28 | 0 | 0 | 100 | 139 | 83 |
| Add-on API, dead candidate, before routing | pass | 27 | 0 | 0 | 100 | 223 | 223 |
| health, dead candidate, before routing | pass | 27 | 0 | 0 | 100 | 126 | 41 |
| Plan board through the gate, dead candidate, before routing | pass | 27 | 0 | 0 | 100 | 167 | 219 |
| signed-out page, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 126 | 50 |
| member page, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 143 | 91 |
| Add-on API, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 137 | 171 |
| health, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 124 | 47 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 163 | 190 |
| signed-out page, dead candidate, during commit | pass | 38 | 0 | 0 | 100 | 208 | 206 |
| member page, dead candidate, during commit | pass | 39 | 0 | 0 | 100 | 237 | 264 |
| Add-on API, dead candidate, during commit | pass | 39 | 0 | 0 | 100 | 257 | 402 |
| health, dead candidate, during commit | pass | 38 | 0 | 0 | 100 | 155 | 119 |
| Plan board through the gate, dead candidate, during commit | pass | 39 | 0 | 0 | 100 | 240 | 516 |
| signed-out page, dead candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 158 | 164 |
| member page, dead candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 276 | 372 |
| Add-on API, dead candidate, immediately after commit | pass | 40 | 0 | 0 | 100 | 232 | 502 |
| health, dead candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 149 | 147 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 39 | 0 | 0 | 100 | 264 | 588 |
| signed-out page, dead candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 432 | 461 |
| member page, dead candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 536 | 902 |
| Add-on API, dead candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 246 | 484 |
| health, dead candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 204 | 182 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 297 | 547 |

</details>

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 22 windows (the slowest 100.29999999998836 ms), up to 9 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 22 windows (the slowest 100.20000000001164 ms), up to 5 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 22 windows (the slowest 100.40000000002328 ms), up to 11 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 397.20000000001164 ms in warm-up to recovery, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 24 | before validation |  |  |  |  |  | 404 |  |  | 96 (200 A) |
| slow candidate, between validation and commit | 77 | between validation and commit |  |  |  |  |  | 404 |  |  | 57 (200 A) |
| slow candidate, during commit | 218 | during commit | 137–279 | gave no answer within 300 ms +439 | 1171–1853 | true | 200 contributor | 404 | fell back | straight to A 10, fell back 14 | 411 (200 A) |
| slow candidate, immediately after commit | 1469 | after commit | 863–958 | gave no answer within 300 ms +364 | 2333–3621 | true | 200 contributor | 404 | fell back | fell back 21 | 1247 (200 A) |
| slow candidate, after an acknowledged write | 13251 | after commit | 950–1058 | gave no answer within 300 ms +433 | 14196–15317 | true | 200 contributor | 404 | fell back | fell back 21 | 1269 (200 B) |
| unready candidate, before routing | 20 | before validation |  |  |  |  |  | 404 |  |  | 160 (200 A) |
| unready candidate, between validation and commit | 179 | between validation and commit |  |  |  |  |  | 404 |  |  | 272 (200 A) |
| unready candidate, during commit | 321 | during commit | 255–380 | gave no answer within 300 ms +134 | 847–1488 | true | 200 contributor | 404 | fell back | straight to A 19, fell back 3 | 317 (200 A) |
| unready candidate, immediately after commit | 401 | after commit | 287–389 | gave no answer within 300 ms +68 | 968–1610 | true | 200 contributor | 404 | fell back | straight to A 16, fell back 4 | 211 (200 A) |
| unready candidate, after an acknowledged write | 8324 | after commit | 256–363 | gave no answer within 300 ms +86 | 8429–9807 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 2, straight to A 3, outside the window 13 | 699 (200 B) |
| mismatched candidate, before routing | 9 | before validation |  |  |  |  |  | 404 |  |  | 103 (200 A) |
| mismatched candidate, between validation and commit | 222 | between validation and commit |  |  |  |  |  | 404 |  |  | 99 (200 A) |
| mismatched candidate, during commit | 227 | during commit | 163–290 | its name names another container +128 | 372–1051 | true | 200 contributor | 404 |  |  | 95 (200 A) |
| mismatched candidate, immediately after commit | 339 | after commit | 229–328 | its name names another container +67 | 424–1044 | true | 200 contributor | 404 |  |  | 100 (200 A) |
| mismatched candidate, after an acknowledged write | 8358 | after commit | 247–338 | its name names another container +131 | 8511–9383 | true | 200 contributor | 404 |  |  | 617 (200 B) |
| dead candidate, before routing | 433 | before validation |  |  |  |  |  | 404 |  |  | 83 (200 A) |
| dead candidate, between validation and commit | 658 | between validation and commit |  |  |  |  |  | 404 |  |  | 91 (200 A) |
| dead candidate, during commit | 827 | during commit | 280–922 | stopped +203 | 1031–1653 | true | 200 contributor | 404 | straight to A | straight to A 33, outside the window 14 | 264 (200 A) |
| dead candidate, immediately after commit | 848 | after commit | 248–349 | stopped +188 | 1040–1676 | true | 200 contributor | 404 | fell back | straight to A 30, fell back 3, outside the window 10 | 372 (200 A) |
| dead candidate, after an acknowledged write | 9329 | after commit | 326–432 | stopped +98 | 9429–10072 | true | 200 contributor | 404 | fell back | fell back 5, straight to A 22, outside the window 15 | 902 (200 B) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 234 | 0 | 0 | 58 | 464 | 616 | 100 | 7 |
| signed-out page | warm-up, switch, owners and rollback | 2105 | 0 | 0 | 18 | 164 | 434 | 100 | 5 |
| signed-out page | unready candidate and broken pin | 106 | 0 | 0 | 10 | 19 | 38 | 100 | 1 |
| signed-out page | failure matrix (20 cases) | 3136 | 0 | 0 | 11 | 161 | 883 | 100 | 9 |
| member page | baseline (A alone, no update) | 234 | 0 | 0 | 107 | 593 | 718 | 100 | 8 |
| member page | warm-up, switch, owners and rollback | 2104 | 0 | 0 | 56 | 346 | 672 | 100 | 7 |
| member page | unready candidate and broken pin | 106 | 0 | 0 | 31 | 58 | 126 | 100 | 2 |
| member page | failure matrix (20 cases) | 3133 | 0 | 0 | 33 | 269 | 1269 | 100 | 11 |
| Add-on API | baseline (A alone, no update) | 234 | 0 | 0 | 215 | 712 | 838 | 100 | 9 |
| Add-on API | warm-up, switch, owners and rollback | 2104 | 0 | 0 | 93 | 561 | 1081 | 100 | 11 |
| Add-on API | unready candidate and broken pin | 106 | 0 | 0 | 57 | 105 | 156 | 100 | 2 |
| Add-on API | failure matrix (20 cases) | 3136 | 0 | 0 | 62 | 351 | 1069 | 100 | 11 |
| health | baseline (A alone, no update) | 233 | 0 | 0 | 55 | 369 | 554 | 100 | 6 |
| health | warm-up, switch, owners and rollback | 2105 | 0 | 0 | 17 | 115 | 356 | 100 | 4 |
| health | unready candidate and broken pin | 106 | 0 | 0 | 11 | 21 | 64 | 100 | 1 |
| health | failure matrix (20 cases) | 3136 | 0 | 0 | 11 | 71 | 476 | 100 | 5 |
| Plan board through the gate | baseline (A alone, no update) | 233 | 0 | 0 | 255 | 824 | 939 | 100 | 10 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2102 | 0 | 0 | 112 | 647 | 1256 | 100 | 11 |
| Plan board through the gate | unready candidate and broken pin | 107 | 0 | 0 | 71 | 123 | 166 | 100 | 2 |
| Plan board through the gate | failure matrix (20 cases) | 3133 | 0 | 0 | 76 | 401 | 1221 | 100 | 11 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 112 | 418 | 223 | 365 | 365 |
| a comment through the Plan board gate | 28 | 28 | 0 | 208 | 1018 | 210 | 627 | 970 |
| a card description | 6 | 6 | 0 | 96 | 201 | 207 | 255 | 255 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 313 | 313 | 313 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 415 | 639 | 344 | 579 | 579 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 193 | 198 | 151 | 151 | 151 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 12337 | 200 | 418 | 1 | 365 |
| baseline | a comment through the Plan board gate | 12845 | 201 | 187 | 1 | 145 |
| baseline | a comment through the Plan board gate | 13033 | dropped, 201 | 131 | 1 | 130 |
| switch | a comment through the Plan board gate | 131032 | 201 | 1018 | 1 | 970 |
| switch | a card description | 157550 | 200 | 96 | 1 | 75 |
| switch | a comment through the Plan board gate | 157646 | 201 | 100 | 1 | 73 |
| switch | a card move | 157792 | 200 | 127 | 1 | 103 |
| switch | a comment from the Plan board composer | 163775 | cut 201, whole |  | 1 | 170 |
| switch | a comment from the Plan board composer | 165702 | whole |  | 1 | 313 |
| failures | a comment through the Plan board gate | 257428 | 201 | 175 | 1 | 145 |
| failures | a comment through the Plan board gate | 268355 | 201 | 120 | 1 | 105 |
| failures | a comment through the Plan board gate | 279390 | 201 | 232 | 1 | 209 |
| failures | a comment through the Plan board gate | 293493 | 201 | 128 | 1 | 108 |
| failures | a comment through the Plan board gate | 316951 | lost, 201 | 127 | 1 | 334 |
| failures | a card description | 316951 | lost, 409 | 96 | 1 | 233 |
| failures | a card move | 316951 | lost, 200 | 94 | 1 | 344 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 320357 | 201 | 391 | 1 | 311 |
| failures | a comment through the Plan board gate | 320529 | 201 | 401 | 1 | 345 |
| failures | a comment sent twice at once under one key | 328938 | 201, 201 | 193 | 1 | 151 |
| failures | a comment through the Plan board gate | 340724 | 201 | 517 | 1 | 437 |
| failures | a comment through the Plan board gate | 353006 | 201 | 459 | 1 | 389 |
| failures | a comment through the Plan board gate | 365115 | 201 | 530 | 1 | 449 |
| failures | a comment through the Plan board gate | 377712 | 201 | 470 | 1 | 351 |
| failures | a comment through the Plan board gate | 395068 | lost, 201 | 102 | 1 | 212 |
| failures | a card description | 395068 | lost, 409 | 78 | 1 | 207 |
| failures | a card move | 395068 | lost, 200 | 82 | 1 | 223 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 398280 | 201 | 413 | 1 | 344 |
| failures | a comment through the Plan board gate | 398299 | 201 | 532 | 1 | 440 |
| failures | a comment sent twice at once under one key | 406544 | 201, 201 | 176 | 1 | 135 |
| failures | a comment through the Plan board gate | 418312 | 201 | 173 | 1 | 145 |
| failures | a comment through the Plan board gate | 423923 | 201 | 165 | 1 | 144 |
| failures | a comment through the Plan board gate | 430153 | 201 | 270 | 1 | 210 |
| failures | a comment through the Plan board gate | 442420 | 201 | 208 | 1 | 184 |
| failures | a comment through the Plan board gate | 459353 | lost, 201 | 85 | 1 | 164 |
| failures | a card description | 459353 | lost, 409 | 166 | 1 | 187 |
| failures | a card move | 459353 | lost, 200 | 87 | 1 | 192 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 462541 | 201 | 639 | 1 | 579 |
| failures | a comment through the Plan board gate | 462560 | 201 | 726 | 1 | 627 |
| failures | a comment sent twice at once under one key | 470853 | 201, 201 | 136 | 1 | 101 |
| failures | a comment through the Plan board gate | 483037 | 201 | 174 | 1 | 144 |
| failures | a comment through the Plan board gate | 494880 | 201 | 164 | 1 | 149 |
| failures | a comment through the Plan board gate | 506777 | 201 | 383 | 1 | 296 |
| failures | a comment through the Plan board gate | 519993 | 201 | 605 | 1 | 539 |
| failures | a comment through the Plan board gate | 537471 | lost, 201 | 109 | 1 | 160 |
| failures | a card description | 537471 | lost, 409 | 201 | 1 | 255 |
| failures | a card move | 537471 | lost, 200 | 156 | 1 | 230 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 540679 | 201 | 415 | 1 | 293 |
| failures | a comment through the Plan board gate | 541180 | 201 | 423 | 1 | 381 |
| failures | a comment sent twice at once under one key | 549424 | 201, 201 | 198 | 1 | 151 |
| broken fixtures | a card move | 591133 | 200 | 112 | 1 | 90 |
| broken fixtures | a card description | 597659 | 200 | 87 | 1 | 72 |

</details>

## Writes across a failure after the candidate acknowledged one

| case | first attempts (answer lost) | seen stored before retry | retries answered | effects read back (count each) |
|---|---|---|---|---|
| slow candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| unready candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| mismatched candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| dead candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
