# Isolated pair handoff, final rerun at a 2000 ms wait limit (#3652)

**Verdict of the evidence: GO.** On revision `b761aa1eb9387f82de6d6924538996e32e13261f` (`main` with both #4021 and
#4023 merged and nothing changed for this run), `./ci.sh install pair-handoff` ran to its end with no run error, caught
all 84 expected fixtures, and judged **290 pass, 0 fail, 1 inconclusive**. The only inconclusive verdict is placement
(`same host`), which CAIO's GO condition judges apart and does not block. `pair-handoff-evidence.json` is kept compacted
in [`pair-handoff-final-rerun/evidence-b761aa1e.json`](pair-handoff-final-rerun/evidence-b761aa1e.json). The run's
Actions run is [50977874040](https://github.com/growthmora/gtmworks/actions/runs/50977874040), artifact `install-lane`.
This GO is for `b761aa1e`, which lacks the `GET //` guard, so the closing rerun follows. This is evidence for CAIO, not
acceptance; #3498 stays on HOLD and #3503–#3506 stay held.

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-final-rerun/evidence-b761aa1e.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-final-rerun/evidence-b761aa1e.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-final-rerun/evidence-b761aa1e.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine, with synthetic people,
  the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No outside delivery, production
  access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 21 in flight per journey (`ceil(blind limit / cadence) + 1`;
  at most 8 were in flight at once); blind limit 2000 ms; baseline limit 700 ms; Turn hold 150 s. Times are on the run's
  monotonic clock in ms.
- **Revision:** tested source `b761aa1eb9387f82de6d6924538996e32e13261f`, `main` `b761aa1e` (#4021 and #4023 merged).
- **Placement:** `same host` (mode `local`; both sides' boot id `63c6d2aa-a08c-4b1b-bb11-500ae4a831b0`, 4 CPUs, AMD
  EPYC 9V74).
- **Identities, read from what ran:**
  - A (the owner): `sha256:e88fb886f611705c76425d045ae4c4fea3ae741d5ab9ce183e40906f4d1b8506`, build identity
    `g99b19407377b0edd97ed7f6f`, 39 Server Actions, 213 static files.
  - B (the page candidate): `sha256:fd4f6d00ff6abc37447afaa21810c492607e9a5ffc88abc6573eba46d6017c3d`, identity
    `g7a045fa053ebdd59c879fe3d`, 0/39 action ids shared with A, 19 of A's static files missing in B.
  - The repeat build of A: identity `g3270a5c92c48ba1b9ba1f3ac`.
  - The Plan board Add-on (pinned, unchanged): `sha256:8b26e5d43bbfd219624557f18c1422a66e4ef41dec859846353972802242f53c`,
    version 0.10.0.
  - The Engine, the published pinned release, unchanged:
    `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`;
    the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## What the evidence shows

- **No failures:** every continuity window passed (no failed answer, no closed connection, no wait over 2000 ms and no
  blind interval over 2000 ms), and every one of the 290 passing verdicts held with the same grader.
- **The baseline gate is clean:** A alone under the same probes answered every request within **61–143 ms** on all five
  journeys (each at most the 700 ms limit), 150–151 samples each. The dirty-baseline broken fixture was caught at 900 ms.
- **Cadence:** every journey probed every 100 ms or closer in all 23 windows (the slowest median gap 100.3 ms, within the
  1.5× slack), with up to 8 requests in flight at once. The thinned member-page broken fixture was caught at 398 ms.
- **Coherent pairs:** 4548 visits each served one coherent, allowed pair; both browser visits were observed whole,
  including the voluntary refresh during the overlap (`generation B, 46 files, document 200`). The mixed-pair broken
  fixture was caught.
- **Failover witness:** all 9 marked failover cases fell back and were witnessed (slow, unready and dead candidates
  during commit, immediately after commit and after an acknowledged write). The no-failover broken fixture was caught.
- **Trigger to save:** all 51 writes were saved once, none lost or duplicated; the per-journey trigger-to-answer and
  trigger-to-save p50/p95/max are in the tables below. The write-timed-by-another-write broken fixture was caught.
- **Fixtures:** all **84** expected broken fixtures recorded and caught.
- **Placement (allowed inconclusive):** the browser and probes ran on the same host as the install, judged apart by
  `separateClaims` and not part of the run's GO verdict.

## Earlier attempts on this ticket, kept separate

- **`35958a48`** and the attempts before it: NO-GO, reported in
  [`pair-handoff-2000ms-rerun.md`](pair-handoff-2000ms-rerun.md) (with its own evidence) and
  [`pair-handoff-3755.md`](pair-handoff-3755.md).
- **`2332473e`**, Actions run 50967324573: NO-GO on one wait (2056 ms), coherent pairs passed with the voluntary-refresh
  fix; posted on #3652 and kept separate from this run.
- **#3527's integrated replay** (`662c179`): NO-GO, kept in [`pair-handoff-replay.md`](pair-handoff-replay.md).

---

**Judged again: GO**, 290 pass, 0 fail, 1 inconclusive.

## Where the browser and probes ran (#3755)

- **Placement:** same host

## Matrix by invariant

<details><summary><b>fail (0)</b></summary>

- none

</details>

<details><summary><b>inconclusive (1)</b></summary>

- placement: the browser and probes on another host than the install: the browser and probes ran on the same host as the install (one kernel): no separation is shown

</details>

<details><summary>pass (290)</summary>

- the run reached its end: the run reached its end
- placement control: the browser and probes on the install's own host: held back: the browser and probes ran on the same host as the install (one kernel): no separation is shown
- placement control: the browser and probes on a host not identified: held back: the driver's host was not identified: no separation is shown
- candidate start-up: first start, before traffic and while warming: no start-up effect in 69 samples; 5 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 136 samples; 8 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 59 samples; 35 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 389 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 146 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3073 ms for its answer, over 2000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 61 ms under the probes (at most 700 ms), 150 samples
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 402 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 162 ms
- broken fixture: service gap (member page): caught: a request waited 3248 ms for its answer, over 2000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 114 ms under the probes (at most 700 ms), 150 samples
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 544 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 154 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3204 ms for its answer, over 2000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 126 ms under the probes (at most 700 ms), 150 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 258 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 137 ms
- broken fixture: service gap (health): caught: a request waited 3062 ms for its answer, over 2000 ms
- baseline: health, A alone under the probes: A alone answered every request within 65 ms under the probes (at most 700 ms), 150 samples
- continuity: Plan board through the gate, warm-up to recovery: no error, no closed connection, longest blind interval 592 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 176 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3410 ms for its answer, over 2000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 143 ms under the probes (at most 700 ms), 151 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- coherent pairs: probes, new tab and voluntary refresh: 4548 visits each served one coherent, allowed pair
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 19839 bytes, not A's whole 39679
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 117 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 130 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 128 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 119 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 173 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 185 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 202 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 222 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 171 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 200 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 598 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 779 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 536 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 422 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 578 ms
- failure: slow candidate, during commit: routing: routed back to verified A 365 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 629 ms
- continuity: member page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 736 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 657 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 499 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 758 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 367 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 997 ms
- continuity: member page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 765 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 732 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 686 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 540 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 366 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 147 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 175 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 198 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 145 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 289 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 127 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 172 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 145 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 144 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 221 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 291 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 363 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 259 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 276 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 424 ms
- failure: unready candidate, during commit: routing: routed back to verified A 109 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 241 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 251 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 273 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 193 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 400 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 85 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 260 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 248 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 432 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 215 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 485 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 103 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 183 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 172 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 189 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 162 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 183 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 126 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 210 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 229 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 136 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 247 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 443 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 454 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 211 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 147 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 257 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 123 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 161 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 216 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 175 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 146 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 207 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 67 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 251 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 295 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 230 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 221 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 321 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 187 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 154 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 264 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 225 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 166 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 209 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 363 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 275 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 426 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 322 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 371 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 174 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 216 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 191 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 194 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 291 ms
- failure: dead candidate, during commit: routing: routed back to verified A 85 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 260 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 177 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 174 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 209 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 173 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 226 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 76 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 383 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 479 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 346 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 288 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 321 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 102 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 37 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 8 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 8 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 8 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 7 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 8 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 398 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 2272 | 0 | 0 | 100 | 389 | 404 |
| signed-out page, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 146 | 53 |
| member page, warm-up to recovery | pass | 2273 | 0 | 0 | 100 | 402 | 647 |
| member page, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 162 | 92 |
| Add-on API, warm-up to recovery | pass | 2272 | 0 | 0 | 100 | 544 | 581 |
| Add-on API, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 154 | 85 |
| health, warm-up to recovery | pass | 2272 | 0 | 0 | 100 | 258 | 319 |
| health, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 137 | 46 |
| Plan board through the gate, warm-up to recovery | pass | 2273 | 0 | 0 | 100 | 592 | 699 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 107 | 0 | 0 | 100 | 176 | 120 |
| signed-out page, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 117 | 75 |
| member page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 130 | 108 |
| Add-on API, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 128 | 116 |
| health, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 119 | 73 |
| Plan board through the gate, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 173 | 122 |
| signed-out page, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 185 | 94 |
| member page, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 202 | 159 |
| Add-on API, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 222 | 158 |
| health, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 171 | 88 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 200 | 158 |
| signed-out page, slow candidate, during commit | pass | 40 | 0 | 0 | 100 | 598 | 521 |
| member page, slow candidate, during commit | pass | 41 | 0 | 0 | 100 | 779 | 710 |
| Add-on API, slow candidate, during commit | pass | 41 | 0 | 0 | 100 | 536 | 524 |
| health, slow candidate, during commit | pass | 40 | 0 | 0 | 100 | 422 | 333 |
| Plan board through the gate, slow candidate, during commit | pass | 40 | 0 | 0 | 100 | 578 | 583 |
| signed-out page, slow candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 629 | 616 |
| member page, slow candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 736 | 729 |
| Add-on API, slow candidate, immediately after commit | pass | 54 | 0 | 0 | 100 | 657 | 577 |
| health, slow candidate, immediately after commit | pass | 53 | 0 | 0 | 100 | 499 | 405 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 54 | 0 | 0 | 100 | 758 | 686 |
| signed-out page, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 997 | 938 |
| member page, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 765 | 847 |
| Add-on API, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 732 | 722 |
| health, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 686 | 607 |
| Plan board through the gate, slow candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 540 | 786 |
| signed-out page, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 147 | 96 |
| member page, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 175 | 167 |
| Add-on API, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 198 | 176 |
| health, unready candidate, before routing | pass | 25 | 0 | 0 | 100 | 145 | 99 |
| Plan board through the gate, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 289 | 269 |
| signed-out page, unready candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 127 | 72 |
| member page, unready candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 172 | 118 |
| Add-on API, unready candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 145 | 127 |
| health, unready candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 144 | 58 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 221 | 159 |
| signed-out page, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 291 | 296 |
| member page, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 363 | 409 |
| Add-on API, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 259 | 410 |
| health, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 276 | 254 |
| Plan board through the gate, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 424 | 549 |
| signed-out page, unready candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 241 | 222 |
| member page, unready candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 251 | 324 |
| Add-on API, unready candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 273 | 354 |
| health, unready candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 193 | 191 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 400 | 443 |
| signed-out page, unready candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 260 | 324 |
| member page, unready candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 248 | 458 |
| Add-on API, unready candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 432 | 493 |
| health, unready candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 215 | 251 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 485 | 585 |
| signed-out page, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 183 | 154 |
| member page, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 172 | 171 |
| Add-on API, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 189 | 185 |
| health, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 162 | 114 |
| Plan board through the gate, mismatched candidate, before routing | pass | 24 | 0 | 0 | 100 | 183 | 219 |
| signed-out page, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 126 | 43 |
| member page, mismatched candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 210 | 149 |
| Add-on API, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 229 | 153 |
| health, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 136 | 51 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 247 | 177 |
| signed-out page, mismatched candidate, during commit | pass | 38 | 0 | 0 | 100 | 443 | 376 |
| member page, mismatched candidate, during commit | pass | 38 | 0 | 0 | 100 | 454 | 458 |
| Add-on API, mismatched candidate, during commit | pass | 38 | 0 | 0 | 100 | 211 | 323 |
| health, mismatched candidate, during commit | pass | 38 | 0 | 0 | 100 | 147 | 183 |
| Plan board through the gate, mismatched candidate, during commit | pass | 38 | 0 | 0 | 100 | 257 | 430 |
| signed-out page, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 161 | 95 |
| member page, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 216 | 164 |
| Add-on API, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 175 | 175 |
| health, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 146 | 72 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 32 | 0 | 0 | 100 | 207 | 253 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 251 | 307 |
| member page, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 295 | 478 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 230 | 276 |
| health, mismatched candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 221 | 177 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 321 | 395 |
| signed-out page, dead candidate, before routing | pass | 26 | 0 | 0 | 100 | 154 | 64 |
| member page, dead candidate, before routing | pass | 26 | 0 | 0 | 100 | 264 | 207 |
| Add-on API, dead candidate, before routing | pass | 27 | 0 | 0 | 100 | 225 | 183 |
| health, dead candidate, before routing | pass | 26 | 0 | 0 | 100 | 166 | 75 |
| Plan board through the gate, dead candidate, before routing | pass | 26 | 0 | 0 | 100 | 209 | 172 |
| signed-out page, dead candidate, between validation and commit | pass | 32 | 0 | 0 | 100 | 363 | 325 |
| member page, dead candidate, between validation and commit | pass | 32 | 0 | 0 | 100 | 275 | 406 |
| Add-on API, dead candidate, between validation and commit | pass | 32 | 0 | 0 | 100 | 426 | 433 |
| health, dead candidate, between validation and commit | pass | 32 | 0 | 0 | 100 | 322 | 266 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 33 | 0 | 0 | 100 | 371 | 503 |
| signed-out page, dead candidate, during commit | pass | 36 | 0 | 0 | 100 | 174 | 134 |
| member page, dead candidate, during commit | pass | 37 | 0 | 0 | 100 | 216 | 185 |
| Add-on API, dead candidate, during commit | pass | 36 | 0 | 0 | 100 | 191 | 221 |
| health, dead candidate, during commit | pass | 36 | 0 | 0 | 100 | 194 | 123 |
| Plan board through the gate, dead candidate, during commit | pass | 36 | 0 | 0 | 100 | 291 | 264 |
| signed-out page, dead candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 177 | 132 |
| member page, dead candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 174 | 240 |
| Add-on API, dead candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 209 | 212 |
| health, dead candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 173 | 126 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 226 | 335 |
| signed-out page, dead candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 383 | 438 |
| member page, dead candidate, after an acknowledged write | pass | 200 | 0 | 0 | 100 | 479 | 758 |
| Add-on API, dead candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 346 | 518 |
| health, dead candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 288 | 367 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 321 | 570 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 150 | 61 | A alone answered every request within 61 ms under the probes (at most 700 ms), 150 samples |
| baseline: member page, A alone under the probes | pass | 150 | 114 | A alone answered every request within 114 ms under the probes (at most 700 ms), 150 samples |
| baseline: Add-on API, A alone under the probes | pass | 150 | 126 | A alone answered every request within 126 ms under the probes (at most 700 ms), 150 samples |
| baseline: health, A alone under the probes | pass | 150 | 65 | A alone answered every request within 65 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 151 | 143 | A alone answered every request within 143 ms under the probes (at most 700 ms), 151 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 8 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 8 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 8 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 7 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 8 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 398 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 34 | before validation |  |  |  |  |  | 404 |  |  | 118 (200 A) |
| slow candidate, between validation and commit | 96 | between validation and commit |  |  |  |  |  | 404 |  |  | 159 (200 A) |
| slow candidate, during commit | 357 | during commit | 99–357 | gave no answer within 300 ms +365 | 1226–1852 | true | 200 contributor | 404 | fell back | fell back 21 | 710 (200 A) |
| slow candidate, immediately after commit | 1462 | after commit | 853–1007 | gave no answer within 300 ms +367 | 2371–3082 | true | 200 contributor | 404 | fell back | fell back 21 | 729 (200 A) |
| slow candidate, after an acknowledged write | 9552 | after commit | 940–1111 | gave no answer within 300 ms +366 | 10622–11493 | true | 200 contributor | 404 | fell back | fell back 20 | 847 (200 A) |
| unready candidate, before routing | 22 | before validation |  |  |  |  |  | 404 |  |  | 167 (200 A) |
| unready candidate, between validation and commit | 79 | between validation and commit |  |  |  |  |  | 404 |  |  | 118 (200 A) |
| unready candidate, during commit | 406 | during commit | 123–406 | gave no answer within 300 ms +109 | 544–1524 | true | 200 contributor | 404 | fell back | fell back 2, straight to A 6, outside the window 12 | 409 (200 A) |
| unready candidate, immediately after commit | 266 | after commit | 116–248 | gave no answer within 300 ms +85 | 837–1481 | true | 200 contributor | 404 | fell back | straight to A 17, fell back 3 | 324 (200 A) |
| unready candidate, after an acknowledged write | 9535 | after commit | 147–265 | gave no answer within 300 ms +103 | 9656–10671 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 4, outside the window 12 | 458 (200 A) |
| mismatched candidate, before routing | 24 | before validation |  |  |  |  |  | 404 |  |  | 194 (200 A) |
| mismatched candidate, between validation and commit | 72 | between validation and commit |  |  |  |  |  | 404 |  |  | 149 (200 A) |
| mismatched candidate, during commit | 428 | during commit | 123–428 | its name names another container +123 | 612–1664 | true | 200 contributor | 404 |  |  | 458 (200 B) |
| mismatched candidate, immediately after commit | 253 | after commit | 124–243 | its name names another container +67 | 338–1064 | true | 200 contributor | 404 |  |  | 164 (200 A) |
| mismatched candidate, after an acknowledged write | 9580 | after commit | 115–219 | its name names another container +187 | 9798–10474 | true | 200 contributor | 404 |  |  | 478 (200 B) |
| dead candidate, before routing | 429 | before validation |  |  |  |  |  | 404 |  |  | 207 (200 A) |
| dead candidate, between validation and commit | 777 | between validation and commit |  |  |  |  |  | 404 |  |  | 406 (200 A) |
| dead candidate, during commit | 849 | during commit | 110–849 | stopped +85 | 938–1503 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 24, outside the window 16 | 185 (200 A) |
| dead candidate, immediately after commit | 874 | after commit | 228–373 | stopped +76 | 952–1596 | true | 200 contributor | 404 | fell back | straight to A 24, fell back 4, outside the window 16 | 240 (200 A) |
| dead candidate, after an acknowledged write | 9117 | after commit | 118–261 | stopped +102 | 9223–10073 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 29, outside the window 14 | 758 (200 A) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 255 | 0 | 0 | 79 | 404 | 609 | 100 | 7 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 8 | 27 | 61 | 100 | 1 |
| signed-out page | warm-up, switch, owners and rollback | 2272 | 0 | 0 | 12 | 109 | 404 | 100 | 5 |
| signed-out page | unready candidate and broken pin | 107 | 0 | 0 | 7 | 29 | 53 | 100 | 1 |
| signed-out page | failure matrix (20 cases) | 3270 | 0 | 0 | 10 | 131 | 938 | 100 | 8 |
| member page | baseline (A alone, no update) | 254 | 0 | 0 | 134 | 545 | 924 | 100 | 10 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 35 | 78 | 114 | 100 | 2 |
| member page | warm-up, switch, owners and rollback | 2273 | 0 | 0 | 43 | 203 | 647 | 100 | 7 |
| member page | unready candidate and broken pin | 107 | 0 | 0 | 35 | 79 | 93 | 100 | 1 |
| member page | failure matrix (20 cases) | 3270 | 0 | 0 | 42 | 235 | 847 | 100 | 8 |
| Add-on API | baseline (A alone, no update) | 254 | 0 | 0 | 154 | 546 | 845 | 100 | 9 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 27 | 61 | 126 | 100 | 2 |
| Add-on API | warm-up, switch, owners and rollback | 2272 | 0 | 0 | 35 | 169 | 581 | 100 | 6 |
| Add-on API | unready candidate and broken pin | 108 | 0 | 0 | 27 | 68 | 117 | 100 | 1 |
| Add-on API | failure matrix (20 cases) | 3269 | 0 | 0 | 33 | 188 | 722 | 100 | 8 |
| health | baseline (A alone, no update) | 254 | 0 | 0 | 66 | 353 | 532 | 100 | 6 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 7 | 37 | 65 | 100 | 1 |
| health | warm-up, switch, owners and rollback | 2272 | 0 | 0 | 11 | 84 | 319 | 100 | 4 |
| health | unready candidate and broken pin | 107 | 0 | 0 | 7 | 38 | 46 | 100 | 1 |
| health | failure matrix (20 cases) | 3270 | 0 | 0 | 10 | 92 | 607 | 100 | 7 |
| Plan board through the gate | baseline (A alone, no update) | 253 | 0 | 0 | 211 | 637 | 900 | 100 | 10 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 30 | 82 | 143 | 100 | 2 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2272 | 0 | 0 | 38 | 231 | 699 | 100 | 7 |
| Plan board through the gate | unready candidate and broken pin | 107 | 0 | 0 | 32 | 89 | 120 | 100 | 2 |
| Plan board through the gate | failure matrix (20 cases) | 3270 | 0 | 0 | 36 | 244 | 786 | 100 | 8 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 49 | 119 | 70 | 269 | 269 |
| a comment through the Plan board gate | 28 | 28 | 0 | 192 | 870 | 146 | 446 | 845 |
| a card description | 6 | 6 | 0 | 43 | 63 | 97 | 265 | 265 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 113 | 113 | 113 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 281 | 363 | 147 | 242 | 242 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 65 | 77 | 39 | 49 | 49 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 19666 | 200 | 53 | 1 | 32 |
| baseline | a comment through the Plan board gate | 19779 | 201 | 64 | 1 | 35 |
| baseline | a comment through the Plan board gate | 19843 | dropped, 201 | 106 | 1 | 42 |
| switch | a comment through the Plan board gate | 176069 | 201 | 870 | 1 | 845 |
| switch | a card description | 198203 | 200 | 63 | 1 | 45 |
| switch | a comment through the Plan board gate | 198266 | 201 | 46 | 1 | 27 |
| switch | a card move | 198391 | 200 | 119 | 1 | 89 |
| switch | a comment from the Plan board composer | 203252 | cut 201, whole |  | 1 | 97 |
| switch | a comment from the Plan board composer | 204902 | whole |  | 1 | 113 |
| failures | a comment through the Plan board gate | 319142 | 201 | 142 | 1 | 109 |
| failures | a comment through the Plan board gate | 330453 | 201 | 167 | 1 | 144 |
| failures | a comment through the Plan board gate | 342086 | 201 | 60 | 1 | 33 |
| failures | a comment through the Plan board gate | 356820 | 201 | 72 | 1 | 42 |
| failures | a comment through the Plan board gate | 376407 | lost, 201 | 69 | 1 | 313 |
| failures | a card description | 376407 | lost, 409 | 26 | 1 | 265 |
| failures | a card move | 376407 | lost, 200 | 49 | 1 | 269 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 379682 | 201 | 114 | 1 | 85 |
| failures | a comment through the Plan board gate | 379850 | 201 | 75 | 1 | 46 |
| failures | a comment sent twice at once under one key | 388096 | 201, 201 | 77 | 1 | 49 |
| failures | a comment through the Plan board gate | 400760 | 201 | 274 | 1 | 209 |
| failures | a comment through the Plan board gate | 413674 | 201 | 192 | 1 | 146 |
| failures | a comment through the Plan board gate | 426276 | 201 | 428 | 1 | 348 |
| failures | a comment through the Plan board gate | 439941 | 201 | 318 | 1 | 241 |
| failures | a comment through the Plan board gate | 459336 | lost, 201 | 68 | 1 | 114 |
| failures | a card description | 459336 | lost, 409 | 43 | 1 | 114 |
| failures | a card move | 459336 | lost, 200 | 41 | 1 | 180 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 462599 | 201 | 281 | 1 | 147 |
| failures | a comment through the Plan board gate | 462613 | 201 | 406 | 1 | 339 |
| failures | a comment sent twice at once under one key | 470864 | 201, 201 | 61 | 1 | 28 |
| failures | a comment through the Plan board gate | 483445 | 201 | 232 | 1 | 193 |
| failures | a comment through the Plan board gate | 489311 | 201 | 199 | 1 | 160 |
| failures | a comment through the Plan board gate | 496596 | 201 | 211 | 1 | 114 |
| failures | a comment through the Plan board gate | 509961 | 201 | 186 | 1 | 129 |
| failures | a comment through the Plan board gate | 529156 | lost, 201 | 50 | 1 | 49 |
| failures | a card description | 529156 | lost, 409 | 34 | 1 | 97 |
| failures | a card move | 529156 | lost, 200 | 49 | 1 | 70 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 532378 | 201 | 245 | 1 | 140 |
| failures | a comment through the Plan board gate | 532402 | 201 | 283 | 1 | 173 |
| failures | a comment sent twice at once under one key | 540685 | 201, 201 | 63 | 1 | 38 |
| failures | a comment through the Plan board gate | 553367 | 201 | 126 | 1 | 107 |
| failures | a comment through the Plan board gate | 566193 | 201 | 303 | 1 | 259 |
| failures | a comment through the Plan board gate | 578963 | 201 | 259 | 1 | 216 |
| failures | a comment through the Plan board gate | 592810 | 201 | 295 | 1 | 241 |
| failures | a comment through the Plan board gate | 610219 | lost, 201 | 52 | 1 | 65 |
| failures | a card description | 610219 | lost, 409 | 58 | 1 | 77 |
| failures | a card move | 610219 | lost, 200 | 40 | 1 | 63 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 613714 | 201 | 363 | 1 | 242 |
| failures | a comment through the Plan board gate | 614309 | 201 | 487 | 1 | 446 |
| failures | a comment sent twice at once under one key | 622531 | 201, 201 | 65 | 1 | 39 |
| broken fixtures | a card move | 665973 | 200 | 40 | 1 | 26 |
| broken fixtures | a card description | 672965 | 200 | 42 | 1 | 21 |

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
| baseline (A alone, no update) | (none failed) | web 0.99 (1.49); gtmworks-engine-first 0.55 (1.39); serene_aryabhata 0.5 (1.01); runner chromium 0.29 (0.74) | 164 / 164 / 0.86 | 29 / 23 / 0.22 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.7 (0.77); serene_aryabhata 0.38 (0.42); runner chromium 0.24 (0.26); db 0.23 (0.45) | 31 / 21 / 0.54 | 17 / 13 / 0.11 |

## The database's own account (#3755)

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.2 | 0.8 | 19.8 | 0.03 postgres 1× 163.9 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 2× 1.3 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 2× 0.6 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 2× 0.5 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p |
| the gate's start → the gate's end | 17.3 | 0.5 | 194.7 | 0.07 authenticated 173× 7.2 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 520× 0.7 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 postgres 1× 194.0 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 authenticated 346× 0.4 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |
| after 5 s with nothing asked → the run's end, before the probes stop | 714 | 0.9 | 205.2 | 0.12 authenticated 7246× 11.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 21672× 0.7 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 authenticated 14430× 0.5 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 35879× 0.2 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |

