# Isolated pair handoff, closing rerun at a 2000 ms wait limit (#3652)

**Verdict of the evidence: NO-GO.** On revision `08134196663867dec75c7b930d47d067e49bf05a` (`main` at #4026, including the
`GET //` guard, with nothing changed for this run), `./ci.sh install pair-handoff` ran to its end with no run error,
caught all 84 expected fixtures, and judged **289 pass, 1 fail, 1 inconclusive**. The inconclusive verdict is placement
(`same host`), which is judged apart and allowed; the failure is an invariant, not a wait. The report and evidence are
kept at [`pair-handoff-closing-rerun/evidence-0813419.json`](pair-handoff-closing-rerun/evidence-0813419.json). The run's
Actions run is [50995992622](https://github.com/growthmora/gtmworks/actions/runs/50995992622), artifact `install-lane`.
This is evidence for CAIO, not acceptance; #3498 stays on HOLD and #3503–#3506 stay held.

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-closing-rerun/evidence-0813419.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-closing-rerun/evidence-0813419.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-closing-rerun/evidence-0813419.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine, with synthetic people,
  the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No outside delivery, production
  access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 21 in flight per journey (`ceil(blind limit / cadence) + 1`;
  at most 17 were in flight at once); blind limit 2000 ms; baseline limit 700 ms; Turn hold 150 s. Times are on the run's
  monotonic clock in ms.
- **Revision:** tested source `08134196663867dec75c7b930d47d067e49bf05a`, `main` `0813419` (#4026 merged; #4021 and #4023
  were already in it).
- **Placement:** `same host` (mode `local`; both sides' boot id `a5ed81ad-ff24-467d-aa52-031237bf1c27`, 4 CPUs, AMD
  EPYC 7763).
- **Identities, read from what ran:**
  - A (the owner): `sha256:4ede1777dd60c8f3fb481c1fcd8acb8233f71b29af1253666c1dc0878d2cd438`, build identity
    `g7ceb8094a551c809c5820284`, 39 Server Actions, 213 static files.
  - B (the page candidate): `sha256:eaf48f8678a82eddd24c96594342c29b067b777f5623eb7e6a4d306e51ffbc82`, identity
    `g0ba4f0ffc6111484f56a2f2e`, 0/39 action ids shared with A, 19 of A's static files missing in B.
  - The repeat build of A: identity `g8e791cae3efaf285200c1f7f`.
  - The Plan board Add-on (pinned, unchanged): `sha256:b0b3171cdb0f0059faec5a9b63c20ae87c95352cffad915bfd46a64469b3f84d`,
    version 0.10.0.
  - The Engine, the published pinned release, unchanged:
    `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`;
    the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## What failed (observed)

- **Failure matrix, writes across a failure:** `failure: mismatched candidate, after an acknowledged write: writes across
  the failure exactly once` failed with **1 lost, 0 duplicated**. The lost effect is `a choice the candidate acknowledged
  before it failed, kept after the route back` (count 0). The evidence summary of that case records the choice
  acknowledged and saved by B (answer status 200, identity B, `saved: true`); after the mismatch fault, the same tab's
  later press to the other choice recorded status 200 (`flight.stray: [200]`) and the choice read back was the other
  choice (`choiceAfter: "other"`). The check excuses a later press only when its 200 was an answer the tab saw finish
  and was routed to the candidate as a superseding acknowledged write, so the acknowledged choice was counted as not
  kept. The six other effects in that case each read back once. No other failure case failed.

## What passed, and the waits

- **No request over 2000 ms:** all 110 continuity windows passed with no failed answer and no closed connection; the
  longest single request wait was **1611 ms** (`member page, warm-up to recovery`) and the longest blind interval
  **1233 ms**, both under the 2000 ms limit. No request in the run exceeded 2000 ms.
- **Baseline gate:** A alone answered within **95–229 ms** on all five journeys (limit 700 ms, 150–151 samples each); the
  dirty-baseline broken fixture was caught at 900 ms.
- **Cadence:** every journey probed every 100 ms or closer in all 23 windows (slowest median gap 100.4 ms, within 1.5×),
  up to 17 requests in flight; the thinned member-page broken fixture was caught at 398.6 ms.
- **Coherent pairs:** 4391 visits each served one coherent, allowed pair, including the voluntary refresh during the
  overlap (`generation B, 46 files, document 200`); the mixed-pair broken fixture was caught.
- **Failover witness:** all 9 marked failover cases fell back and were witnessed; the no-failover broken fixture was
  caught.
- **Trigger to save:** all 51 writes were saved once, after their trigger, in 6 journeys.
- **Fixtures:** all **84** expected broken fixtures recorded and caught; no run error.
- **Placement (allowed inconclusive):** the browser and probes ran on the same host as the install, judged apart by
  `separateClaims` and not part of the run's verdict.

## Earlier attempts on this ticket, kept separate

- **`b761aa1e`**, Actions run 50977874040: GO with the same 84 fixtures caught, recorded in
  [`pair-handoff-final-rerun.md`](pair-handoff-final-rerun.md). That GO is for `b761aa1e`, which lacked the `GET //`
  guard (#4026), so this closing rerun follows.
- **`2332473e`**, Actions run 50967324573: NO-GO on one wait (2056 ms), coherent pairs passed with the voluntary-refresh
  fix.
- **`35958a48`** and the attempts before it: NO-GO, reported in
  [`pair-handoff-2000ms-rerun.md`](pair-handoff-2000ms-rerun.md) and [`pair-handoff-3755.md`](pair-handoff-3755.md).
- **#3527's integrated replay** (`662c179`): NO-GO, kept in [`pair-handoff-replay.md`](pair-handoff-replay.md).

---

**Judged again: NO-GO**, 289 pass, 1 fail, 1 inconclusive.

## Where the browser and probes ran (#3755)

- **Placement:** same host

## Matrix by invariant

<details><summary><b>fail (1)</b></summary>

- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 1 lost, 0 duplicated

</details>

<details><summary><b>inconclusive (1)</b></summary>

- placement: the browser and probes on another host than the install: the browser and probes ran on the same host as the install (one kernel): no separation is shown

</details>

<details><summary>pass (289)</summary>

- the run reached its end: the run reached its end
- placement control: the browser and probes on the install's own host: held back: the browser and probes ran on the same host as the install (one kernel): no separation is shown
- placement control: the browser and probes on a host not identified: held back: the driver's host was not identified: no separation is shown
- candidate start-up: first start, before traffic and while warming: no start-up effect in 60 samples; 4 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 120 samples; 8 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 56 samples; 37 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 638 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 222 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3223 ms for its answer, over 2000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 141 ms under the probes (at most 700 ms), 150 samples
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 529 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 269 ms
- broken fixture: service gap (member page): caught: a request waited 3278 ms for its answer, over 2000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 218 ms under the probes (at most 700 ms), 151 samples
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 601 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 236 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3216 ms for its answer, over 2000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 216 ms under the probes (at most 700 ms), 150 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 525 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 217 ms
- broken fixture: service gap (health): caught: a request waited 3125 ms for its answer, over 2000 ms
- baseline: health, A alone under the probes: A alone answered every request within 95 ms under the probes (at most 700 ms), 150 samples
- continuity: Plan board through the gate, warm-up to recovery: no error, no closed connection, longest blind interval 505 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 323 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3268 ms for its answer, over 2000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 229 ms under the probes (at most 700 ms), 150 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- coherent pairs: probes, new tab and voluntary refresh: 4391 visits each served one coherent, allowed pair
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 19870 bytes, not A's whole 39741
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 187 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 216 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 217 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 169 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 238 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 144 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 161 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 209 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 131 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 285 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 629 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 603 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 776 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 497 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 722 ms
- failure: slow candidate, during commit: routing: routed back to verified A 384 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 716 ms
- continuity: member page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 765 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 594 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 510 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 857 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 394 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 1171 ms
- continuity: member page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 1233 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 814 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 888 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 732 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 475 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 191 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 309 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 262 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 180 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 421 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 175 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 208 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 245 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 172 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 259 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 231 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 227 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 392 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 301 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 363 ms
- failure: unready candidate, during commit: routing: routed back to verified A 119 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 246 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 266 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 285 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 255 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 289 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 105 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 402 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 409 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 371 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 304 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 582 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 100 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 182 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 204 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 222 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 191 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 227 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 143 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 181 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 180 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 131 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 193 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 414 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 458 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 181 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 151 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 238 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 125 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 316 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 376 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 357 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 336 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 419 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 83 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 628 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 508 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 342 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 280 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 347 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 110 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 1 lost, 1 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 135 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 161 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 159 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 132 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 248 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 144 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 151 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 146 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 145 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 185 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 318 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 382 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 247 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 262 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 246 ms
- failure: dead candidate, during commit: routing: routed back to verified A 96 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 343 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 183 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 237 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 235 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 190 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 278 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 85 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 532 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 529 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 451 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 344 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 424 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 117 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 38 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.10000000003492 ms), up to 13 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 17 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 11 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 10 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 13 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 398.6000000000058 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 2195 | 0 | 0 | 100 | 638 | 1270 |
| signed-out page, an unready candidate and a broken pin | pass | 111 | 0 | 0 | 100 | 222 | 195 |
| member page, warm-up to recovery | pass | 2195 | 0 | 0 | 100 | 529 | 1611 |
| member page, an unready candidate and a broken pin | pass | 112 | 0 | 0 | 100 | 269 | 267 |
| Add-on API, warm-up to recovery | pass | 2195 | 0 | 0 | 100 | 601 | 1089 |
| Add-on API, an unready candidate and a broken pin | pass | 112 | 0 | 0 | 100 | 236 | 246 |
| health, warm-up to recovery | pass | 2195 | 0 | 0 | 100 | 525 | 836 |
| health, an unready candidate and a broken pin | pass | 111 | 0 | 0 | 100 | 217 | 185 |
| Plan board through the gate, warm-up to recovery | pass | 2195 | 0 | 0 | 100 | 505 | 1268 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 113 | 0 | 0 | 100 | 323 | 306 |
| signed-out page, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 187 | 110 |
| member page, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 216 | 165 |
| Add-on API, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 217 | 168 |
| health, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 169 | 94 |
| Plan board through the gate, slow candidate, before routing | pass | 22 | 0 | 0 | 100 | 238 | 202 |
| signed-out page, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 144 | 92 |
| member page, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 161 | 141 |
| Add-on API, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 209 | 169 |
| health, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 131 | 72 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 285 | 246 |
| signed-out page, slow candidate, during commit | pass | 48 | 0 | 0 | 100 | 629 | 731 |
| member page, slow candidate, during commit | pass | 49 | 0 | 0 | 100 | 603 | 757 |
| Add-on API, slow candidate, during commit | pass | 48 | 0 | 0 | 100 | 776 | 710 |
| health, slow candidate, during commit | pass | 48 | 0 | 0 | 100 | 497 | 467 |
| Plan board through the gate, slow candidate, during commit | pass | 48 | 0 | 0 | 100 | 722 | 793 |
| signed-out page, slow candidate, immediately after commit | pass | 56 | 0 | 0 | 100 | 716 | 663 |
| member page, slow candidate, immediately after commit | pass | 57 | 0 | 0 | 100 | 765 | 785 |
| Add-on API, slow candidate, immediately after commit | pass | 57 | 0 | 0 | 100 | 594 | 671 |
| health, slow candidate, immediately after commit | pass | 56 | 0 | 0 | 100 | 510 | 428 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 57 | 0 | 0 | 100 | 857 | 803 |
| signed-out page, slow candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 1171 | 1159 |
| member page, slow candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 1233 | 1352 |
| Add-on API, slow candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 814 | 1014 |
| health, slow candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 888 | 931 |
| Plan board through the gate, slow candidate, after an acknowledged write | pass | 228 | 0 | 0 | 100 | 732 | 1095 |
| signed-out page, unready candidate, before routing | pass | 27 | 0 | 0 | 100 | 191 | 225 |
| member page, unready candidate, before routing | pass | 27 | 0 | 0 | 100 | 309 | 315 |
| Add-on API, unready candidate, before routing | pass | 27 | 0 | 0 | 100 | 262 | 342 |
| health, unready candidate, before routing | pass | 27 | 0 | 0 | 100 | 180 | 205 |
| Plan board through the gate, unready candidate, before routing | pass | 27 | 0 | 0 | 100 | 421 | 452 |
| signed-out page, unready candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 175 | 157 |
| member page, unready candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 208 | 224 |
| Add-on API, unready candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 245 | 220 |
| health, unready candidate, between validation and commit | pass | 26 | 0 | 0 | 100 | 172 | 132 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 27 | 0 | 0 | 100 | 259 | 288 |
| signed-out page, unready candidate, during commit | pass | 44 | 0 | 0 | 100 | 231 | 360 |
| member page, unready candidate, during commit | pass | 44 | 0 | 0 | 100 | 227 | 515 |
| Add-on API, unready candidate, during commit | pass | 44 | 0 | 0 | 100 | 392 | 545 |
| health, unready candidate, during commit | pass | 43 | 0 | 0 | 100 | 301 | 334 |
| Plan board through the gate, unready candidate, during commit | pass | 44 | 0 | 0 | 100 | 363 | 652 |
| signed-out page, unready candidate, immediately after commit | pass | 41 | 0 | 0 | 100 | 246 | 339 |
| member page, unready candidate, immediately after commit | pass | 42 | 0 | 0 | 100 | 266 | 494 |
| Add-on API, unready candidate, immediately after commit | pass | 41 | 0 | 0 | 100 | 285 | 452 |
| health, unready candidate, immediately after commit | pass | 41 | 0 | 0 | 100 | 255 | 314 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 41 | 0 | 0 | 100 | 289 | 567 |
| signed-out page, unready candidate, after an acknowledged write | pass | 210 | 0 | 0 | 100 | 402 | 454 |
| member page, unready candidate, after an acknowledged write | pass | 211 | 0 | 0 | 100 | 409 | 685 |
| Add-on API, unready candidate, after an acknowledged write | pass | 212 | 0 | 0 | 100 | 371 | 622 |
| health, unready candidate, after an acknowledged write | pass | 210 | 0 | 0 | 100 | 304 | 438 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 211 | 0 | 0 | 100 | 582 | 741 |
| signed-out page, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 182 | 115 |
| member page, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 204 | 192 |
| Add-on API, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 222 | 199 |
| health, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 191 | 113 |
| Plan board through the gate, mismatched candidate, before routing | pass | 25 | 0 | 0 | 100 | 227 | 263 |
| signed-out page, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 143 | 77 |
| member page, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 181 | 137 |
| Add-on API, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 180 | 125 |
| health, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 131 | 71 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 193 | 164 |
| signed-out page, mismatched candidate, during commit | pass | 36 | 0 | 0 | 100 | 414 | 335 |
| member page, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 458 | 411 |
| Add-on API, mismatched candidate, during commit | pass | 36 | 0 | 0 | 100 | 181 | 217 |
| health, mismatched candidate, during commit | pass | 36 | 0 | 0 | 100 | 151 | 106 |
| Plan board through the gate, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 238 | 298 |
| signed-out page, mismatched candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 316 | 369 |
| member page, mismatched candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 376 | 509 |
| Add-on API, mismatched candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 357 | 550 |
| health, mismatched candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 336 | 342 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 45 | 0 | 0 | 100 | 419 | 711 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 628 | 727 |
| member page, mismatched candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 508 | 1021 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 342 | 671 |
| health, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 280 | 506 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 205 | 0 | 0 | 100 | 347 | 831 |
| signed-out page, dead candidate, before routing | pass | 28 | 0 | 0 | 100 | 135 | 132 |
| member page, dead candidate, before routing | pass | 28 | 0 | 0 | 100 | 161 | 195 |
| Add-on API, dead candidate, before routing | pass | 28 | 0 | 0 | 100 | 159 | 188 |
| health, dead candidate, before routing | pass | 28 | 0 | 0 | 100 | 132 | 127 |
| Plan board through the gate, dead candidate, before routing | pass | 29 | 0 | 0 | 100 | 248 | 255 |
| signed-out page, dead candidate, between validation and commit | pass | 28 | 0 | 0 | 100 | 144 | 83 |
| member page, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 151 | 119 |
| Add-on API, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 146 | 112 |
| health, dead candidate, between validation and commit | pass | 28 | 0 | 0 | 100 | 145 | 71 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 185 | 133 |
| signed-out page, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 318 | 407 |
| member page, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 382 | 550 |
| Add-on API, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 247 | 507 |
| health, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 262 | 385 |
| Plan board through the gate, dead candidate, during commit | pass | 48 | 0 | 0 | 100 | 246 | 609 |
| signed-out page, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 183 | 384 |
| member page, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 237 | 499 |
| Add-on API, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 235 | 498 |
| health, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 190 | 347 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 278 | 588 |
| signed-out page, dead candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 532 | 630 |
| member page, dead candidate, after an acknowledged write | pass | 217 | 0 | 0 | 100 | 529 | 713 |
| Add-on API, dead candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 451 | 714 |
| health, dead candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 344 | 592 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 216 | 0 | 0 | 100 | 424 | 850 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 150 | 141 | A alone answered every request within 141 ms under the probes (at most 700 ms), 150 samples |
| baseline: member page, A alone under the probes | pass | 151 | 218 | A alone answered every request within 218 ms under the probes (at most 700 ms), 151 samples |
| baseline: Add-on API, A alone under the probes | pass | 150 | 216 | A alone answered every request within 216 ms under the probes (at most 700 ms), 150 samples |
| baseline: health, A alone under the probes | pass | 150 | 95 | A alone answered every request within 95 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 150 | 229 | A alone answered every request within 229 ms under the probes (at most 700 ms), 150 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.10000000003492 ms), up to 13 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 17 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 11 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 10 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 13 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 398.6000000000058 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 13 | before validation |  |  |  |  |  | 404 |  |  | 165 (200 A) |
| slow candidate, between validation and commit | 85 | between validation and commit |  |  |  |  |  | 404 |  |  | 141 (200 A) |
| slow candidate, during commit | 602 | during commit | 187–602 | gave no answer within 300 ms +384 | 1655–2629 | true | 200 contributor | 404 | fell back | fell back 22 | 757 (200 A) |
| slow candidate, immediately after commit | 1419 | after commit | 871–1023 | gave no answer within 300 ms +394 | 2371–3356 | true | 200 contributor | 404 | fell back | fell back 21 | 785 (200 A) |
| slow candidate, after an acknowledged write | 11435 | after commit | 784–974 | gave no answer within 300 ms +475 | 12644–14365 | true | 200 contributor | 404 | fell back | fell back 20 | 1352 (200 A) |
| unready candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 315 (200 A) |
| unready candidate, between validation and commit | 111 | between validation and commit |  |  |  |  |  | 404 |  |  | 224 (200 A) |
| unready candidate, during commit | 493 | during commit | 140–493 | gave no answer within 300 ms +119 | 639–2027 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 3, straight to A 4, outside the window 11 | 515 (200 A) |
| unready candidate, immediately after commit | 395 | after commit | 218–380 | gave no answer within 300 ms +105 | 1203–1899 | true | 200 contributor | 404 | fell back | straight to A 17, fell back 3 | 494 (200 A) |
| unready candidate, after an acknowledged write | 9806 | after commit | 151–300 | gave no answer within 300 ms +100 | 9925–11237 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 4, straight to A 2, outside the window 13 | 685 (200 B) |
| mismatched candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 192 (200 A) |
| mismatched candidate, between validation and commit | 85 | between validation and commit |  |  |  |  |  | 404 |  |  | 137 (200 A) |
| mismatched candidate, during commit | 428 | during commit | 133–428 | its name names another container +125 | 582–1306 | true | 200 contributor | 404 |  |  | 411 (200 B) |
| mismatched candidate, immediately after commit | 532 | after commit | 347–521 | its name names another container +83 | 636–2032 | true | 200 contributor | 404 |  |  | 509 (200 A) |
| mismatched candidate, after an acknowledged write | 9266 | after commit | 152–300 | its name names another container +110 | 9429–11337 | true | 200 contributor | 404 |  |  | 1021 (200 B) |
| dead candidate, before routing | 599 | before validation |  |  |  |  |  | 404 |  |  | 195 (200 A) |
| dead candidate, between validation and commit | 646 | between validation and commit |  |  |  |  |  | 404 |  |  | 119 (200 A) |
| dead candidate, during commit | 1095 | during commit | 132–1095 | stopped +96 | 1192–2489 | true | 200 contributor | 404 | fell back | fell back 6, straight to A 26, outside the window 15 | 550 (200 A) |
| dead candidate, immediately after commit | 906 | after commit | 140–262 | stopped +85 | 991–2177 | true | 200 contributor | 404 | fell back | straight to A 32, fell back 3, outside the window 15 | 499 (200 A) |
| dead candidate, after an acknowledged write | 10289 | after commit | 255–408 | stopped +117 | 10407–12242 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 41, outside the window 14 | 713 (200 A) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 326 | 0 | 0 | 442 | 920 | 1092 | 100 | 11 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 20 | 73 | 141 | 100 | 2 |
| signed-out page | warm-up, switch, owners and rollback | 2194 | 0 | 0 | 40 | 392 | 1270 | 100 | 13 |
| signed-out page | unready candidate and broken pin | 110 | 0 | 0 | 18 | 107 | 195 | 100 | 2 |
| signed-out page | failure matrix (20 cases) | 3494 | 0 | 0 | 33 | 360 | 1159 | 100 | 12 |
| member page | baseline (A alone, no update) | 325 | 0 | 0 | 560 | 1048 | 1355 | 100 | 14 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 53 | 119 | 218 | 100 | 3 |
| member page | warm-up, switch, owners and rollback | 2194 | 0 | 0 | 84 | 562 | 1611 | 100 | 17 |
| member page | unready candidate and broken pin | 110 | 0 | 0 | 51 | 167 | 309 | 100 | 3 |
| member page | failure matrix (20 cases) | 3495 | 0 | 0 | 75 | 495 | 1352 | 100 | 14 |
| Add-on API | baseline (A alone, no update) | 325 | 0 | 0 | 558 | 1055 | 1214 | 100 | 13 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 46 | 136 | 216 | 100 | 3 |
| Add-on API | warm-up, switch, owners and rollback | 2194 | 0 | 0 | 71 | 540 | 1089 | 100 | 11 |
| Add-on API | unready candidate and broken pin | 110 | 0 | 0 | 40 | 178 | 280 | 100 | 3 |
| Add-on API | failure matrix (20 cases) | 3494 | 0 | 0 | 62 | 469 | 1014 | 100 | 11 |
| health | baseline (A alone, no update) | 325 | 0 | 0 | 380 | 858 | 1005 | 100 | 11 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 16 | 61 | 95 | 100 | 1 |
| health | warm-up, switch, owners and rollback | 2194 | 0 | 0 | 34 | 324 | 836 | 100 | 9 |
| health | unready candidate and broken pin | 110 | 0 | 0 | 14 | 93 | 185 | 100 | 2 |
| health | failure matrix (20 cases) | 3494 | 0 | 0 | 29 | 300 | 931 | 100 | 10 |
| Plan board through the gate | baseline (A alone, no update) | 325 | 0 | 0 | 699 | 1188 | 1368 | 100 | 14 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 39 | 160 | 229 | 100 | 3 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2195 | 0 | 0 | 92 | 690 | 1268 | 100 | 13 |
| Plan board through the gate | unready candidate and broken pin | 110 | 0 | 0 | 37 | 222 | 384 | 100 | 4 |
| Plan board through the gate | failure matrix (20 cases) | 3494 | 0 | 0 | 71 | 591 | 1095 | 100 | 11 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 93 | 174 | 125 | 258 | 258 |
| a comment through the Plan board gate | 28 | 28 | 0 | 235 | 990 | 165 | 620 | 948 |
| a card description | 6 | 6 | 0 | 138 | 242 | 132 | 228 | 228 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 183 | 183 | 183 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 427 | 431 | 170 | 259 | 259 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 119 | 167 | 86 | 89 | 89 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 23261 | 200 | 174 | 1 | 115 |
| baseline | a comment through the Plan board gate | 23539 | 201 | 230 | 1 | 165 |
| baseline | a comment through the Plan board gate | 23770 | dropped, 201 | 131 | 1 | 131 |
| switch | a comment through the Plan board gate | 187102 | 201 | 990 | 1 | 948 |
| switch | a card description | 212931 | 200 | 139 | 1 | 83 |
| switch | a comment through the Plan board gate | 213070 | 201 | 74 | 1 | 42 |
| switch | a card move | 213228 | 200 | 118 | 1 | 81 |
| switch | a comment from the Plan board composer | 219699 | cut 201, whole |  | 1 | 183 |
| switch | a comment from the Plan board composer | 221587 | whole |  | 1 | 153 |
| failures | a comment through the Plan board gate | 319864 | 201 | 118 | 1 | 89 |
| failures | a comment through the Plan board gate | 331369 | 201 | 235 | 1 | 164 |
| failures | a comment through the Plan board gate | 343663 | 201 | 104 | 1 | 68 |
| failures | a comment through the Plan board gate | 359426 | 201 | 130 | 1 | 80 |
| failures | a comment through the Plan board gate | 381864 | lost, 201 | 77 | 1 | 84 |
| failures | a card description | 381864 | lost, 409 | 138 | 1 | 70 |
| failures | a card move | 381864 | lost, 200 | 93 | 1 | 129 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 385210 | 201 | 431 | 1 | 170 |
| failures | a comment through the Plan board gate | 385548 | 201 | 540 | 1 | 439 |
| failures | a comment sent twice at once under one key | 393982 | 201, 201 | 119 | 1 | 55 |
| failures | a comment through the Plan board gate | 407410 | 201 | 358 | 1 | 263 |
| failures | a comment through the Plan board gate | 421618 | 201 | 298 | 1 | 225 |
| failures | a comment through the Plan board gate | 434684 | 201 | 332 | 1 | 273 |
| failures | a comment through the Plan board gate | 449304 | 201 | 506 | 1 | 339 |
| failures | a comment through the Plan board gate | 470450 | lost, 201 | 69 | 1 | 302 |
| failures | a card description | 470450 | lost, 409 | 57 | 1 | 228 |
| failures | a card move | 470450 | lost, 200 | 43 | 1 | 258 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 473842 | 201 | 427 | 1 | 259 |
| failures | a comment through the Plan board gate | 473874 | 201 | 426 | 1 | 327 |
| failures | a comment sent twice at once under one key | 482110 | 201, 201 | 119 | 1 | 89 |
| failures | a comment through the Plan board gate | 495404 | 201 | 279 | 1 | 191 |
| failures | a comment through the Plan board gate | 501864 | 201 | 172 | 1 | 148 |
| failures | a comment through the Plan board gate | 509411 | 201 | 169 | 1 | 96 |
| failures | a comment through the Plan board gate | 523996 | 201 | 542 | 1 | 422 |
| failures | a comment through the Plan board gate | 543951 | lost, 201 | 91 | 1 | 108 |
| failures | a card description | 543951 | lost, 409 | 99 | 1 | 132 |
| failures | a card move | 543951 | lost, 200 | 58 | 1 | 132 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 547215 | 201 | 249 | 1 | 100 |
| failures | a comment through the Plan board gate | 547232 | 201 | 297 | 1 | 115 |
| failures | a comment sent twice at once under one key | 555499 | 201, 201 | 167 | 1 | 86 |
| failures | a comment through the Plan board gate | 569037 | 201 | 137 | 1 | 91 |
| failures | a comment through the Plan board gate | 582784 | 201 | 118 | 1 | 97 |
| failures | a comment through the Plan board gate | 596290 | 201 | 544 | 1 | 493 |
| failures | a comment through the Plan board gate | 611951 | 201 | 484 | 1 | 435 |
| failures | a comment through the Plan board gate | 631740 | lost, 201 | 158 | 1 | 118 |
| failures | a card description | 631740 | lost, 409 | 99 | 1 | 123 |
| failures | a card move | 631740 | lost, 200 | 86 | 1 | 125 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 634962 | 201 | 202 | 1 | 57 |
| failures | a comment through the Plan board gate | 635824 | 201 | 696 | 1 | 620 |
| failures | a comment sent twice at once under one key | 644179 | 201, 201 | 115 | 1 | 72 |
| broken fixtures | a card move | 690326 | 200 | 101 | 1 | 81 |
| broken fixtures | a card description | 699935 | 200 | 242 | 1 | 167 |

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
| baseline (A alone, no update) | (none failed) | web 1.07 (1.44); gtmworks-engine-first 0.51 (1.36); elated_wozniak 0.5 (1.07); db 0.31 (0.42) | 145 / 127 / 0.96 | 38 / 27 / 0.27 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.83 (1.03); elated_wozniak 0.43 (0.46); db 0.29 (0.57); runner chromium 0.27 (0.29) | 27 / 24 / 0.67 | 31 / 15 / 0.14 |

## The database's own account (#3755)

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.2 | 0.6 | 13 | 0.03 postgres 1× 170.2 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 3× 1.1 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 3× 0.7 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 3× 0.5 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p |
| the gate's start → the gate's end | 17.3 | 0.3 | 203 | 0.10 authenticated 174× 10.4 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 524× 0.8 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 postgres 1× 239.5 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 authenticated 350× 0.5 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |
| after 5 s with nothing asked → the run's end, before the probes stop | 747.2 | 0.8 | 204 | 0.19 authenticated 7574× 19.1 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.03 authenticated 22661× 1.0 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 authenticated 15091× 0.7 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 37524× 0.2 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |

