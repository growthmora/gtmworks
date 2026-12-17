# Isolated pair handoff, integrated replay (#3527)

**Verdict of the evidence: NO-GO.** On the integrated revision `662c179` (main `5e12ea7` with this ticket's harness),
`./ci.sh install pair-handoff` ran to its end with no run error, caught all 77 expected broken fixtures, and judged
**256 pass, 8 fail, 8 inconclusive**. Each failure is an observed fault on the isolated install, not a scorer artefact. Each
inconclusive verdict is a gap named below. This is a technical evidence handoff to CAIO, not acceptance: a green check, a merge or an
issue closure is not the verdict, and nothing here authorizes the Updater, production or a successor (#3503–#3506 stay held).

The evidence file is [`pair-handoff-replay/evidence-662c179.json`](pair-handoff-replay/evidence-662c179.json). It is the
run's own file, compacted: each continuity window names its journey's samples instead of copying them, and it is judged to
the same 272 verdicts as the file the run wrote. Judge it again with:

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-replay/evidence-662c179.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-replay/evidence-662c179.json --fixtures # every expected fixture, by name, check and kind
node --test tests/pair-handoff-replay.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-owners.test.mjs tests/pair-handoff-failures.test.mjs
```

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine (`docker:28.5.1-dind`), with
  synthetic people, the Add-on's mail sent to a local sink in its own network namespace and the mail handover's secret a
  throwaway. No outside delivery, production access, real data, credentials or spending.
- **Settings:** seed 3502; cadence 100 ms, one request at a time per journey; blind limit 1000 ms; Turn hold 150 s.
  Times are on the run's monotonic clock in ms.
- **Revisions:** tested source `662c179c226fd4fd9f3bfcd9b5cffbf6d95d89e3` (the worktree the lane made, never uncommitted files). The merged
  foundation fixes it contains: #3522/#3555, #3523, #3525/#3531, #3526/#3615, #3532/#3561/#3588/#3533, #3613/#3616/#3617,
  #3591/#3621, #3623, #3619/#3630/#3639, #3624/#3632, #3629/#3638.
- **Setup, done once:** install A, its first run, and the Plan board Add-on through one run of the updater (phase `setup`).
- **Repeated runs:** the switch, rollback and failure matrix, from phase `baseline` on.
- **Presentation delta:** candidate B: one unused stylesheet rule appended to app/shell.css and app/settings.css (scripts/pair-handoff-candidate.sh).
- **Identities, read from what ran** (local image content IDs):
  - A (the owner): `sha256:edbcd3f1cd0c7abaeac9c8e65e881dc1e630e944d6aa980477502debd5c17358`, build identity `g771cbaa593a898bbd88488a7`, 37 Server Actions, 196 static files.
  - B (the page candidate): `sha256:4e5af4008ec754abc191d868cbe0d7a4697bfc44c52a686f3e6c31965e818081`, identity `g5fc3ca350f6697ff11933e2e`, 0/37 action ids shared with A, 18 of A's files missing in B.
  - The repeat build of A: identity `g61b7d090133a52439aeb98e0`.
  - The Plan board Add-on (pinned, unchanged): `sha256:910474aa34d2296c89f6e87a25f5859c8fc7feba836263d4a9c3001d105e17b0`, version 0.8.1.
  - The Engine, the published pinned release, unchanged: `sha256:42894428ebbf8c6076fad3df795d13f7584eafd7b30f2d1c196796455121da09`.
  - The worker, A's image: `sha256:edbcd3f1cd0c7abaeac9c8e65e881dc1e630e944d6aa980477502debd5c17358`.
  - The gateway: `sha256:c318e336065b17ff460aeac6d14bce5d0b13e35f25d5cb1843b635359fc00c9a`.
  - The database: `sha256:f519727303f0af6862882be2a30f420e28710d4209226e681aaddb2c01d12d9b`.
- **What was never changed:** no second worker was started, and no schema, role or grant changed (`database: roles, grants and migrations unchanged` and `one worker, never a second` both pass).

## What failed (observed)

The eight failures are in the 20-case failure matrix, the only phase where a candidate is made to fail:

- **Single requests that waited more than the 1000 ms limit for their answer:**
  - member page, slow candidate, immediately after commit (1560 ms);
  - member page, slow candidate, after an acknowledged write (1722 ms);
  - member page, unready candidate, after an acknowledged write (1034 ms);
  - member page, mismatched candidate, after an acknowledged write (1231 ms).
- **Probe answers that failed:**
  - signed-out page, dead candidate, during commit: `UND_ERR_SOCKET`, a connection closed;
  - signed-out page, dead candidate, after an acknowledged write: a 200 page naming no build;
  - Plan board through the gate, slow candidate, after an acknowledged write: one 404.
- **Routing, dead candidate after an acknowledged write:** that unidentified 200 is a visit served no verified pair.

## What could not be established (inconclusive), and why

- **Cadence:** the member page and the Plan board journeys render in 250–370 ms at p50, even with A alone and no update,
  so a one-request-at-a-time probe cannot sample them every 100 ms on this 4-CPU host. Three windows stay inconclusive
  rather than being judged at a relaxed threshold. A request seen waiting over the limit still fails, whatever the cadence.
- **The failover witness (#3619):** in 5 cases (slow during commit; unready during and immediately after commit; dead
  during and immediately after commit) the marked read sent just after the fault went straight to A. The candidate was
  already marked down, so no per-request failover was witnessed.
- **Trigger-to-save timings per write are not recorded separately.** Usable-content timings come from each journey's probe
  answers (below). Writes are judged by their answers and stored rows.

## Earlier runs, kept separate

Neither earlier run is carried forward. Each ran another revision or another recorder.

- **`9835fe6`** (the first merge of main, before #3619/#3630/#3638): NO-GO, the run's own grade.
  - 2 of 2581 visits were judged incoherent because the run's manifest held only scripts and stylesheets, not fonts (fixed since).
  - The board stream closed 137 ms after a gateway reload. The cause was not determined; the stream's gateway line and close frame are recorded since.
  - The held-write check matched the wrong connection (fixed since: the kernel's byte counts).
  - The RSC reference reads differed in content but not in length.
  - The member page waited over 1 s in several failure cases.
- **`564d698`**, recorded as `237206d` because the revision was read after the run began (fixed since): NO-GO.
  - In "slow, immediately after commit" the held write went to A: nginx's old workers still took it just after the reload (fixed since: the write begins once B is seen serving).
  - 24 failures were seen waiting over the limit or failing.

## Matrix by invariant

<details><summary><b>fail (8)</b></summary>

- continuity: member page, slow candidate, immediately after commit: a request waited 1560 ms for its answer, over 1000 ms
- continuity: member page, slow candidate, after an acknowledged write: a request waited 1722 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: 1 probe answers failed
- continuity: member page, unready candidate, after an acknowledged write: a request waited 1034 ms for its answer, over 1000 ms
- continuity: member page, mismatched candidate, after an acknowledged write: a request waited 1231 ms for its answer, over 1000 ms
- continuity: signed-out page, dead candidate, during commit: 1 probe answers failed
- continuity: signed-out page, dead candidate, after an acknowledged write: 1 probe answers failed
- failure: dead candidate, after an acknowledged write: routing: 1 visits were served a pair not verified at their time

</details>

<details><summary><b>inconclusive (8)</b></summary>

- continuity: member page, warm-up to recovery: the probe ran every 319.59999999999127 ms, not every 100 ms
- continuity: Plan board through the gate, warm-up to recovery: the probe ran every 319.1000000000058 ms, not every 100 ms
- failure: slow candidate, during commit: routing: the marked read after the fault went straight to A: the candidate was already marked down, so no failover was witnessed
- failure: unready candidate, during commit: routing: the marked read after the fault went straight to A: the candidate was already marked down, so no failover was witnessed
- failure: unready candidate, immediately after commit: routing: the marked read after the fault went straight to A: the candidate was already marked down, so no failover was witnessed
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: the probe ran every 314.8999999999651 ms, not every 100 ms
- failure: dead candidate, during commit: routing: the marked read after the fault went straight to A: the candidate was already marked down, so no failover was witnessed
- failure: dead candidate, immediately after commit: routing: the marked read after the fault went straight to A: the candidate was already marked down, so no failover was witnessed

</details>

<details><summary>pass (256)</summary>

- the run reached its end: the run reached its end
- candidate start-up: first start, before traffic and while warming: no start-up effect in 60 samples; 5 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 118 samples; 9 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 52 samples; 55 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 299 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 173 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3139 ms for its answer, over 1000 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 324 ms
- broken fixture: service gap (member page): caught: a request waited 3199 ms for its answer, over 1000 ms
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 813 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 332 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3196 ms for its answer, over 1000 ms
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 304 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 147 ms
- broken fixture: service gap (health): caught: a request waited 3060 ms for its answer, over 1000 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 327 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3228 ms for its answer, over 1000 ms
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- coherent pairs: probes, new tab and voluntary refresh: 2584 visits each served one coherent, allowed pair
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 21412 bytes, not A's whole 42825
- old tab: lazily loaded files of its own build: 196 files each their build's own bytes, and its deferred module ran
- old tab: API after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after rollback: 1 effects each read back exactly once
- old tab: no forced navigation after its Server Action: the tab kept its document
- old tab: no forced navigation on an in-app move after the switch: the tab kept its document
- old tab: draft kept across the switch, its Server Action and rollback: the tab kept its document
- old tab: every request served by the build that drew it, its API by the owner: 5 deliveries each reached their one owner, once
- candidate-era tab after rollback: files, RSC read and Server Action on its own build: 21 effects each read back exactly once
- candidate-era tab after rollback: its files are its build's own bytes: 18 files each their build's own bytes, and its deferred module ran
- candidate-era tab after rollback: no forced navigation: the tab kept its document
- fail closed: an unknown identity and a retired build are refused: 4 requests refused, none answered by another build
- no Server Action key exposed: client files, pages, image metadata, logs and evidence: 10 places read, none holds the key
- broken fixture: old tab routed to the other build, its files: caught: 18 of 18 files were not their build's own bytes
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 129 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 371 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 350 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 129 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 348 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 162 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 434 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 466 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 169 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 437 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 359 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 623 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 369 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 156 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 409 ms
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 596 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 693 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 178 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 529 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 435 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 775 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 656 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 359 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 449 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 156 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 588 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 552 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 165 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 546 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 153 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 546 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 594 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 168 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 623 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 244 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 641 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 595 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 179 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 629 ms
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 223 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 657 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 592 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 217 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 662 ms
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 204 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 711 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 196 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 802 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 837 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 159 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 389 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 367 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 142 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 489 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 191 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 508 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 460 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 159 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 226 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 597 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 569 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 167 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 603 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 206 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 195 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 797 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 658 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 165 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 584 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 100 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 244 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 936 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 251 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 963 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 118 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 173 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 496 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 315 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 170 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 406 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 179 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 420 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 438 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 173 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 522 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 426 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 366 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 148 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 444 ms
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 146 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 457 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 450 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 137 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 397 ms
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 994 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 589 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 159 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 689 ms
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: 1 visits were served a pair not verified at their time
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 39 probe answers failed
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, cadence ms, longest blind ms)</summary>

| window | verdict | samples | errors | closed | cadence | longest blind |
|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 1985 | 0 | 0 | 100.09999999997672 | 299 |
| signed-out page, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 99.89999999999418 | 173 |
| member page, warm-up to recovery | inconclusive | 597 | 0 | 0 | 319.59999999999127 | 846 |
| member page, an unready candidate and a broken pin | pass | 45 | 0 | 0 | 251 | 324 |
| Add-on API, warm-up to recovery | pass | 674 | 0 | 0 | 281.5 | 813 |
| Add-on API, an unready candidate and a broken pin | pass | 48 | 0 | 0 | 223.5 | 332 |
| health, warm-up to recovery | pass | 1991 | 0 | 0 | 100.09999999997672 | 304 |
| health, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 99.89999999999418 | 147 |
| Plan board through the gate, warm-up to recovery | inconclusive | 597 | 0 | 0 | 319.1000000000058 | 814 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 44 | 0 | 0 | 241.80000000001746 | 327 |
| signed-out page, slow candidate, before routing | pass | 27 | 0 | 0 | 100.09999999997672 | 129 |
| member page, slow candidate, before routing | pass | 11 | 0 | 0 | 270.3999999999942 | 371 |
| Add-on API, slow candidate, before routing | pass | 12 | 0 | 0 | 248 | 350 |
| health, slow candidate, before routing | pass | 27 | 0 | 0 | 99.79999999998836 | 129 |
| Plan board through the gate, slow candidate, before routing | pass | 11 | 0 | 0 | 263.80000000001746 | 348 |
| signed-out page, slow candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 162 |
| member page, slow candidate, between validation and commit | pass | 11 | 0 | 0 | 292 | 434 |
| Add-on API, slow candidate, between validation and commit | pass | 13 | 0 | 0 | 242.60000000003492 | 466 |
| health, slow candidate, between validation and commit | pass | 29 | 0 | 0 | 99.70000000001164 | 169 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 11 | 0 | 0 | 295.29999999998836 | 437 |
| signed-out page, slow candidate, during commit | pass | 50 | 0 | 0 | 100.20000000001164 | 359 |
| member page, slow candidate, during commit | pass | 19 | 0 | 0 | 263.3999999999651 | 623 |
| Add-on API, slow candidate, during commit | pass | 22 | 0 | 0 | 243.59999999997672 | 369 |
| health, slow candidate, during commit | pass | 51 | 0 | 0 | 99.90000000002328 | 156 |
| Plan board through the gate, slow candidate, during commit | pass | 19 | 0 | 0 | 262.79999999998836 | 409 |
| signed-out page, slow candidate, immediately after commit | pass | 61 | 0 | 0 | 99.89999999996508 | 596 |
| member page, slow candidate, immediately after commit | fail | 19 | 0 | 0 | 287.0999999999767 | 1560 |
| Add-on API, slow candidate, immediately after commit | pass | 25 | 0 | 0 | 264 | 693 |
| health, slow candidate, immediately after commit | pass | 67 | 0 | 0 | 100 | 178 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 23 | 0 | 0 | 299.8999999999651 | 529 |
| signed-out page, slow candidate, after an acknowledged write | pass | 243 | 0 | 0 | 100.09999999997672 | 775 |
| member page, slow candidate, after an acknowledged write | fail | 75 | 0 | 0 | 300.29999999998836 | 1722 |
| Add-on API, slow candidate, after an acknowledged write | pass | 88 | 0 | 0 | 268 | 656 |
| health, slow candidate, after an acknowledged write | pass | 250 | 0 | 0 | 100.09999999997672 | 359 |
| Plan board through the gate, slow candidate, after an acknowledged write | fail | 79 | 1 | 0 | 294.5999999999767 | 805 |
| signed-out page, unready candidate, before routing | pass | 30 | 0 | 0 | 99.90000000002328 | 156 |
| member page, unready candidate, before routing | pass | 11 | 0 | 0 | 269 | 588 |
| Add-on API, unready candidate, before routing | pass | 12 | 0 | 0 | 235.90000000002328 | 552 |
| health, unready candidate, before routing | pass | 30 | 0 | 0 | 100 | 165 |
| Plan board through the gate, unready candidate, before routing | pass | 11 | 0 | 0 | 293.5 | 546 |
| signed-out page, unready candidate, between validation and commit | pass | 33 | 0 | 0 | 100.09999999997672 | 153 |
| member page, unready candidate, between validation and commit | pass | 11 | 0 | 0 | 273.5 | 546 |
| Add-on API, unready candidate, between validation and commit | pass | 12 | 0 | 0 | 230.90000000002328 | 594 |
| health, unready candidate, between validation and commit | pass | 32 | 0 | 0 | 99.89999999996508 | 168 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 11 | 0 | 0 | 265.5999999999767 | 623 |
| signed-out page, unready candidate, during commit | pass | 47 | 0 | 0 | 100.10000000003492 | 244 |
| member page, unready candidate, during commit | pass | 16 | 0 | 0 | 289.4000000000233 | 641 |
| Add-on API, unready candidate, during commit | pass | 17 | 0 | 0 | 256.5 | 595 |
| health, unready candidate, during commit | pass | 47 | 0 | 0 | 99.90000000002328 | 179 |
| Plan board through the gate, unready candidate, during commit | pass | 16 | 0 | 0 | 284 | 629 |
| signed-out page, unready candidate, immediately after commit | pass | 47 | 0 | 0 | 99.79999999998836 | 223 |
| member page, unready candidate, immediately after commit | pass | 16 | 0 | 0 | 276.29999999998836 | 657 |
| Add-on API, unready candidate, immediately after commit | pass | 19 | 0 | 0 | 261.5999999999767 | 592 |
| health, unready candidate, immediately after commit | pass | 49 | 0 | 0 | 99.90000000002328 | 217 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 15 | 0 | 0 | 281.20000000001164 | 662 |
| signed-out page, unready candidate, after an acknowledged write | pass | 238 | 0 | 0 | 100 | 204 |
| member page, unready candidate, after an acknowledged write | fail | 81 | 0 | 0 | 264.0999999999767 | 1034 |
| Add-on API, unready candidate, after an acknowledged write | pass | 92 | 0 | 0 | 244.29999999998836 | 711 |
| health, unready candidate, after an acknowledged write | pass | 239 | 0 | 0 | 100 | 196 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 85 | 0 | 0 | 259.4000000000233 | 802 |
| signed-out page, mismatched candidate, before routing | pass | 28 | 0 | 0 | 99.90000000002328 | 159 |
| member page, mismatched candidate, before routing | pass | 10 | 0 | 0 | 293.5999999999767 | 389 |
| Add-on API, mismatched candidate, before routing | pass | 11 | 0 | 0 | 266.5999999999767 | 367 |
| health, mismatched candidate, before routing | pass | 28 | 0 | 0 | 99.70000000001164 | 142 |
| Plan board through the gate, mismatched candidate, before routing | pass | 10 | 0 | 0 | 285.8999999999651 | 489 |
| signed-out page, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 99.89999999996508 | 191 |
| member page, mismatched candidate, between validation and commit | pass | 12 | 0 | 0 | 274.1000000000349 | 508 |
| Add-on API, mismatched candidate, between validation and commit | pass | 13 | 0 | 0 | 250.59999999997672 | 460 |
| health, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 99.89999999996508 | 159 |
| Plan board through the gate, mismatched candidate, between validation and commit | inconclusive | 11 | 0 | 0 | 314.8999999999651 | 420 |
| signed-out page, mismatched candidate, during commit | pass | 46 | 0 | 0 | 99.89999999996508 | 226 |
| member page, mismatched candidate, during commit | pass | 17 | 0 | 0 | 267.29999999998836 | 597 |
| Add-on API, mismatched candidate, during commit | pass | 19 | 0 | 0 | 244.20000000001164 | 569 |
| health, mismatched candidate, during commit | pass | 47 | 0 | 0 | 99.79999999998836 | 167 |
| Plan board through the gate, mismatched candidate, during commit | pass | 16 | 0 | 0 | 272.5999999999767 | 603 |
| signed-out page, mismatched candidate, immediately after commit | pass | 49 | 0 | 0 | 99.90000000002328 | 195 |
| member page, mismatched candidate, immediately after commit | pass | 17 | 0 | 0 | 271.79999999998836 | 797 |
| Add-on API, mismatched candidate, immediately after commit | pass | 20 | 0 | 0 | 222.60000000003492 | 658 |
| health, mismatched candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 165 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 18 | 0 | 0 | 261.3999999999651 | 584 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 245 | 0 | 0 | 99.89999999996508 | 244 |
| member page, mismatched candidate, after an acknowledged write | fail | 78 | 0 | 0 | 278.19999999995343 | 1231 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 93 | 0 | 0 | 251.59999999997672 | 936 |
| health, mismatched candidate, after an acknowledged write | pass | 246 | 0 | 0 | 100 | 251 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 81 | 0 | 0 | 281.5999999999767 | 963 |
| signed-out page, dead candidate, before routing | pass | 35 | 0 | 0 | 99.90000000002328 | 173 |
| member page, dead candidate, before routing | pass | 13 | 0 | 0 | 275.4000000000233 | 496 |
| Add-on API, dead candidate, before routing | pass | 16 | 0 | 0 | 220.39999999996508 | 315 |
| health, dead candidate, before routing | pass | 35 | 0 | 0 | 99.90000000002328 | 170 |
| Plan board through the gate, dead candidate, before routing | pass | 13 | 0 | 0 | 265.30000000004657 | 406 |
| signed-out page, dead candidate, between validation and commit | pass | 38 | 0 | 0 | 99.89999999996508 | 179 |
| member page, dead candidate, between validation and commit | pass | 15 | 0 | 0 | 273 | 420 |
| Add-on API, dead candidate, between validation and commit | pass | 15 | 0 | 0 | 270 | 438 |
| health, dead candidate, between validation and commit | pass | 38 | 0 | 0 | 99.90000000002328 | 173 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 14 | 0 | 0 | 280.3999999999651 | 522 |
| signed-out page, dead candidate, during commit | fail | 48 | 1 | 1 | 100.09999999997672 | 322 |
| member page, dead candidate, during commit | pass | 18 | 0 | 0 | 268.9000000000233 | 426 |
| Add-on API, dead candidate, during commit | pass | 21 | 0 | 0 | 235.79999999993015 | 366 |
| health, dead candidate, during commit | pass | 49 | 0 | 0 | 99.90000000002328 | 148 |
| Plan board through the gate, dead candidate, during commit | pass | 19 | 0 | 0 | 267.4000000000233 | 444 |
| signed-out page, dead candidate, immediately after commit | pass | 48 | 0 | 0 | 99.90000000002328 | 146 |
| member page, dead candidate, immediately after commit | pass | 18 | 0 | 0 | 241.09999999997672 | 457 |
| Add-on API, dead candidate, immediately after commit | pass | 21 | 0 | 0 | 233.09999999997672 | 450 |
| health, dead candidate, immediately after commit | pass | 48 | 0 | 0 | 99.90000000002328 | 137 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 18 | 0 | 0 | 252.09999999997672 | 397 |
| signed-out page, dead candidate, after an acknowledged write | fail | 248 | 1 | 0 | 100 | 217 |
| member page, dead candidate, after an acknowledged write | pass | 82 | 0 | 0 | 269.5 | 994 |
| Add-on API, dead candidate, after an acknowledged write | pass | 97 | 0 | 0 | 241.5 | 589 |
| health, dead candidate, after an acknowledged write | pass | 249 | 0 | 0 | 99.90000000002328 | 159 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 87 | 0 | 0 | 265.19999999995343 | 689 |

</details>

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back</summary>

| case | fault ms | landed | commit ms | refused | detected | routed back ms | confirmed | gate | denied |
|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 28 | before validation |  | health unhealthy |  |  |  |   | 404 |
| slow candidate, between validation and commit | 137 | between validation and commit |  | health unhealthy |  |  |  |   | 404 |
| slow candidate, during commit | 320 | during commit | 208–420 |  | gave no answer within 300 ms +505 | 1697–2414 | true | 200 contributor | 404 |
| slow candidate, immediately after commit | 1792 | after commit | 1057–1226 |  | gave no answer within 300 ms +435 | 3073–3735 | true | 200 contributor | 404 |
| slow candidate, after an acknowledged write | 12946 | after commit | 1032–1179 |  | gave no answer within 300 ms +449 | 14264–14996 | true | 200 contributor | 404 |
| unready candidate, before routing | 12 | before validation |  | no answer from the gateway within 2 s |  |  |  |   | 404 |
| unready candidate, between validation and commit | 272 | between validation and commit |  | no answer from the gateway within 2 s |  |  |  |   | 404 |
| unready candidate, during commit | 481 | during commit | 389–591 |  | stopped +848 | 1331–1976 | true | 200 contributor | 404 |
| unready candidate, immediately after commit | 581 | after commit | 387–564 |  | stopped +895 | 1489–2263 | true | 200 contributor | 404 |
| unready candidate, after an acknowledged write | 11521 | after commit | 331–483 |  | stopped +837 | 12363–13025 | true | 200 contributor | 404 |
| mismatched candidate, before routing | 9 | before validation |  | served another build |  |  |  |   | 404 |
| mismatched candidate, between validation and commit | 292 | between validation and commit |  | the name names another container; its address moved |  |  |  |   | 404 |
| mismatched candidate, during commit | 330 | during commit | 242–412 |  | its name names another container +206 | 1317–1976 | true | 200 contributor | 404 |
| mismatched candidate, immediately after commit | 487 | after commit | 335–478 |  | its name names another container +100 | 1472–2133 | true | 200 contributor | 404 |
| mismatched candidate, after an acknowledged write | 11741 | after commit | 424–661 |  | its name names another container +118 | 12679–13351 | true | 200 contributor | 404 |
| dead candidate, before routing | 818 | before validation |  | not running |  |  |  |   | 404 |
| dead candidate, between validation and commit | 987 | between validation and commit |  | not running; its address moved |  |  |  |   | 404 |
| dead candidate, during commit | 1159 | during commit | 335–1248 |  | stopped +173 | 1337–2024 | true | 200 contributor | 404 |
| dead candidate, immediately after commit | 1336 | after commit | 361–549 |  | stopped +82 | 1421–2075 | true | 200 contributor | 404 |
| dead candidate, after an acknowledged write | 12296 | after commit | 433–608 |  | stopped +76 | 12382–13071 | true | 200 contributor | 404 |

</details>



## Usable-content timings per journey (probe answers, ms)

| journey | window | samples | errors | closed | answer p50 ms | p95 ms | max ms | cadence p50 ms |
|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 274 | 0 | 0 | 48 | 124 | 264 | 100 |
| signed-out page | warm-up, switch, owners and rollback | 1985 | 0 | 0 | 33 | 83 | 188 | 100 |
| signed-out page | unready candidate and broken pin | 109 | 0 | 0 | 23 | 51 | 83 | 100 |
| signed-out page | failure matrix (20 cases) | 3400 | 2 | 1 | 27 | 67 | 730 | 100 |
| member page | baseline (A alone, no update) | 73 | 0 | 0 | 368 | 566 | 756 | 369 |
| member page | warm-up, switch, owners and rollback | 596 | 0 | 0 | 319 | 503 | 846 | 319 |
| member page | unready candidate and broken pin | 44 | 0 | 0 | 251 | 293 | 324 | 251 |
| member page | failure matrix (20 cases) | 1214 | 0 | 0 | 259 | 436 | 1722 | 259 |
| Add-on API | baseline (A alone, no update) | 79 | 0 | 0 | 345 | 567 | 712 | 347 |
| Add-on API | warm-up, switch, owners and rollback | 673 | 0 | 0 | 281 | 456 | 813 | 282 |
| Add-on API | unready candidate and broken pin | 47 | 0 | 0 | 224 | 297 | 332 | 224 |
| Add-on API | failure matrix (20 cases) | 1364 | 0 | 0 | 235 | 376 | 936 | 235 |
| health | baseline (A alone, no update) | 280 | 0 | 0 | 34 | 93 | 218 | 100 |
| health | warm-up, switch, owners and rollback | 1991 | 0 | 0 | 25 | 66 | 226 | 100 |
| health | unready candidate and broken pin | 108 | 0 | 0 | 16 | 48 | 68 | 100 |
| health | failure matrix (20 cases) | 3427 | 0 | 0 | 19 | 54 | 250 | 100 |
| Plan board through the gate | baseline (A alone, no update) | 73 | 0 | 0 | 386 | 579 | 759 | 387 |
| Plan board through the gate | warm-up, switch, owners and rollback | 596 | 0 | 0 | 319 | 508 | 814 | 319 |
| Plan board through the gate | unready candidate and broken pin | 43 | 0 | 0 | 242 | 316 | 329 | 242 |
| Plan board through the gate | failure matrix (20 cases) | 1226 | 1 | 0 | 261 | 426 | 963 | 261 |


## Writes across a failure after the candidate acknowledged one

Each case: four writes whose answers were cut off before any byte was read, each seen stored before it was sent again with its key; a
comment sent twice at once under one key; a comment answered at a few bytes a second through the failure; and an Agent's
Turn sent again with its send key. Each is read back from the install's own rows.

| case | B-acknowledged theme | first attempts (answer lost) | seen stored before retry | retries answered | effects read back (count each) |
|---|---|---|---|---|---|
| slow candidate, after an acknowledged write | B saved, then its own | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn True | comment 201, twice [201, 201], description 409 (already saved), move 200, Turn 200 again, late 201 | a comment whose answer was lost: 1; a comment sent twice at once under one key: 1; a comment answered late: 1; a description whose answer was lost: 1; a move whose answer was lost: 1; Agent event: 1 |
| unready candidate, after an acknowledged write | B saved, then its own | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn True | comment 201, twice [201, 201], description 409 (already saved), move 200, Turn 200 again, late 201 | a comment whose answer was lost: 1; a comment sent twice at once under one key: 1; a comment answered late: 1; a description whose answer was lost: 1; a move whose answer was lost: 1; Agent event: 1 |
| mismatched candidate, after an acknowledged write | B saved, then its own | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn True | comment 201, twice [201, 201], description 409 (already saved), move 200, Turn 200 again, late 201 | a comment whose answer was lost: 1; a comment sent twice at once under one key: 1; a comment answered late: 1; a description whose answer was lost: 1; a move whose answer was lost: 1; Agent event: 1 |
| dead candidate, after an acknowledged write | B saved, then its own | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn True | comment 201, twice [201, 201], description 409 (already saved), move 200, Turn 200 again, late 201 | a comment whose answer was lost: 1; a comment sent twice at once under one key: 1; a comment answered late: 1; a description whose answer was lost: 1; a move whose answer was lost: 1; Agent event: 1 |

