# Isolated pair handoff, GO rerun after the later-press fix at a 2000 ms wait limit (#3652)

**Verdict of the evidence: GO.** On revision `ac9782f25e400443477d7649b33350c965b1a9e0` (`main` at #4035, with the later-press
fix, and nothing changed for this run), `./ci.sh install pair-handoff` ran to its end with no run error, caught all **85**
expected fixtures, and judged **291 pass, 0 fail, 1 inconclusive**. The only inconclusive verdict is placement
(`same host`), which is judged apart and allowed. `pair-handoff-evidence.json` is kept compacted in
[`pair-handoff-go-rerun/evidence-ac9782f.json`](pair-handoff-go-rerun/evidence-ac9782f.json). The run's Actions run is
[51015199791](https://github.com/growthmora/gtmworks/actions/runs/51015199791), artifact `install-lane`. This is evidence
for CAIO, not acceptance; #3498 stays on HOLD and #3503–#3506 stay held.

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json              # the tables below
node --test tests/pair-probes.test.mjs tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs
```

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable install on its own Docker machine, with synthetic people,
  the Add-on's mail sent to a local sink and the mail handover's secret a throwaway. No outside delivery, production
  access, real data, credentials or spending. The published, pinned Engine was not changed.
- **Settings:** seed 3502; cadence 100 ms, overlapping, up to 21 in flight per journey (`ceil(blind limit / cadence) + 1`;
  at most 16 were in flight at once); blind limit 2000 ms; baseline limit 700 ms; Turn hold 150 s. Times are on the run's
  monotonic clock in ms.
- **Revision:** tested source `ac9782f25e400443477d7649b33350c965b1a9e0`, `main` `ac9782f` (#4035 later-press fix in it,
  after #4033, #4026, #4021 and #4023).
- **Placement:** `same host` (mode `local`; both sides' boot id `c4959cf8-61aa-4aed-b588-b6ccda00adee`, 4 CPUs, AMD
  EPYC 7763).
- **Identities, read from what ran:**
  - A (the owner): `sha256:2198046f21ed1c7e2c477dc91bb205c34618d1bec386bc73172745eb1156fdec`, build identity
    `g1727d9fd166263eedcc7db25`, 39 Server Actions, 214 static files.
  - B (the page candidate): `sha256:78b08414e2ad477774c99d3cdc9edb21d67a367cc3d925da2df279a80837051a`, identity
    `gfdb502d243f3a1e8f6c659e3`, 0/39 action ids shared with A, 20 of A's static files missing in B.
  - The repeat build of A: identity `g407cd188afc69dafb209d2cf`.
  - The Plan board Add-on (pinned, unchanged):
    `sha256:fa92e1904d7be6bd2d9415d0474a85f066c35671c4c300655e85f52219ff0768`, version 0.10.0.
  - The Engine, the published pinned release, unchanged:
    `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`;
    the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## Result by invariant

- **Matrix:** **291 pass, 0 fail, 1 inconclusive** (placement `same host`, allowed). All continuity windows passed with
  no failed answer, no closed connection, no wait over 2000 ms and no blind interval over 2000 ms. **Requests over
  2000 ms: none.** The longest single request wait was **1580 ms** (`member page, mismatched candidate, after an
  acknowledged write`) and the longest blind interval **953 ms**. The full matrix, windows, waits, attempts, effects and
  trigger-to-save timings are in the report.
- **Later press after the fault:** in all four `after an acknowledged write` cases the tab's later press aimed at a
  distinct third choice and got **502** (slow, unready, mismatched) or **504** (dead), never a 200 again; each answer was
  whole and the tab still had its record. In the mismatched case the recorded values were `before: 30`, `acknowledged:
  60`, `later: 120`, `readBack: 60`; the press was at 539717.7 ms, the candidate was told to drain at 539741.2 ms and the
  whole 502 answer was recorded at 539876.6 ms (settled at 547823.2 ms), so the answer was neither cut off nor left open
  by the drain. All four cases' per-answer `whole`, `bytes`, `recorded` and press/answer/drain times are in the evidence.
- **Fixtures:** all **85** expected broken fixtures recorded and caught (the 84 existing ones and the new rewind fixture
  `the acknowledged choice rewound after the route back`, caught as `1 lost, 0 duplicated`).
- **Baseline gate:** A alone answered within **125–338 ms** on all five journeys (limit 700 ms, 150–151 samples each);
  the dirty-baseline broken fixture was caught at 900 ms.
- **Cadence:** every journey probed every 100 ms or closer in all 23 windows (slowest median gap 100.3 ms, within 1.5×),
  up to 16 requests in flight; the thinned member-page broken fixture was caught at 398.5 ms.
- **Failover witness:** all 9 marked failover cases fell back and were witnessed; the no-failover broken fixture was
  caught.
- **Coherent pairs:** 4439 visits each served one coherent, allowed pair, including the voluntary refresh during the
  overlap (`generation B, 46 files, document 200`); the mixed-pair broken fixture was caught.
- **Trigger to save:** all 51 writes were saved once, after their trigger, in 6 journeys (the worst trigger to save was
  1888 ms, a comment through the Plan board gate; all journey timings are in the report).
- **Placement (allowed inconclusive):** the browser and probes ran on the same host as the install, judged apart by
  `separateClaims` and not part of the run's verdict.

## Earlier attempts on this ticket, kept separate

- **`0813419`**, Actions run 50995992622: NO-GO, one failure (`1 lost, 0 duplicated` on the candidate-acknowledged
  choice), reported in [`pair-handoff-closing-rerun.md`](pair-handoff-closing-rerun.md).
- **`b761aa1e`**, Actions run 50977874040: GO recorded in [`pair-handoff-final-rerun.md`](pair-handoff-final-rerun.md);
  it lacked the `GET //` guard, so the closing rerun followed.
- **`2332473e`**, Actions run 50967324573: NO-GO on one wait (2056 ms), coherent pairs passed with the voluntary-refresh
  fix.
- **`35958a48`** and the attempts before it: NO-GO, reported in
  [`pair-handoff-2000ms-rerun.md`](pair-handoff-2000ms-rerun.md) and [`pair-handoff-3755.md`](pair-handoff-3755.md).
- **#3527's integrated replay** (`662c179`): NO-GO, kept in [`pair-handoff-replay.md`](pair-handoff-replay.md).

---

**Judged again: GO**, 291 pass, 0 fail, 1 inconclusive.

## Where the browser and probes ran (#3755)

- **Placement:** same host

## Matrix by invariant

<details><summary><b>fail (0)</b></summary>

- none

</details>

<details><summary><b>inconclusive (1)</b></summary>

- placement: the browser and probes on another host than the install: the browser and probes ran on the same host as the install (one kernel): no separation is shown

</details>

<details><summary>pass (291)</summary>

- the run reached its end: the run reached its end
- placement control: the browser and probes on the install's own host: held back: the browser and probes ran on the same host as the install (one kernel): no separation is shown
- placement control: the browser and probes on a host not identified: held back: the driver's host was not identified: no separation is shown
- candidate start-up: first start, before traffic and while warming: no start-up effect in 62 samples; 4 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 124 samples; 9 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 55 samples; 36 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 516 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 229 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3161 ms for its answer, over 2000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 136 ms under the probes (at most 700 ms), 150 samples
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 728 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 296 ms
- broken fixture: service gap (member page): caught: a request waited 4078 ms for its answer, over 2000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 222 ms under the probes (at most 700 ms), 151 samples
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 719 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 357 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3223 ms for its answer, over 2000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 217 ms under the probes (at most 700 ms), 151 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 556 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 227 ms
- broken fixture: service gap (health): caught: a request waited 3135 ms for its answer, over 2000 ms
- baseline: health, A alone under the probes: A alone answered every request within 125 ms under the probes (at most 700 ms), 150 samples
- continuity: Plan board through the gate, warm-up to recovery: no error, no closed connection, longest blind interval 644 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 469 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 4180 ms for its answer, over 2000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 338 ms under the probes (at most 700 ms), 150 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- coherent pairs: probes, new tab and voluntary refresh: 4439 visits each served one coherent, allowed pair
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 19870 bytes, not A's whole 39741
- old tab: lazily loaded files of its own build: 214 files each their build's own bytes, and its deferred module ran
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
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 169 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 183 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 201 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 155 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 150 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 113 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 146 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 165 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 125 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 164 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 677 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 662 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 619 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 536 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 856 ms
- failure: slow candidate, during commit: routing: routed back to verified A 364 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 836 ms
- continuity: member page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 821 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 619 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 519 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 530 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 365 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 843 ms
- continuity: member page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 823 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 613 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 621 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 953 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 398 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 139 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 134 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 178 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 128 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 241 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 246 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 392 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 270 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 205 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 446 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 190 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 256 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 303 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 198 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 293 ms
- failure: unready candidate, during commit: routing: routed back to verified A 89 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 236 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 241 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 237 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 209 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 392 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 92 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 413 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 621 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 331 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 221 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 425 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 109 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 117 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 128 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 133 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 120 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 140 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 223 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 237 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 273 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 222 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 291 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 356 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 367 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 190 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 175 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 320 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 116 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 267 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 346 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 453 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 220 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 520 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 124 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 438 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 505 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 319 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 289 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 359 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 225 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- broken fixture: failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back: caught: 1 lost, 0 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 236 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 169 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 225 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 220 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 292 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 154 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 248 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 253 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 151 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 249 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 304 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 516 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 324 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 269 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 389 ms
- failure: dead candidate, during commit: routing: routed back to verified A 147 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 345 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 187 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 246 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 276 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 203 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 421 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 123 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 378 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 543 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 427 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 353 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 486 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 164 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 39 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 12 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 16 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 9 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 7 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 398.5 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 2219 | 0 | 0 | 100 | 516 | 600 |
| signed-out page, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 229 | 242 |
| member page, warm-up to recovery | pass | 2219 | 0 | 0 | 100 | 728 | 892 |
| member page, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 296 | 333 |
| Add-on API, warm-up to recovery | pass | 2219 | 0 | 0 | 100 | 719 | 886 |
| Add-on API, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 357 | 380 |
| health, warm-up to recovery | pass | 2219 | 0 | 0 | 100 | 556 | 547 |
| health, an unready candidate and a broken pin | pass | 108 | 0 | 0 | 100 | 227 | 231 |
| Plan board through the gate, warm-up to recovery | pass | 2219 | 0 | 0 | 100 | 644 | 1073 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 109 | 0 | 0 | 100 | 469 | 449 |
| signed-out page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 169 | 125 |
| member page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 183 | 175 |
| Add-on API, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 201 | 173 |
| health, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 155 | 105 |
| Plan board through the gate, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 150 | 162 |
| signed-out page, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 113 | 54 |
| member page, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 146 | 91 |
| Add-on API, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 165 | 134 |
| health, slow candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 125 | 43 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 164 | 122 |
| signed-out page, slow candidate, during commit | pass | 44 | 0 | 0 | 100 | 677 | 638 |
| member page, slow candidate, during commit | pass | 44 | 0 | 0 | 100 | 662 | 681 |
| Add-on API, slow candidate, during commit | pass | 45 | 0 | 0 | 100 | 619 | 623 |
| health, slow candidate, during commit | pass | 44 | 0 | 0 | 100 | 536 | 441 |
| Plan board through the gate, slow candidate, during commit | pass | 44 | 0 | 0 | 100 | 856 | 791 |
| signed-out page, slow candidate, immediately after commit | pass | 57 | 0 | 0 | 100 | 836 | 768 |
| member page, slow candidate, immediately after commit | pass | 58 | 0 | 0 | 100 | 821 | 788 |
| Add-on API, slow candidate, immediately after commit | pass | 58 | 0 | 0 | 100 | 619 | 541 |
| health, slow candidate, immediately after commit | pass | 57 | 0 | 0 | 100 | 519 | 424 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 59 | 0 | 0 | 100 | 530 | 643 |
| signed-out page, slow candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 843 | 788 |
| member page, slow candidate, after an acknowledged write | pass | 216 | 0 | 0 | 100 | 823 | 1064 |
| Add-on API, slow candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 613 | 804 |
| health, slow candidate, after an acknowledged write | pass | 215 | 0 | 0 | 100 | 621 | 630 |
| Plan board through the gate, slow candidate, after an acknowledged write | pass | 216 | 0 | 0 | 100 | 953 | 943 |
| signed-out page, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 139 | 117 |
| member page, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 134 | 134 |
| Add-on API, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 178 | 172 |
| health, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 128 | 100 |
| Plan board through the gate, unready candidate, before routing | pass | 24 | 0 | 0 | 100 | 241 | 228 |
| signed-out page, unready candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 246 | 374 |
| member page, unready candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 392 | 518 |
| Add-on API, unready candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 270 | 511 |
| health, unready candidate, between validation and commit | pass | 30 | 0 | 0 | 100 | 205 | 334 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 31 | 0 | 0 | 100 | 446 | 617 |
| signed-out page, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 190 | 267 |
| member page, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 256 | 400 |
| Add-on API, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 303 | 421 |
| health, unready candidate, during commit | pass | 37 | 0 | 0 | 100 | 198 | 202 |
| Plan board through the gate, unready candidate, during commit | pass | 38 | 0 | 0 | 100 | 293 | 522 |
| signed-out page, unready candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 236 | 223 |
| member page, unready candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 241 | 290 |
| Add-on API, unready candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 237 | 287 |
| health, unready candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 209 | 183 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 38 | 0 | 0 | 100 | 392 | 355 |
| signed-out page, unready candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 413 | 467 |
| member page, unready candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 621 | 854 |
| Add-on API, unready candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 331 | 512 |
| health, unready candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 221 | 326 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 199 | 0 | 0 | 100 | 425 | 623 |
| signed-out page, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 117 | 60 |
| member page, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 128 | 96 |
| Add-on API, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 133 | 95 |
| health, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 120 | 54 |
| Plan board through the gate, mismatched candidate, before routing | pass | 23 | 0 | 0 | 100 | 140 | 131 |
| signed-out page, mismatched candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 223 | 170 |
| member page, mismatched candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 237 | 218 |
| Add-on API, mismatched candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 273 | 242 |
| health, mismatched candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 222 | 162 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 291 | 265 |
| signed-out page, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 356 | 266 |
| member page, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 367 | 346 |
| Add-on API, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 190 | 223 |
| health, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 175 | 129 |
| Plan board through the gate, mismatched candidate, during commit | pass | 37 | 0 | 0 | 100 | 320 | 263 |
| signed-out page, mismatched candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 267 | 215 |
| member page, mismatched candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 346 | 353 |
| Add-on API, mismatched candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 453 | 394 |
| health, mismatched candidate, immediately after commit | pass | 36 | 0 | 0 | 100 | 220 | 186 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 37 | 0 | 0 | 100 | 520 | 456 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 438 | 1131 |
| member page, mismatched candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 505 | 1580 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 319 | 540 |
| health, mismatched candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 289 | 338 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 207 | 0 | 0 | 100 | 359 | 687 |
| signed-out page, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 236 | 187 |
| member page, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 169 | 250 |
| Add-on API, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 225 | 274 |
| health, dead candidate, before routing | pass | 33 | 0 | 0 | 100 | 220 | 162 |
| Plan board through the gate, dead candidate, before routing | pass | 32 | 0 | 0 | 100 | 292 | 359 |
| signed-out page, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 154 | 97 |
| member page, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 248 | 203 |
| Add-on API, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 253 | 191 |
| health, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 151 | 86 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 29 | 0 | 0 | 100 | 249 | 188 |
| signed-out page, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 304 | 515 |
| member page, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 516 | 588 |
| Add-on API, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 324 | 592 |
| health, dead candidate, during commit | pass | 47 | 0 | 0 | 100 | 269 | 477 |
| Plan board through the gate, dead candidate, during commit | pass | 48 | 0 | 0 | 100 | 389 | 685 |
| signed-out page, dead candidate, immediately after commit | pass | 43 | 0 | 0 | 100 | 187 | 371 |
| member page, dead candidate, immediately after commit | pass | 43 | 0 | 0 | 100 | 246 | 463 |
| Add-on API, dead candidate, immediately after commit | pass | 43 | 0 | 0 | 100 | 276 | 469 |
| health, dead candidate, immediately after commit | pass | 43 | 0 | 0 | 100 | 203 | 350 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 44 | 0 | 0 | 100 | 421 | 584 |
| signed-out page, dead candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 378 | 649 |
| member page, dead candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 543 | 711 |
| Add-on API, dead candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 427 | 738 |
| health, dead candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 353 | 639 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 208 | 0 | 0 | 100 | 486 | 811 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 150 | 136 | A alone answered every request within 136 ms under the probes (at most 700 ms), 150 samples |
| baseline: member page, A alone under the probes | pass | 151 | 222 | A alone answered every request within 222 ms under the probes (at most 700 ms), 151 samples |
| baseline: Add-on API, A alone under the probes | pass | 151 | 217 | A alone answered every request within 217 ms under the probes (at most 700 ms), 151 samples |
| baseline: health, A alone under the probes | pass | 150 | 125 | A alone answered every request within 125 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 150 | 338 | A alone answered every request within 338 ms under the probes (at most 700 ms), 150 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 12 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 16 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999993015 ms), up to 9 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.29999999998836 ms), up to 7 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 11 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 398.5 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 33 | before validation |  |  |  |  |  | 404 |  |  | 175 (200 A) |
| slow candidate, between validation and commit | 96 | between validation and commit |  |  |  |  |  | 404 |  |  | 91 (200 A) |
| slow candidate, during commit | 467 | during commit | 126–467 | gave no answer within 300 ms +364 | 1481–2243 | true | 200 contributor | 404 | fell back | fell back 20 | 681 (200 A) |
| slow candidate, immediately after commit | 1497 | after commit | 889–1150 | gave no answer within 300 ms +365 | 2509–3414 | true | 200 contributor | 404 | fell back | fell back 21 | 788 (200 A) |
| slow candidate, after an acknowledged write | 10101 | after commit | 1027–1156 | gave no answer within 300 ms +398 | 11177–12307 | true | 200 contributor | 404 | fell back | fell back 20 | 1064 (200 B) |
| unready candidate, before routing | 13 | before validation |  |  |  |  |  | 404 |  |  | 146 (200 A) |
| unready candidate, between validation and commit | 95 | between validation and commit |  |  |  |  |  | 404 |  |  | 518 (200 A) |
| unready candidate, during commit | 521 | during commit | 189–521 | gave no answer within 300 ms +89 | 624–1609 | true | 200 contributor | 404 | fell back | answered by the candidate 1, straight to A 3, fell back 2, outside the window 14 | 400 (200 A) |
| unready candidate, immediately after commit | 295 | after commit | 140–278 | gave no answer within 300 ms +92 | 937–1607 | true | 200 contributor | 404 | fell back | straight to A 17, fell back 3 | 290 (200 A) |
| unready candidate, after an acknowledged write | 8896 | after commit | 178–299 | gave no answer within 300 ms +109 | 9018–10212 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 3, straight to A 3, outside the window 13 | 854 (200 B) |
| mismatched candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 96 (200 A) |
| mismatched candidate, between validation and commit | 74 | between validation and commit |  |  |  |  |  | 404 |  |  | 218 (200 A) |
| mismatched candidate, during commit | 458 | during commit | 154–458 | its name names another container +116 | 593–1252 | true | 200 contributor | 404 |  |  | 346 (200 B) |
| mismatched candidate, immediately after commit | 260 | after commit | 124–243 | its name names another container +124 | 411–1232 | true | 200 contributor | 404 |  |  | 353 (200 A) |
| mismatched candidate, after an acknowledged write | 9561 | after commit | 139–259 | its name names another container +225 | 9827–11338 | true | 200 contributor | 404 |  |  | 1580 (200 B) |
| dead candidate, before routing | 664 | before validation |  |  |  |  |  | 404 |  |  | 250 (200 A) |
| dead candidate, between validation and commit | 602 | between validation and commit |  |  |  |  |  | 404 |  |  | 203 (200 A) |
| dead candidate, during commit | 1193 | during commit | 155–1193 | stopped +147 | 1341–2460 | true | 200 contributor | 404 | fell back | fell back 4, straight to A 33, outside the window 12 | 588 (200 A) |
| dead candidate, immediately after commit | 914 | after commit | 147–273 | stopped +123 | 1040–2134 | true | 200 contributor | 404 | fell back | straight to A 31, fell back 4, outside the window 13 | 463 (200 A) |
| dead candidate, after an acknowledged write | 9701 | after commit | 181–334 | stopped +164 | 9866–11489 | true | 200 contributor | 404 | fell back | fell back 4, straight to A 39, outside the window 11 | 711 (200 A) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 305 | 0 | 0 | 257 | 515 | 693 | 100 | 7 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 19 | 60 | 136 | 100 | 2 |
| signed-out page | warm-up, switch, owners and rollback | 2218 | 0 | 0 | 31 | 364 | 600 | 100 | 7 |
| signed-out page | unready candidate and broken pin | 108 | 0 | 0 | 16 | 138 | 242 | 100 | 3 |
| signed-out page | failure matrix (20 cases) | 3404 | 0 | 0 | 27 | 329 | 1131 | 100 | 12 |
| member page | baseline (A alone, no update) | 304 | 0 | 0 | 384 | 639 | 973 | 100 | 10 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 53 | 123 | 222 | 100 | 3 |
| member page | warm-up, switch, owners and rollback | 2218 | 0 | 0 | 77 | 521 | 892 | 100 | 9 |
| member page | unready candidate and broken pin | 109 | 0 | 0 | 47 | 212 | 333 | 100 | 4 |
| member page | failure matrix (20 cases) | 3404 | 0 | 0 | 65 | 484 | 1580 | 100 | 16 |
| Add-on API | baseline (A alone, no update) | 304 | 0 | 0 | 376 | 642 | 855 | 100 | 9 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 46 | 136 | 217 | 100 | 3 |
| Add-on API | warm-up, switch, owners and rollback | 2218 | 0 | 0 | 62 | 486 | 886 | 100 | 9 |
| Add-on API | unready candidate and broken pin | 108 | 0 | 0 | 37 | 214 | 380 | 100 | 4 |
| Add-on API | failure matrix (20 cases) | 3405 | 0 | 0 | 55 | 361 | 804 | 100 | 9 |
| health | baseline (A alone, no update) | 304 | 0 | 0 | 204 | 464 | 624 | 100 | 7 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 16 | 52 | 125 | 100 | 2 |
| health | warm-up, switch, owners and rollback | 2218 | 0 | 0 | 24 | 309 | 547 | 100 | 6 |
| health | unready candidate and broken pin | 108 | 0 | 0 | 12 | 127 | 231 | 100 | 3 |
| health | failure matrix (20 cases) | 3404 | 0 | 0 | 23 | 203 | 639 | 100 | 7 |
| Plan board through the gate | baseline (A alone, no update) | 304 | 0 | 0 | 512 | 756 | 1004 | 100 | 11 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 37 | 142 | 338 | 100 | 4 |
| Plan board through the gate | warm-up, switch, owners and rollback | 2218 | 0 | 0 | 74 | 618 | 1073 | 100 | 11 |
| Plan board through the gate | unready candidate and broken pin | 108 | 0 | 0 | 33 | 265 | 449 | 100 | 5 |
| Plan board through the gate | failure matrix (20 cases) | 3404 | 0 | 0 | 58 | 462 | 943 | 100 | 10 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 62 | 167 | 121 | 229 | 229 |
| a comment through the Plan board gate | 28 | 28 | 0 | 210 | 1923 | 173 | 716 | 1888 |
| a card description | 6 | 6 | 0 | 66 | 141 | 81 | 225 | 225 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 213 | 213 | 213 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 273 | 341 | 142 | 166 | 166 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 125 | 136 | 71 | 93 | 93 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 22821 | 200 | 167 | 1 | 126 |
| baseline | a comment through the Plan board gate | 23060 | 201 | 142 | 1 | 103 |
| baseline | a comment through the Plan board gate | 23203 | dropped, 201 | 75 | 1 | 59 |
| switch | a comment through the Plan board gate | 184227 | 201 | 1923 | 1 | 1888 |
| switch | a card description | 208811 | 200 | 77 | 1 | 49 |
| switch | a comment through the Plan board gate | 208888 | 201 | 70 | 1 | 47 |
| switch | a card move | 209039 | 200 | 89 | 1 | 60 |
| switch | a comment from the Plan board composer | 214637 | cut 201, whole |  | 1 | 213 |
| switch | a comment from the Plan board composer | 216453 | whole |  | 1 | 86 |
| failures | a comment through the Plan board gate | 320691 | 201 | 207 | 1 | 167 |
| failures | a comment through the Plan board gate | 332251 | 201 | 137 | 1 | 106 |
| failures | a comment through the Plan board gate | 343976 | 201 | 65 | 1 | 40 |
| failures | a comment through the Plan board gate | 359265 | 201 | 66 | 1 | 32 |
| failures | a comment through the Plan board gate | 380008 | lost, 201 | 153 | 1 | 79 |
| failures | a card description | 380008 | lost, 409 | 141 | 1 | 81 |
| failures | a card move | 380008 | lost, 200 | 71 | 1 | 79 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 383278 | 201 | 194 | 1 | 115 |
| failures | a comment through the Plan board gate | 383459 | 201 | 227 | 1 | 136 |
| failures | a comment sent twice at once under one key | 391920 | 201, 201 | 125 | 1 | 70 |
| failures | a comment through the Plan board gate | 404792 | 201 | 210 | 1 | 163 |
| failures | a comment through the Plan board gate | 418533 | 201 | 472 | 1 | 322 |
| failures | a comment through the Plan board gate | 432055 | 201 | 329 | 1 | 230 |
| failures | a comment through the Plan board gate | 445528 | 201 | 331 | 1 | 254 |
| failures | a comment through the Plan board gate | 464583 | lost, 201 | 57 | 1 | 301 |
| failures | a card description | 464583 | lost, 409 | 46 | 1 | 218 |
| failures | a card move | 464583 | lost, 200 | 42 | 1 | 198 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 467950 | 201 | 273 | 1 | 166 |
| failures | a comment through the Plan board gate | 467974 | 201 | 357 | 1 | 238 |
| failures | a comment sent twice at once under one key | 476184 | 201, 201 | 109 | 1 | 71 |
| failures | a comment through the Plan board gate | 489359 | 201 | 139 | 1 | 112 |
| failures | a comment through the Plan board gate | 495462 | 201 | 145 | 1 | 104 |
| failures | a comment through the Plan board gate | 502717 | 201 | 174 | 1 | 118 |
| failures | a comment through the Plan board gate | 516586 | 201 | 435 | 1 | 344 |
| failures | a comment through the Plan board gate | 536265 | lost, 201 | 47 | 1 | 196 |
| failures | a card description | 536265 | lost, 409 | 66 | 1 | 225 |
| failures | a card move | 536265 | lost, 200 | 49 | 1 | 229 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 539462 | 201 | 341 | 1 | 142 |
| failures | a comment through the Plan board gate | 539476 | 201 | 459 | 1 | 176 |
| failures | a comment sent twice at once under one key | 547878 | 201, 201 | 89 | 1 | 61 |
| failures | a comment through the Plan board gate | 561396 | 201 | 365 | 1 | 289 |
| failures | a comment through the Plan board gate | 574631 | 201 | 215 | 1 | 173 |
| failures | a comment through the Plan board gate | 588334 | 201 | 621 | 1 | 556 |
| failures | a comment through the Plan board gate | 604243 | 201 | 518 | 1 | 424 |
| failures | a comment through the Plan board gate | 623305 | lost, 201 | 99 | 1 | 73 |
| failures | a card description | 623305 | lost, 409 | 59 | 1 | 66 |
| failures | a card move | 623305 | lost, 200 | 39 | 1 | 121 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 626506 | 201 | 228 | 1 | 108 |
| failures | a comment through the Plan board gate | 627309 | 201 | 783 | 1 | 716 |
| failures | a comment sent twice at once under one key | 635645 | 201, 201 | 136 | 1 | 93 |
| broken fixtures | a card move | 681377 | 200 | 62 | 1 | 45 |
| broken fixtures | a card description | 689421 | 200 | 54 | 1 | 32 |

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
| baseline (A alone, no update) | (none failed) | web 1.07 (1.46); gtmworks-engine-first 0.53 (1.4); hungry_moore 0.49 (1.29); db 0.31 (0.49) | 169 / 130 / 0.94 | 24 / 22 / 0.24 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.81 (0.96); hungry_moore 0.42 (0.49); db 0.28 (0.54); runner chromium 0.26 (0.32) | 29 / 22 / 0.65 | 21 / 16 / 0.14 |

## The database's own account (#3755)

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.2 | 0.6 | 14.3 | 0.03 postgres 1× 165.6 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 2× 0.8 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 2× 0.8 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 2× 0.5 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p |
| the gate's start → the gate's end | 17.3 | 0.3 | 200.4 | 0.11 authenticated 174× 10.8 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.03 authenticated 524× 0.8 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 postgres 1× 288.2 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 authenticated 351× 0.5 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |
| after 5 s with nothing asked → the run's end, before the probes stop | 734 | 0.9 | 204 | 0.18 authenticated 7443× 17.8 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.03 authenticated 22270× 0.9 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 authenticated 14830× 0.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 36876× 0.2 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |

