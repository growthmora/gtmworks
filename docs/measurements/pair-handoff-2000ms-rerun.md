# Isolated pair handoff, rerun at a 2000 ms wait limit (#3652)

**Verdict of the evidence: NO-GO.** On revision `35958a48` (`main` `4aa692e1` with this ticket's commits), `./ci.sh install
pair-handoff` ran to its end with no run error, caught all 84 expected fixtures (the 82 of the earlier runs and both
placement controls), and judged **288 pass, 1 fail, 2 inconclusive**. `pair-handoff-evidence.json` is kept compacted in
[`pair-handoff-2000ms-rerun/evidence-35958a48.json`](pair-handoff-2000ms-rerun/evidence-35958a48.json). The run's Actions
run is 50948002707, artifact `install-lane`. This is evidence for CAIO, not acceptance; #3498 stays on HOLD and
#3503–#3506 stay held.

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-2000ms-rerun/evidence-35958a48.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-2000ms-rerun/evidence-35958a48.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-2000ms-rerun/evidence-35958a48.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

## What this rerun changed in the proof

- **Wait limit.** The blind limit is 2000 ms wherever it is set, judged or documented (`PAIR_BLIND_LIMIT_MS` default in
  `scripts/check-install-pair-handoff.mjs`; the current-limit fixtures in `tests/pair-handoff-verdict.test.mjs` and
  `tests/pair-handoff-report.test.mjs` move a constructed 1000 ms+ wait past 2000 ms). Seed 3502, the 100 ms cadence, the
  150 s Turn hold and the 700 ms baseline gate are unchanged.
- **Placement.** Without a second host, placement is recorded as `same host` (`evidence.placement.where`) and is judged
  apart from the run's verdict (`separateClaims`), so it does not block GO; every other inconclusive verdict still does.
- **Harness setup found by the attempts.** The Settings search draft used by the old-tab draft check and its lost-draft
  fixture is now set through the controlled input's own event after React hydration, so the check measures the draft and
  the fixture reliably catches a reload. No product or routing behavior changed.

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine, with synthetic people,
  the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No outside delivery, production
  access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 21 in flight per journey; blind limit 2000 ms; baseline
  limit 700 ms; Turn hold 150 s. Times are on the run's monotonic clock in ms.
- **Revision:** tested source `35958a483d2fb9a79a33ec48c9140064efff3d42`, `main` `4aa692e1`.
- **Placement:** `same host` (mode `local`; both sides' boot id `5cba67dc-c95b-49f3-8091-818d1822ca50`, 4 CPUs).
- **Identities, read from what ran:**
  - A (the owner): `sha256:59ed7eeeb8f2929458721bc9acc3c6f7f1e7906aed5be94068f0c313174249f2`, build identity
    `g8fbc92b08447890a41e26761`, 37 Server Actions, 213 static files.
  - B (the page candidate): `sha256:1f73068ec7207f931146a75f1f2bc1cb341be6a7eeff97ef725aeb918a784b3b`, identity
    `g581f7eccd34b3e931b3eeaf9`, 0/37 action ids shared with A, 19 of A's static files missing in B.
  - The repeat build of A: identity `g0c03950bfbece8b507d6a4fe`.
  - The Plan board Add-on (pinned, unchanged): `sha256:8522a529e4d9a33053cc5f0a9483d8c44b042de7943c56fc95d7a8b05f8640d1`,
    version 0.10.0.
  - The Engine, the published pinned release, unchanged:
    `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`;
    the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## What failed (observed)

- **Continuity — 13 requests over 2000 ms, not one:** all are in `member page, slow candidate, after an acknowledged
  write`; the grader prints only the longest per window. Four were answered by B at **2007–2077 ms**, about 4 s before the
  fault; nine were answered by A at **2049–2645 ms**. The 2645 ms request spent 1975 ms on the candidate and then 662 ms
  on A. The same window failed at 2812 ms in run 50920367731 and 2642 ms in run 50941246381, so it repeats. All other
  continuity windows passed; no request failed, no connection closed, and no write was lost, duplicated or answered by a
  mixed pair. The verdict stays **NO-GO**.

## What could not be established (inconclusive), and why

- **Coherent pairs — a harness fault:** `homeTab.reload({waitUntil:'networkidle'})` timed out after 30 s, so the
  document status was recorded as null and the visit was inconclusive. The refresh itself looked sound: generation B,
  46 files, all with the right bytes, none failed. The follow-up takes the document's status from its own response and
  waits for `load` instead of `networkidle`; the verdict of this run stays **NO-GO**.
- **Placement:** same host, judged apart and not part of the run's verdict.

## Earlier attempts on this ticket, kept separate

- **`9c20bb72`**, Actions run 50920367731: NO-GO, 281 pass, 7 fail, 3 inconclusive; six waits of 2161–3009 ms, one tab
  draft lost, and the lost-draft fixture inconclusive after the draft was not set.
- **`618e78ff`**, Actions run 50928165302: NO-GO, 287 pass, 1 fail, 3 inconclusive; the tab draft still was not set by a
  fill before hydration.
- **`1447c25e`**, Actions run 50934798445: NO-GO, 288 pass, 1 fail, 2 inconclusive; the controlled draft field ignored a
  direct `fill()`.
- **`8c91be41`**, Actions run 50941246381: NO-GO, 283 pass, 5 fail, 3 inconclusive; the draft field was not clickable in
  the admin tab, and four boundary waits exceeded 2000 ms (2121–2642 ms).

---

**Judged again: NO-GO**, 288 pass, 1 fail, 2 inconclusive.

## Where the browser and probes ran (#3755)

- **Placement:** same host

## Matrix by invariant

<details><summary><b>fail (1)</b></summary>

- continuity: member page, slow candidate, after an acknowledged write: a request waited 2645 ms for its answer, over 2000 ms

</details>

<details><summary><b>inconclusive (2)</b></summary>

- coherent pairs: probes, new tab and voluntary refresh: 1 browser visits were not observed whole (document status, files and their bytes, failures, execution)
- placement: the browser and probes on another host than the install: the browser and probes ran on the same host as the install (one kernel): no separation is shown

</details>

<details><summary>pass (288)</summary>

- the run reached its end: the run reached its end
- placement control: the browser and probes on the install's own host: held back: the browser and probes ran on the same host as the install (one kernel): no separation is shown
- placement control: the browser and probes on a host not identified: held back: the driver's host was not identified: no separation is shown
- candidate start-up: first start, before traffic and while warming: no start-up effect in 58 samples; 4 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 116 samples; 9 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 58 samples; 37 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 540 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 224 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3543 ms for its answer, over 2000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 226 ms under the probes (at most 700 ms), 150 samples
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 649 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 233 ms
- broken fixture: service gap (member page): caught: a request waited 3690 ms for its answer, over 2000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 295 ms under the probes (at most 700 ms), 151 samples
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 459 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 306 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3745 ms for its answer, over 2000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 325 ms under the probes (at most 700 ms), 150 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 363 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 159 ms
- broken fixture: service gap (health): caught: a request waited 3334 ms for its answer, over 2000 ms
- baseline: health, A alone under the probes: A alone answered every request within 189 ms under the probes (at most 700 ms), 150 samples
- continuity: Plan board through the gate, warm-up to recovery: no error, no closed connection, longest blind interval 606 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 249 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3851 ms for its answer, over 2000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 412 ms under the probes (at most 700 ms), 151 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 19817 bytes, not A's whole 39635
- old tab: lazily loaded files of its own build: 213 files each their build's own bytes, and its deferred module ran
- old tab: API after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after rollback: 1 effects each read back exactly once
- old tab: no forced navigation after its Server Action: the tab kept its document
- old tab: no forced navigation on an in-app move after the switch: the tab kept its document
- old tab: draft kept across the switch, its Server Action and rollback: the tab kept its document
- old tab: every request served by the build that drew it, its API by the owner: 5 deliveries each reached their one owner, once
- candidate-era tab after rollback: files, RSC read and Server Action on its own build: 22 effects each read back exactly once
- candidate-era tab after rollback: its files are its build's own bytes: 19 files each their build's own bytes, and its deferred module ran
- candidate-era tab after rollback: no forced navigation: the tab kept its document
- fail closed: an unknown identity and a retired build are refused: 4 requests refused, none answered by another build
- no Server Action key exposed: client files, pages, image metadata, logs and evidence: 10 places read, none holds the key
- broken fixture: old tab routed to the other build, its files: caught: 19 of 19 files were not their build's own bytes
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 127 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 144 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 176 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 122 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 164 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 147 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 174 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 202 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 146 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 306 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 596 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 515 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 705 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 516 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 968 ms
- failure: slow candidate, during commit: routing: routed back to verified A 382 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 733 ms
- continuity: member page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 969 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 480 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 692 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 1030 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 381 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 762 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 1435 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 1350 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 896 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 400 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 192 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 206 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 244 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 175 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 246 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 198 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 202 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 272 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 194 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 243 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 282 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 686 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 314 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 377 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 401 ms
- failure: unready candidate, during commit: routing: routed back to verified A 246 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 268 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 332 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 391 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 278 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 365 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 122 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 391 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 378 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 379 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 347 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 492 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 88 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 139 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 153 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 178 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 134 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 146 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 344 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 357 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 339 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 286 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 552 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 250 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 511 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 306 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 244 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 430 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 103 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 209 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 218 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 244 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 217 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 263 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 96 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 459 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 373 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 375 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 348 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 502 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 117 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 169 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 208 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 230 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 153 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 226 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 155 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 204 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 205 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 140 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 249 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 365 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 540 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 285 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 431 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 378 ms
- failure: dead candidate, during commit: routing: routed back to verified A 114 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 470 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 230 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 277 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 219 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 199 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 270 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 120 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 444 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 620 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 479 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 379 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 455 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 132 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 42 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 17 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 21 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 18 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 15 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 20 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 397 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 2687 | 0 | 0 | 100 | 540 | 1537 |
| signed-out page, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 224 | 158 |
| member page, warm-up to recovery | pass | 2688 | 0 | 0 | 100 | 649 | 1769 |
| member page, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 233 | 207 |
| Add-on API, warm-up to recovery | pass | 2689 | 0 | 0 | 100 | 459 | 1754 |
| Add-on API, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 306 | 271 |
| health, warm-up to recovery | pass | 2687 | 0 | 0 | 100 | 363 | 1470 |
| health, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 159 | 119 |
| Plan board through the gate, warm-up to recovery | pass | 2690 | 0 | 0 | 100 | 606 | 1913 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 110 | 0 | 0 | 100 | 249 | 303 |
| signed-out page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 127 | 57 |
| member page, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 144 | 124 |
| Add-on API, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 176 | 143 |
| health, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 122 | 62 |
| Plan board through the gate, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 164 | 181 |
| signed-out page, slow candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 147 | 111 |
| member page, slow candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 174 | 182 |
| Add-on API, slow candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 202 | 238 |
| health, slow candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 146 | 103 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 306 | 298 |
| signed-out page, slow candidate, during commit | pass | 56 | 0 | 0 | 100 | 596 | 711 |
| member page, slow candidate, during commit | pass | 56 | 0 | 0 | 100 | 515 | 788 |
| Add-on API, slow candidate, during commit | pass | 56 | 0 | 0 | 100 | 705 | 795 |
| health, slow candidate, during commit | pass | 56 | 0 | 0 | 100 | 516 | 502 |
| Plan board through the gate, slow candidate, during commit | pass | 57 | 0 | 0 | 100 | 968 | 955 |
| signed-out page, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 733 | 795 |
| member page, slow candidate, immediately after commit | pass | 65 | 0 | 0 | 100 | 969 | 965 |
| Add-on API, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 480 | 802 |
| health, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 692 | 596 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 66 | 0 | 0 | 100 | 1030 | 983 |
| signed-out page, slow candidate, after an acknowledged write | pass | 239 | 0 | 0 | 100 | 762 | 1901 |
| member page, slow candidate, after an acknowledged write | fail | 233 | 0 | 0 | 100 | 1182 | 2645 |
| Add-on API, slow candidate, after an acknowledged write | pass | 239 | 0 | 0 | 100 | 1435 | 1372 |
| health, slow candidate, after an acknowledged write | pass | 237 | 0 | 0 | 100 | 1350 | 1266 |
| Plan board through the gate, slow candidate, after an acknowledged write | pass | 238 | 0 | 0 | 100 | 896 | 1454 |
| signed-out page, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 192 | 156 |
| member page, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 206 | 224 |
| Add-on API, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 244 | 262 |
| health, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 175 | 143 |
| Plan board through the gate, unready candidate, before routing | pass | 26 | 0 | 0 | 100 | 246 | 328 |
| signed-out page, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 198 | 147 |
| member page, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 202 | 218 |
| Add-on API, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 272 | 250 |
| health, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 194 | 125 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 243 | 311 |
| signed-out page, unready candidate, during commit | pass | 49 | 0 | 0 | 100 | 282 | 497 |
| member page, unready candidate, during commit | pass | 49 | 0 | 0 | 100 | 686 | 673 |
| Add-on API, unready candidate, during commit | pass | 49 | 0 | 0 | 100 | 314 | 719 |
| health, unready candidate, during commit | pass | 49 | 0 | 0 | 100 | 377 | 477 |
| Plan board through the gate, unready candidate, during commit | pass | 49 | 0 | 0 | 100 | 401 | 827 |
| signed-out page, unready candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 268 | 397 |
| member page, unready candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 332 | 534 |
| Add-on API, unready candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 391 | 629 |
| health, unready candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 278 | 351 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 365 | 738 |
| signed-out page, unready candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 391 | 489 |
| member page, unready candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 378 | 996 |
| Add-on API, unready candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 379 | 692 |
| health, unready candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 347 | 456 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 492 | 788 |
| signed-out page, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 139 | 86 |
| member page, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 153 | 138 |
| Add-on API, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 178 | 143 |
| health, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 134 | 79 |
| Plan board through the gate, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 146 | 182 |
| signed-out page, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 344 | 277 |
| member page, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 357 | 404 |
| Add-on API, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 339 | 474 |
| health, mismatched candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 286 | 237 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 552 | 597 |
| signed-out page, mismatched candidate, during commit | pass | 43 | 0 | 0 | 100 | 250 | 267 |
| member page, mismatched candidate, during commit | pass | 44 | 0 | 0 | 100 | 511 | 520 |
| Add-on API, mismatched candidate, during commit | pass | 43 | 0 | 0 | 100 | 306 | 551 |
| health, mismatched candidate, during commit | pass | 43 | 0 | 0 | 100 | 244 | 261 |
| Plan board through the gate, mismatched candidate, during commit | pass | 44 | 0 | 0 | 100 | 430 | 660 |
| signed-out page, mismatched candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 209 | 208 |
| member page, mismatched candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 218 | 326 |
| Add-on API, mismatched candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 244 | 392 |
| health, mismatched candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 217 | 199 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 263 | 452 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 459 | 768 |
| member page, mismatched candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 373 | 1318 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 375 | 567 |
| health, mismatched candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 348 | 344 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 206 | 0 | 0 | 100 | 502 | 684 |
| signed-out page, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 169 | 132 |
| member page, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 208 | 233 |
| Add-on API, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 230 | 250 |
| health, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 153 | 118 |
| Plan board through the gate, dead candidate, before routing | pass | 31 | 0 | 0 | 100 | 226 | 324 |
| signed-out page, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 155 | 86 |
| member page, dead candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 204 | 166 |
| Add-on API, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 205 | 186 |
| health, dead candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 140 | 77 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 249 | 207 |
| signed-out page, dead candidate, during commit | pass | 60 | 0 | 0 | 100 | 365 | 557 |
| member page, dead candidate, during commit | pass | 60 | 0 | 0 | 100 | 540 | 685 |
| Add-on API, dead candidate, during commit | pass | 60 | 0 | 0 | 100 | 285 | 769 |
| health, dead candidate, during commit | pass | 60 | 0 | 0 | 100 | 431 | 543 |
| Plan board through the gate, dead candidate, during commit | pass | 59 | 0 | 0 | 100 | 378 | 881 |
| signed-out page, dead candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 230 | 489 |
| member page, dead candidate, immediately after commit | pass | 54 | 0 | 0 | 100 | 277 | 632 |
| Add-on API, dead candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 219 | 628 |
| health, dead candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 199 | 465 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 270 | 774 |
| signed-out page, dead candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 444 | 609 |
| member page, dead candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 620 | 1282 |
| Add-on API, dead candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 479 | 998 |
| health, dead candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 379 | 585 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 455 | 1116 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 150 | 226 | A alone answered every request within 226 ms under the probes (at most 700 ms), 150 samples |
| baseline: member page, A alone under the probes | pass | 151 | 295 | A alone answered every request within 295 ms under the probes (at most 700 ms), 151 samples |
| baseline: Add-on API, A alone under the probes | pass | 150 | 325 | A alone answered every request within 325 ms under the probes (at most 700 ms), 150 samples |
| baseline: health, A alone under the probes | pass | 150 | 189 | A alone answered every request within 189 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 151 | 412 | A alone answered every request within 412 ms under the probes (at most 700 ms), 151 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 17 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 21 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 18 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 15 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000006985 ms), up to 20 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 397 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 24 | before validation |  |  |  |  |  | 404 |  |  | 124 (200 A) |
| slow candidate, between validation and commit | 97 | between validation and commit |  |  |  |  |  | 404 |  |  | 182 (200 A) |
| slow candidate, during commit | 810 | during commit | 392–810 | gave no answer within 300 ms +382 | 1838–3090 | true | 200 contributor | 404 | fell back | fell back 20 | 788 (200 A) |
| slow candidate, immediately after commit | 1365 | after commit | 846–1048 | gave no answer within 300 ms +381 | 2522–3939 | true | 200 contributor | 404 | fell back | fell back 21 | 965 (200 A) |
| slow candidate, after an acknowledged write | 12330 | after commit | 873–1080 | gave no answer within 300 ms +400 | 13533–15815 | true | 200 contributor | 404 | fell back | fell back 20 | 2645 (200 A) |
| unready candidate, before routing | 12 | before validation |  |  |  |  |  | 404 |  |  | 224 (200 A) |
| unready candidate, between validation and commit | 116 | between validation and commit |  |  |  |  |  | 404 |  |  | 218 (200 A) |
| unready candidate, during commit | 550 | during commit | 154–550 | gave no answer within 300 ms +246 | 863–2401 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 12, outside the window 4 | 673 (200 B) |
| unready candidate, immediately after commit | 355 | after commit | 148–309 | gave no answer within 300 ms +122 | 999–2137 | true | 200 contributor | 404 | fell back | straight to A 17, fell back 4 | 534 (200 A) |
| unready candidate, after an acknowledged write | 9218 | after commit | 134–271 | gave no answer within 300 ms +88 | 9326–10949 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 2, straight to A 3, outside the window 14 | 996 (200 B) |
| mismatched candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 138 (200 A) |
| mismatched candidate, between validation and commit | 175 | between validation and commit |  |  |  |  |  | 404 |  |  | 404 (200 A) |
| mismatched candidate, during commit | 640 | during commit | 299–640 | its name names another container +103 | 765–1915 | true | 200 contributor | 404 |  |  | 520 (200 A) |
| mismatched candidate, immediately after commit | 345 | after commit | 164–332 | its name names another container +96 | 458–1500 | true | 200 contributor | 404 |  |  | 326 (200 A) |
| mismatched candidate, after an acknowledged write | 9347 | after commit | 126–297 | its name names another container +117 | 9488–11028 | true | 200 contributor | 404 |  |  | 1318 (200 B) |
| dead candidate, before routing | 774 | before validation |  |  |  |  |  | 404 |  |  | 233 (200 A) |
| dead candidate, between validation and commit | 659 | between validation and commit |  |  |  |  |  | 404 |  |  | 166 (200 A) |
| dead candidate, during commit | 1352 | during commit | 151–1352 | stopped +114 | 1467–3142 | true | 200 contributor | 404 | fell back | fell back 4, straight to A 35, outside the window 14 | 685 (200 A) |
| dead candidate, immediately after commit | 995 | after commit | 142–320 | stopped +120 | 1117–2738 | true | 200 contributor | 404 | fell back | straight to A 34, fell back 4, outside the window 14 | 632 (200 A) |
| dead candidate, after an acknowledged write | 10507 | after commit | 168–312 | stopped +132 | 10641–12442 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 36, outside the window 13 | 1282 (200 B) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 426 | 0 | 0 | 823 | 1940 | 2236 | 100 | 21 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 29 | 145 | 226 | 100 | 3 |
| signed-out page | warm-up, switch, owners and rollback | 2685 | 0 | 0 | 52 | 686 | 1537 | 100 | 16 |
| signed-out page | unready candidate and broken pin | 109 | 0 | 0 | 19 | 68 | 158 | 100 | 2 |
| signed-out page | failure matrix (20 cases) | 3623 | 0 | 0 | 45 | 513 | 1901 | 100 | 17 |
| member page | baseline (A alone, no update) | 424 | 0 | 0 | 972 | 2048 | 2464 | 100 | 21 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 65 | 244 | 295 | 100 | 3 |
| member page | warm-up, switch, owners and rollback | 2685 | 0 | 0 | 145 | 845 | 1769 | 100 | 18 |
| member page | unready candidate and broken pin | 109 | 0 | 0 | 53 | 126 | 207 | 100 | 3 |
| member page | failure matrix (20 cases) | 3617 | 0 | 0 | 90 | 741 | 2645 | 100 | 21 |
| Add-on API | baseline (A alone, no update) | 424 | 0 | 0 | 1058 | 2198 | 2483 | 100 | 21 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 66 | 260 | 325 | 100 | 4 |
| Add-on API | warm-up, switch, owners and rollback | 2685 | 0 | 0 | 134 | 899 | 1754 | 100 | 18 |
| Add-on API | unready candidate and broken pin | 109 | 0 | 0 | 54 | 149 | 271 | 100 | 3 |
| Add-on API | failure matrix (20 cases) | 3623 | 0 | 0 | 88 | 622 | 1372 | 100 | 14 |
| health | baseline (A alone, no update) | 426 | 0 | 0 | 766 | 1874 | 2184 | 100 | 21 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 29 | 125 | 189 | 100 | 2 |
| health | warm-up, switch, owners and rollback | 2685 | 0 | 0 | 51 | 633 | 1470 | 100 | 15 |
| health | unready candidate and broken pin | 109 | 0 | 0 | 19 | 62 | 119 | 100 | 2 |
| health | failure matrix (20 cases) | 3623 | 0 | 0 | 42 | 372 | 1266 | 100 | 13 |
| Plan board through the gate | baseline (A alone, no update) | 421 | 0 | 0 | 1191 | 2286 | 2620 | 100 | 21 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 76 | 326 | 412 | 100 | 5 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2685 | 0 | 0 | 171 | 1045 | 1913 | 100 | 20 |
| Plan board through the gate | unready candidate and broken pin | 109 | 0 | 0 | 57 | 188 | 303 | 100 | 4 |
| Plan board through the gate | failure matrix (20 cases) | 3623 | 0 | 0 | 119 | 740 | 1454 | 100 | 15 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 193 | 1582 | 174 | 1479 | 1479 |
| a comment through the Plan board gate | 28 | 28 | 0 | 309 | 1761 | 254 | 1203 | 1727 |
| a card description | 6 | 6 | 0 | 197 | 716 | 215 | 654 | 654 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 391 | 391 | 391 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 470 | 489 | 333 | 367 | 367 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 184 | 227 | 104 | 134 | 134 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 28477 | 200 | 1582 | 1 | 1479 |
| baseline | a comment through the Plan board gate | 30144 | 201 | 1281 | 1 | 1203 |
| baseline | a comment through the Plan board gate | 31425 | dropped, 201 | 1085 | 1 | 1115 |
| switch | a comment through the Plan board gate | 202751 | 201 | 1761 | 1 | 1727 |
| switch | a card description | 230077 | 200 | 197 | 1 | 163 |
| switch | a comment through the Plan board gate | 230274 | 201 | 251 | 1 | 172 |
| switch | a card move | 230655 | 200 | 194 | 1 | 136 |
| switch | a comment from the Plan board composer | 238518 | cut 201, whole |  | 1 | 391 |
| switch | a comment from the Plan board composer | 241373 | whole |  | 1 | 315 |
| failures | a comment through the Plan board gate | 380655 | 201 | 187 | 1 | 131 |
| failures | a comment through the Plan board gate | 392696 | 201 | 309 | 1 | 232 |
| failures | a comment through the Plan board gate | 405466 | 201 | 255 | 1 | 211 |
| failures | a comment through the Plan board gate | 422378 | 201 | 108 | 1 | 80 |
| failures | a comment through the Plan board gate | 445545 | lost, 201 | 76 | 1 | 182 |
| failures | a card description | 445545 | lost, 409 | 104 | 1 | 215 |
| failures | a card move | 445545 | lost, 200 | 193 | 1 | 155 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 449149 | 201 | 432 | 1 | 333 |
| failures | a comment through the Plan board gate | 450287 | 201 | 296 | 1 | 243 |
| failures | a comment sent twice at once under one key | 458625 | 201, 201 | 98 | 1 | 48 |
| failures | a comment through the Plan board gate | 472257 | 201 | 296 | 1 | 233 |
| failures | a comment through the Plan board gate | 485951 | 201 | 319 | 1 | 254 |
| failures | a comment through the Plan board gate | 499767 | 201 | 578 | 1 | 439 |
| failures | a comment through the Plan board gate | 514853 | 201 | 438 | 1 | 365 |
| failures | a comment through the Plan board gate | 535253 | lost, 201 | 67 | 1 | 219 |
| failures | a card description | 535253 | lost, 409 | 170 | 1 | 183 |
| failures | a card move | 535253 | lost, 200 | 105 | 1 | 174 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 538520 | 201 | 470 | 1 | 367 |
| failures | a comment through the Plan board gate | 538536 | 201 | 509 | 1 | 395 |
| failures | a comment sent twice at once under one key | 546759 | 201, 201 | 184 | 1 | 104 |
| failures | a comment through the Plan board gate | 560455 | 201 | 224 | 1 | 175 |
| failures | a comment through the Plan board gate | 566955 | 201 | 524 | 1 | 421 |
| failures | a comment through the Plan board gate | 575544 | 201 | 235 | 1 | 151 |
| failures | a comment through the Plan board gate | 590297 | 201 | 368 | 1 | 319 |
| failures | a comment through the Plan board gate | 609960 | lost, 201 | 64 | 1 | 285 |
| failures | a card description | 609960 | lost, 409 | 131 | 1 | 288 |
| failures | a card move | 609960 | lost, 200 | 73 | 1 | 255 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 613474 | 201 | 489 | 1 | 295 |
| failures | a comment through the Plan board gate | 613494 | 201 | 499 | 1 | 280 |
| failures | a comment sent twice at once under one key | 621775 | 201, 201 | 227 | 1 | 134 |
| failures | a comment through the Plan board gate | 636071 | 201 | 260 | 1 | 211 |
| failures | a comment through the Plan board gate | 649720 | 201 | 216 | 1 | 144 |
| failures | a comment through the Plan board gate | 663865 | 201 | 707 | 1 | 653 |
| failures | a comment through the Plan board gate | 681294 | 201 | 738 | 1 | 544 |
| failures | a comment through the Plan board gate | 702194 | lost, 201 | 80 | 1 | 188 |
| failures | a card description | 702194 | lost, 409 | 330 | 1 | 145 |
| failures | a card move | 702194 | lost, 200 | 450 | 1 | 200 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 705709 | 201 | 385 | 1 | 264 |
| failures | a comment through the Plan board gate | 706453 | 201 | 779 | 1 | 723 |
| failures | a comment sent twice at once under one key | 714717 | 201, 201 | 139 | 1 | 70 |
| broken fixtures | a card move | 765152 | 200 | 94 | 1 | 66 |
| broken fixtures | a card description | 775492 | 200 | 716 | 1 | 654 |

</details>

## Writes across a failure after the candidate acknowledged one

| case | first attempts (answer lost) | seen stored before retry | retries answered | effects read back (count each) |
|---|---|---|---|---|
| slow candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| unready candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| mismatched candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |
| dead candidate, after an acknowledged write | 4 (lost, lost, lost, lost) | comment 1, description 1, move 1, turn true | comment 201, twice [201,201], description 409 (already saved), move 200, turn 200 again, late 201 | a comment whose answer was lost, sent again with its key: 1; a comment sent twice at once under one key: 1; a comment answered late, through the failure: 1; a description whose answer was lost, sent again naming the text it opened: 1; a move whose answer was lost, sent again to the same place: 1 |

## Where the time goes: the host beside each failing window (#3755)

Each CPU is a share of one CPU, the mean over the window and its most in any one second in brackets; the busiest four. A loop is the most it held a request up, its p99 (ms) and how busy it was (0 to 1).

| window | failing journeys (longest wait ms) | busiest CPUs | A loop (most / p99 / busy) | probe thread loop |
|---|---|---|---|---|
| baseline (A alone, no update) | (none failed) | web 1.11 (1.43); adoring_wright 0.48 (1.1); gtmworks-engine-first 0.42 (1.44); db 0.31 (0.39) | 137 / 127 / 0.99 | 37 / 27 / 0.27 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.93 (1.15); adoring_wright 0.46 (0.49); db 0.31 (0.51); runner chromium 0.29 (0.32) | 59 / 28 / 0.78 | 26 / 15 / 0.17 |
| slow candidate, after an acknowledged write | member page 2645 | web 0.75 (1.12); adoring_wright 0.42 (0.88); db 0.35 (0.59); gtmworks-pair-candidate 0.35 (0.86) | 86 / 86 / 0.84 | 74 / 60 / 0.28 |

## The database's own account (#3755)

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.3 | 0.8 | 14.8 | 0.04 postgres 1× 190.5 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 2× 1.1 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 2× 0.7 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 2× 0.5 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p |
| the gate's start → the gate's end | 17.6 | 0.5 | 299.9 | 0.12 authenticated 174× 11.9 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 authenticated 723× 0.3 ms: WITH pgrst_source AS ( SELECT "public"."members"."role" FROM; 0.01 postgres 1× 215.3 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 authenticated 348× 0.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |
| after 5 s with nothing asked → the run's end, before the probes stop | 834.4 | 0.8 | 304.1 | 0.21 authenticated 8438× 20.4 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 35018× 0.5 ms: WITH pgrst_source AS ( SELECT "public"."members"."role" FROM; 0.02 authenticated 16816× 0.8 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 41825× 0.3 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |


