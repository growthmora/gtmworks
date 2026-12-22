# Open-tab, board and Agent continuity across the pair handoff (#3505)

**Verdict of the evidence: GO.** On revision `d0f5235b3345d0bee21f89b5b8cbafbbe3175ceb` (branch `pc/gtmworks-3505`),
`./ci.sh install pair-handoff` ran to its end on GitHub Actions run
[51044612063](https://github.com/growthmora/gtmworks/actions/runs/51044612063) (`install-lane` job, artifact
`install-lane`) with no run error, caught all **95** expected broken fixtures, and judged **311 pass, 0 fail, 1
inconclusive**. The only inconclusive verdict is placement (`same host`), which is judged apart and allowed. The
compacted evidence is [`pair-continuity/evidence-d0f5235b.json`](pair-continuity/evidence-d0f5235b.json). This is
evidence for the ticket, not production activation; #3498 stays open.

```sh
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-continuity/evidence-d0f5235b.json            # every verdict
node scripts/pair-handoff-verdict.mjs docs/measurements/pair-continuity/evidence-d0f5235b.json --fixtures # every expected fixture
node scripts/pair-handoff-report.mjs docs/measurements/pair-continuity/evidence-d0f5235b.json              # the tables below
node --import ./tests/offline.mjs --test tests/pair-handoff-verdict.test.mjs tests/pair-handoff-failures.test.mjs tests/pair-handoff-report.test.mjs tests/pair-load.test.mjs tests/pair-probes.test.mjs
```

## What ran

- **Command:** `./ci.sh install pair-handoff` on a disposable isolated install with synthetic people, the Add-on's mail
  sent to a local sink and a throwaway handover secret. No outside delivery, production access, real data, credentials
  or spending. The published, pinned Engine was unchanged.
- **Settings:** seed 3502; cadence 100 ms overlapping (up to 21 in flight per journey); blind limit 2000 ms; baseline
  limit 700 ms; Turn hold 150 s; times on the run's monotonic clock in ms.
- **Revision:** tested source `d0f5235b3345d0bee21f89b5b8cbafbbe3175ceb`; main `d0f5235a` branch commits (`b86fe576`
  implementation plus `d75bc46e` old-evidence test expectation plus `d0f5235b` live-event expectation).
- **Placement:** `same host` (mode `local`; boot id `792a328c-d9d2-46b8-9c4a-7549b2da7bf0`, 4 CPUs, Intel Xeon
  Platinum 8573C), judged apart and allowed.
- **Identities, read from what ran:**
  - A (the owner): `sha256:cd491faba341ea111762675e24e82af5279f2432fdd0f4821074c8c74f0b1e07`, build identity
    `gaaa28d4c5aa8dac235a6f5ef`, 39 Server Actions, 214 static files.
  - B (the page candidate): `sha256:e9f84e7d827af53e4a2482ff94fbbc70fa9146c03ca072e77065a2cce43df99d`, identity
    `ge4c0e568ccd3eef4bdf3b6a1`, 0/39 action ids shared with A, 20 of A's static files missing in B.
  - The repeat build of A: identity `g0ab07354dec9d4c3526b776b`.
  - The Plan board Add-on (pinned, unchanged): `sha256:ee2d6554e8dac215b4d1f80102afa457467da207ee474ee365efc20dfb235228`,
    version 0.10.0.
  - The Engine, the published pinned release, unchanged:
    `sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`.
  - The worker, A's image; the gateway `sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284`;
    the database `sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00`.

## Result by invariant

- **Matrix:** **311 pass, 0 fail, 1 inconclusive** (placement `same host`, allowed). All 110 continuity windows passed with
  no failed answer, no closed connection, no wait over 2000 ms and no blind interval over 2000 ms. The longest single
  request wait was **757 ms** (`member page, slow candidate, immediately after commit`); the longest blind interval was
  **788 ms** in the same window. Baselines of A alone answered within **55–111 ms** under the probes (limit 700 ms).
- **Cadence:** every journey probed at or within 1.5× of 100 ms in all 23 windows; the slowest median gap was **100.4 ms**;
  up to 17 requests in flight. The thinned member-page broken fixture was caught.
- **Coherent pairs:** **3533** visits each served one coherent, allowed pair, including the new tab and the voluntary
  refresh across the switch; the mixed-pair fixture was caught.
- **Open-tab continuity (#3505):** the old tab's hashed board files (10 file fetches) were served with the Add-on's own
  bytes in both overlap and rollback; the service worker stayed registered, activated, same scope and same script digest
  before, during and after; the old tab's draft, marker, lazily loaded app files, APIs and Server Actions were kept and
  saved exactly once, and the candidate-era tab kept working on B after rollback.
- **Refresh choice (#3505):** on the board tab the offer was hidden before any version change, appeared only on a newer
  Add-on hello (`0.11.0`), was withdrawn on rollback (`0.10.0`) and stayed hidden for an older Add-on (`0.9.0`); there
  was no reload (`0`), no modal, no layout shift (`0 px`), and the marker and unsaved comment draft survived every phase.
  The `update-ready` surface offers Reload only after the host confirmed the new version and offers none for a failed or
  rolled-back one (component test).
- **Two Members and a board Agent (#3505):** the second Member's comment and new list, and the board Agent's comment and
  move, were each stored once and read back from the database and API; both Members' fresh live streams received the same
  four activity events (`22,23,24,25`) once, in order; history named the Member as a person and the Agent as itself
  (author and Agent both the Agent id) on comments and move.
- **Revoked access and client markers (#3505):** the second Member was added to the private board (read `200`), opened a
  board socket, then was removed: the read became `404` and the open socket closed. A Member sending spoofed
  `x-gtmworks-person`/`x-gtmworks-role`/`x-gtmworks-agent` headers was still refused the private board; the widened-access
  fixture was caught.
- **Screen safe transfer (#3505):** the Owner gave control back, the second Member took it, the Engine lease named a
  person (`human`), and the previous holder's next claim was refused (`secondRefused: true`); the dual-claim and
  closed-socket fixtures were caught.
- **Retention and ownership:** the candidate served its open candidate-era tab **68.2 s** after rollback and was not
  retired while that tab was open; the retirement-on-timer fixture was caught. One worker, one owner per stateful piece,
  no candidate effects at warm-up, queued work, due timer, callback, mail and Turns/streams each reached their one owner
  once; the competing same-key writes were serialized by the one owner; the later-press and rewind fixtures were caught.
- **Trigger to save:** all **51** writes saved once after their trigger in 6 journeys; the worst trigger-to-save was
  **724.1 ms** (a comment through the Plan board gate); per-journey and per-write timings are in the report.
- **Fixtures:** all **95** expected broken fixtures recorded and caught; no run error. The earlier attempt on `b86fe576`
  (run 51035149629) is kept separate: **309 pass, 1 fail, 2 inconclusive**, the failure being the harness's expected
  live-event id list missing the board Agent's new move (fixed in `d0f5235b`).

---

**Judged again: GO**, 311 pass, 0 fail, 1 inconclusive.

## Where the browser and probes ran (#3755)

- **Placement:** same host

## Matrix by invariant

<details><summary><b>fail (0)</b></summary>

- none

</details>

<details><summary><b>inconclusive (1)</b></summary>

- placement: the browser and probes on another host than the install: the browser and probes ran on the same host as the install (one kernel): no separation is shown

</details>

<details><summary>pass (311)</summary>

- the run reached its end: the run reached its end
- placement control: the browser and probes on the install's own host: held back: the browser and probes ran on the same host as the install (one kernel): no separation is shown
- placement control: the browser and probes on a host not identified: held back: the driver's host was not identified: no separation is shown
- candidate start-up: first start, before traffic and while warming: no start-up effect in 74 samples; 5 private reads, all reads
- candidate start-up: repeated starts: no start-up effect in 147 samples; 9 private reads, all reads
- candidate start-up: private signed-in checks: no start-up effect in 63 samples; 34 private reads, all reads; home and account each reached signed in on the candidate
- continuity: signed-out page, warm-up to recovery: no error, no closed connection, longest blind interval 385 ms
- continuity: signed-out page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 118 ms
- broken fixture: service gap (signed-out page): caught: a request waited 3034 ms for its answer, over 2000 ms
- baseline: signed-out page, A alone under the probes: A alone answered every request within 55 ms under the probes (at most 700 ms), 150 samples
- continuity: member page, warm-up to recovery: no error, no closed connection, longest blind interval 475 ms
- continuity: member page, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 145 ms
- broken fixture: service gap (member page): caught: a request waited 3187 ms for its answer, over 2000 ms
- baseline: member page, A alone under the probes: A alone answered every request within 98 ms under the probes (at most 700 ms), 151 samples
- continuity: Add-on API, warm-up to recovery: no error, no closed connection, longest blind interval 351 ms
- continuity: Add-on API, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 137 ms
- broken fixture: service gap (Add-on API): caught: a request waited 3468 ms for its answer, over 2000 ms
- baseline: Add-on API, A alone under the probes: A alone answered every request within 98 ms under the probes (at most 700 ms), 151 samples
- continuity: health, warm-up to recovery: no error, no closed connection, longest blind interval 282 ms
- continuity: health, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 120 ms
- broken fixture: service gap (health): caught: a request waited 3019 ms for its answer, over 2000 ms
- baseline: health, A alone under the probes: A alone answered every request within 62 ms under the probes (at most 700 ms), 150 samples
- continuity: Plan board through the gate, warm-up to recovery: no error, no closed connection, longest blind interval 299 ms
- continuity: Plan board through the gate, an unready candidate and a broken pin: no error, no closed connection, longest blind interval 163 ms
- broken fixture: service gap (Plan board through the gate): caught: a request waited 3706 ms for its answer, over 2000 ms
- baseline: Plan board through the gate, A alone under the probes: A alone answered every request within 111 ms under the probes (at most 700 ms), 150 samples
- broken fixture: a dirty baseline, A alone waiting over the limit: caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host
- broken fixture: a candidate started as a second owner: caught: 5 start-up effects with no traffic routed to the candidate
- coherent pairs: probes, new tab and voluntary refresh: 3533 visits each served one coherent, allowed pair
- broken fixture: mixed pair: caught: 1 of 1 visits were not one coherent pair
- build identities: repeat and changed builds each distinct: 3 builds, each with an identity of its own
- broken fixture: two builds under one identity: caught: 1 pairs of builds share an identity
- old tab: delayed replies across the switch, of its own build: the file and the RSC read each crossed the commit, sent to A and answered whole with A's bytes
- broken fixture: a delayed reply cut short: caught: the RSC read is 19914 bytes, not A's whole 39828
- old tab: lazily loaded files of its own build: 214 files each their build's own bytes, and its deferred module ran
- old tab: API after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after the switch: 2 effects each read back exactly once
- old tab: Server Action saved exactly once after rollback: 1 effects each read back exactly once
- old tab: no forced navigation after its Server Action: the tab kept its document
- old tab: no forced navigation on an in-app move after the switch: the tab kept its document
- old tab: draft kept across the switch, its Server Action and rollback: the tab kept its document
- old tab: hashed board assets of the board page: 10 files each their build's own bytes
- broken fixture: hashed board assets from another build: caught: 1 of 10 files were not their build's own bytes
- old tab: service worker kept across the switch and rollback: the service worker stayed registered with the same scope and bytes through the switch and rollback
- broken fixture: the service worker was lost: caught: the service worker was not registered in during
- board page: refresh choice only on readiness, withdrawn on rollback, no forced reload or layout shift: the refresh choice appeared only for a later ready Add-on, withdrew on rollback, and forced no reload, modal or shift
- broken fixture: the refresh choice stayed after rollback: caught: rollback: offer true, expected false
- broken fixture: a newer version reloaded the board page: caught: newer: the page reloaded
- board page: the two Members' live streams each carried every event once, in order: 4 live events each received once, in order
- board page: the second Member's live stream carried every event once, in order: 4 live events each received once, in order
- broken fixture: a live event missed the second Member's tab: caught: 1 live events missing
- two Members and a board Agent: list, comments and move kept once: 4 effects each read back exactly once
- broken fixture: a Member's comment stored twice: caught: 0 lost, 1 duplicated
- two Members and a board Agent: each act and history entry names its own actor: 5 acts and history entries each named their own actor
- broken fixture: an Agent's act recorded as another actor: caught: 1 acts or history entries named another actor
- revoked access: a removed Member's read and socket are refused: 1 reads each moved from allowed to refused, with the open socket closed
- broken fixture: a removed Member still read the board: caught: 1 revoked reads were not refused after the removal
- Screen control: safe transfer to the second Member after the Owner gave it back: control transferred safely from the Owner to the second Member, with the previous holder refused
- broken fixture: a Screen transfer left two holders: caught: the previous holder's claim was not refused while the new holder held control
- candidate kept for its open tab, not retired on elapsed time: the candidate still served its open document after 68199 ms
- broken fixture: candidate retired on a timer with its tab open: caught: the candidate was retired while its document was still open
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
- board stream on A: every move once, in order, across generations: 8 live events each received once, in order
- broken fixture: missing live event: caught: 1 live events missing
- single owners: gateway, web A, worker, Add-on, Engine, database: gateway, web, worker, addon, engine, db unchanged
- database: roles, grants and migrations unchanged: roles, migrations, addonMigrations, grants, subscriptions unchanged
- one worker, never a second: workers unchanged
- one Turn socket owner while B warms: turnSocketsOnB unchanged
- access: the private board stays refused: 5 denied reads stayed refused
- broken fixture: widened access: caught: 1 denied reads changed
- routing gate: a ready, pinned candidate accepted; an unready one and a broken pin refused: 3 attempts each accepted or refused as they should be
- continuity: signed-out page, slow candidate, before routing: no error, no closed connection, longest blind interval 107 ms
- continuity: member page, slow candidate, before routing: no error, no closed connection, longest blind interval 135 ms
- continuity: Add-on API, slow candidate, before routing: no error, no closed connection, longest blind interval 128 ms
- continuity: health, slow candidate, before routing: no error, no closed connection, longest blind interval 114 ms
- continuity: Plan board through the gate, slow candidate, before routing: no error, no closed connection, longest blind interval 114 ms
- failure: slow candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: slow candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 103 ms
- continuity: member page, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 111 ms
- continuity: Add-on API, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 115 ms
- continuity: health, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 107 ms
- continuity: Plan board through the gate, slow candidate, between validation and commit: no error, no closed connection, longest blind interval 147 ms
- failure: slow candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: slow candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: slow candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, during commit: no error, no closed connection, longest blind interval 571 ms
- continuity: member page, slow candidate, during commit: no error, no closed connection, longest blind interval 590 ms
- continuity: Add-on API, slow candidate, during commit: no error, no closed connection, longest blind interval 270 ms
- continuity: health, slow candidate, during commit: no error, no closed connection, longest blind interval 356 ms
- continuity: Plan board through the gate, slow candidate, during commit: no error, no closed connection, longest blind interval 481 ms
- failure: slow candidate, during commit: routing: routed back to verified A 352 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: slow candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 549 ms
- continuity: member page, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 788 ms
- continuity: Add-on API, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 370 ms
- continuity: health, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 455 ms
- continuity: Plan board through the gate, slow candidate, immediately after commit: no error, no closed connection, longest blind interval 643 ms
- failure: slow candidate, immediately after commit: routing: routed back to verified A 395 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, immediately after commit: work in flight: 5 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, immediately after commit: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, immediately after commit: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, immediately after commit: work in flight: caught: 1 of 5 requests in flight were interrupted, resent or lost
- continuity: signed-out page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 550 ms
- continuity: member page, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 681 ms
- continuity: Add-on API, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 523 ms
- continuity: health, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 435 ms
- continuity: Plan board through the gate, slow candidate, after an acknowledged write: no error, no closed connection, longest blind interval 472 ms
- failure: slow candidate, after an acknowledged write: routing: routed back to verified A 346 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: slow candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: slow candidate, after an acknowledged write: work in flight: 6 requests in flight: every read answered, no write resent or lost
- failure: slow candidate, after an acknowledged write: a write in flight on the candidate at the fault: its connection had received the first part of it before the fault and the rest after it
- broken fixture: failure: slow candidate, after an acknowledged write: a write sent only after the fault: caught: its bytes left after the fault: no write was in flight on the candidate at it
- broken fixture: failure: slow candidate, after an acknowledged write: work in flight: caught: 1 of 6 requests in flight were interrupted, resent or lost
- failure: slow candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: slow candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, unready candidate, before routing: no error, no closed connection, longest blind interval 107 ms
- continuity: member page, unready candidate, before routing: no error, no closed connection, longest blind interval 117 ms
- continuity: Add-on API, unready candidate, before routing: no error, no closed connection, longest blind interval 117 ms
- continuity: health, unready candidate, before routing: no error, no closed connection, longest blind interval 104 ms
- continuity: Plan board through the gate, unready candidate, before routing: no error, no closed connection, longest blind interval 110 ms
- failure: unready candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: unready candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 188 ms
- continuity: member page, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 198 ms
- continuity: Add-on API, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 245 ms
- continuity: health, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 188 ms
- continuity: Plan board through the gate, unready candidate, between validation and commit: no error, no closed connection, longest blind interval 242 ms
- failure: unready candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: unready candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: unready candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, during commit: no error, no closed connection, longest blind interval 157 ms
- continuity: member page, unready candidate, during commit: no error, no closed connection, longest blind interval 250 ms
- continuity: Add-on API, unready candidate, during commit: no error, no closed connection, longest blind interval 262 ms
- continuity: health, unready candidate, during commit: no error, no closed connection, longest blind interval 143 ms
- continuity: Plan board through the gate, unready candidate, during commit: no error, no closed connection, longest blind interval 238 ms
- failure: unready candidate, during commit: routing: routed back to verified A 102 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 218 ms
- continuity: member page, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 285 ms
- continuity: Add-on API, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 328 ms
- continuity: health, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 182 ms
- continuity: Plan board through the gate, unready candidate, immediately after commit: no error, no closed connection, longest blind interval 388 ms
- failure: unready candidate, immediately after commit: routing: routed back to verified A 114 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 211 ms
- continuity: member page, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 272 ms
- continuity: Add-on API, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 200 ms
- continuity: health, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 149 ms
- continuity: Plan board through the gate, unready candidate, after an acknowledged write: no error, no closed connection, longest blind interval 351 ms
- failure: unready candidate, after an acknowledged write: routing: routed back to verified A 73 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: unready candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: unready candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: unready candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: unready candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: unready candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- continuity: signed-out page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 135 ms
- continuity: member page, mismatched candidate, before routing: no error, no closed connection, longest blind interval 160 ms
- continuity: Add-on API, mismatched candidate, before routing: no error, no closed connection, longest blind interval 143 ms
- continuity: health, mismatched candidate, before routing: no error, no closed connection, longest blind interval 135 ms
- continuity: Plan board through the gate, mismatched candidate, before routing: no error, no closed connection, longest blind interval 146 ms
- failure: mismatched candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: mismatched candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 121 ms
- continuity: member page, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 144 ms
- continuity: Add-on API, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 142 ms
- continuity: health, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 129 ms
- continuity: Plan board through the gate, mismatched candidate, between validation and commit: no error, no closed connection, longest blind interval 173 ms
- failure: mismatched candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: mismatched candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: mismatched candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 264 ms
- continuity: member page, mismatched candidate, during commit: no error, no closed connection, longest blind interval 283 ms
- continuity: Add-on API, mismatched candidate, during commit: no error, no closed connection, longest blind interval 131 ms
- continuity: health, mismatched candidate, during commit: no error, no closed connection, longest blind interval 135 ms
- continuity: Plan board through the gate, mismatched candidate, during commit: no error, no closed connection, longest blind interval 136 ms
- failure: mismatched candidate, during commit: routing: routed back to verified A 61 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 168 ms
- continuity: member page, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 172 ms
- continuity: Add-on API, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 208 ms
- continuity: health, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 154 ms
- continuity: Plan board through the gate, mismatched candidate, immediately after commit: no error, no closed connection, longest blind interval 299 ms
- failure: mismatched candidate, immediately after commit: routing: routed back to verified A 71 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 169 ms
- continuity: member page, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 222 ms
- continuity: Add-on API, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 243 ms
- continuity: health, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 200 ms
- continuity: Plan board through the gate, mismatched candidate, after an acknowledged write: no error, no closed connection, longest blind interval 299 ms
- failure: mismatched candidate, after an acknowledged write: routing: routed back to verified A 84 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: mismatched candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: mismatched candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: mismatched candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- broken fixture: failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back: caught: 1 lost, 0 duplicated
- continuity: signed-out page, dead candidate, before routing: no error, no closed connection, longest blind interval 117 ms
- continuity: member page, dead candidate, before routing: no error, no closed connection, longest blind interval 142 ms
- continuity: Add-on API, dead candidate, before routing: no error, no closed connection, longest blind interval 133 ms
- continuity: health, dead candidate, before routing: no error, no closed connection, longest blind interval 118 ms
- continuity: Plan board through the gate, dead candidate, before routing: no error, no closed connection, longest blind interval 178 ms
- failure: dead candidate, before routing: routing: old service intact: the candidate refused by the gate, nothing routed to it
- broken fixture: failure: dead candidate, before routing: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, before routing: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, before routing: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 141 ms
- continuity: member page, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 163 ms
- continuity: Add-on API, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 157 ms
- continuity: health, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 146 ms
- continuity: Plan board through the gate, dead candidate, between validation and commit: no error, no closed connection, longest blind interval 149 ms
- failure: dead candidate, between validation and commit: routing: old service intact: the candidate refused just before the commit, nothing routed to it
- broken fixture: failure: dead candidate, between validation and commit: routing: caught: 1 requests reached a candidate that was never routed
- failure: dead candidate, between validation and commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, between validation and commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, during commit: no error, no closed connection, longest blind interval 121 ms
- continuity: member page, dead candidate, during commit: no error, no closed connection, longest blind interval 171 ms
- continuity: Add-on API, dead candidate, during commit: no error, no closed connection, longest blind interval 147 ms
- continuity: health, dead candidate, during commit: no error, no closed connection, longest blind interval 138 ms
- continuity: Plan board through the gate, dead candidate, during commit: no error, no closed connection, longest blind interval 200 ms
- failure: dead candidate, during commit: routing: routed back to verified A 64 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, during commit: routing: caught: routed back, but A was not seen serving new visits
- broken fixture: a kill during the commit fired before it took effect: caught: the fault landed 223 ms before the commit took effect, so the commit was not tested
- failure: dead candidate, during commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, during commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 207 ms
- continuity: member page, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 251 ms
- continuity: Add-on API, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 267 ms
- continuity: health, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 191 ms
- continuity: Plan board through the gate, dead candidate, immediately after commit: no error, no closed connection, longest blind interval 215 ms
- failure: dead candidate, immediately after commit: routing: routed back to verified A 61 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, immediately after commit: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, immediately after commit: work in flight: 3 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, immediately after commit: work in flight: caught: 1 of 3 requests in flight were interrupted, resent or lost
- continuity: signed-out page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 243 ms
- continuity: member page, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 261 ms
- continuity: Add-on API, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 171 ms
- continuity: health, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 157 ms
- continuity: Plan board through the gate, dead candidate, after an acknowledged write: no error, no closed connection, longest blind interval 232 ms
- failure: dead candidate, after an acknowledged write: routing: routed back to verified A 70 ms after the fault, the Plan board gate answering through the owner
- broken fixture: failure: dead candidate, after an acknowledged write: routing: caught: routed back, but A was not seen serving new visits
- failure: dead candidate, after an acknowledged write: work in flight: 4 requests in flight: every read answered, no write resent or lost
- broken fixture: failure: dead candidate, after an acknowledged write: work in flight: caught: 1 of 4 requests in flight were interrupted, resent or lost
- failure: dead candidate, after an acknowledged write: writes across the failure exactly once: 7 effects each read back exactly once
- broken fixture: failure: dead candidate, after an acknowledged write: writes across the failure exactly once: caught: 0 lost, 1 duplicated
- failures: the Turns, streams and a queued job in flight across every case, each with its one owner: 20 deliveries each reached their one owner, once
- failures: the Plan board gate and the denied board through every case: 20 denied reads stayed refused
- broken fixture: no per-request failover, a dead candidate leaves pages unanswered: caught: 35 probe answers failed
- broken fixture: no per-request failover, the marked reads tried on the dead candidate alone: caught: a marked read after the fault was tried on the failed candidate and not answered by A
- broken fixture: a write resent to A after the candidate failed: caught: 1 of 1 requests in flight were interrupted, resent or lost
- cadence: signed-out page, every window: every 100 ms or closer in 23 windows (the slowest 100.10000000003492 ms), up to 6 requests in flight at once
- cadence: member page, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 8 requests in flight at once
- cadence: Add-on API, every window: every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 5 requests in flight at once
- cadence: health, every window: every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 4 requests in flight at once
- cadence: Plan board through the gate, every window: every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 6 requests in flight at once
- broken fixture: the member page probed at a third of the cadence: caught: the probe ran every 398.29999999999563 ms in the baseline gate, over 1.5 x the 100 ms asked
- trigger to save: every write saved once, after its trigger: 51 writes saved once each, after their trigger, in 6 journeys
- broken fixture: a write timed by another write's row: caught: 1 writes were saved before they were triggered: each was timed by another write's row
- identities: revision, both apps' images and builds, the pinned Add-on, Engine, worker and gateway: 14 identities recorded

</details>

<details><summary>Continuity by journey and window (samples, errors, closed, median gap ms, longest blind ms, longest wait ms)</summary>

| observation | verdict | samples | errors | closed | median gap ms | longest blind ms | longest wait ms |
|---|---|---|---|---|---|---|---|
| signed-out page, warm-up to recovery | pass | 1765 | 0 | 0 | 100 | 385 | 338 |
| signed-out page, an unready candidate and a broken pin | pass | 105 | 0 | 0 | 100 | 118 | 34 |
| member page, warm-up to recovery | pass | 1765 | 0 | 0 | 100 | 475 | 468 |
| member page, an unready candidate and a broken pin | pass | 106 | 0 | 0 | 100 | 145 | 85 |
| Add-on API, warm-up to recovery | pass | 1765 | 0 | 0 | 100 | 351 | 311 |
| Add-on API, an unready candidate and a broken pin | pass | 106 | 0 | 0 | 100 | 137 | 70 |
| health, warm-up to recovery | pass | 1765 | 0 | 0 | 100 | 282 | 195 |
| health, an unready candidate and a broken pin | pass | 105 | 0 | 0 | 100 | 120 | 38 |
| Plan board through the gate, warm-up to recovery | pass | 1766 | 0 | 0 | 100 | 299 | 399 |
| Plan board through the gate, an unready candidate and a broken pin | pass | 106 | 0 | 0 | 100 | 163 | 90 |
| signed-out page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 107 | 76 |
| member page, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 135 | 138 |
| Add-on API, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 128 | 133 |
| health, slow candidate, before routing | pass | 23 | 0 | 0 | 100 | 114 | 82 |
| Plan board through the gate, slow candidate, before routing | pass | 24 | 0 | 0 | 100 | 114 | 169 |
| signed-out page, slow candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 103 | 12 |
| member page, slow candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 111 | 59 |
| Add-on API, slow candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 115 | 73 |
| health, slow candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 107 | 18 |
| Plan board through the gate, slow candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 147 | 75 |
| signed-out page, slow candidate, during commit | pass | 37 | 0 | 0 | 100 | 571 | 478 |
| member page, slow candidate, during commit | pass | 38 | 0 | 0 | 100 | 590 | 516 |
| Add-on API, slow candidate, during commit | pass | 38 | 0 | 0 | 100 | 270 | 310 |
| health, slow candidate, during commit | pass | 37 | 0 | 0 | 100 | 356 | 262 |
| Plan board through the gate, slow candidate, during commit | pass | 37 | 0 | 0 | 100 | 481 | 406 |
| signed-out page, slow candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 549 | 504 |
| member page, slow candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 788 | 757 |
| Add-on API, slow candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 370 | 445 |
| health, slow candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 455 | 361 |
| Plan board through the gate, slow candidate, immediately after commit | pass | 49 | 0 | 0 | 100 | 643 | 570 |
| signed-out page, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 550 | 456 |
| member page, slow candidate, after an acknowledged write | pass | 203 | 0 | 0 | 100 | 681 | 670 |
| Add-on API, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 523 | 441 |
| health, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 435 | 338 |
| Plan board through the gate, slow candidate, after an acknowledged write | pass | 204 | 0 | 0 | 100 | 472 | 512 |
| signed-out page, unready candidate, before routing | pass | 22 | 0 | 0 | 100 | 107 | 29 |
| member page, unready candidate, before routing | pass | 22 | 0 | 0 | 100 | 117 | 80 |
| Add-on API, unready candidate, before routing | pass | 22 | 0 | 0 | 100 | 117 | 74 |
| health, unready candidate, before routing | pass | 22 | 0 | 0 | 100 | 104 | 35 |
| Plan board through the gate, unready candidate, before routing | pass | 23 | 0 | 0 | 100 | 110 | 73 |
| signed-out page, unready candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 188 | 96 |
| member page, unready candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 198 | 143 |
| Add-on API, unready candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 245 | 169 |
| health, unready candidate, between validation and commit | pass | 23 | 0 | 0 | 100 | 188 | 94 |
| Plan board through the gate, unready candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 242 | 177 |
| signed-out page, unready candidate, during commit | pass | 32 | 0 | 0 | 100 | 157 | 101 |
| member page, unready candidate, during commit | pass | 33 | 0 | 0 | 100 | 250 | 195 |
| Add-on API, unready candidate, during commit | pass | 33 | 0 | 0 | 100 | 262 | 186 |
| health, unready candidate, during commit | pass | 32 | 0 | 0 | 100 | 143 | 73 |
| Plan board through the gate, unready candidate, during commit | pass | 33 | 0 | 0 | 100 | 238 | 227 |
| signed-out page, unready candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 218 | 149 |
| member page, unready candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 285 | 253 |
| Add-on API, unready candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 328 | 253 |
| health, unready candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 182 | 133 |
| Plan board through the gate, unready candidate, immediately after commit | pass | 33 | 0 | 0 | 100 | 388 | 323 |
| signed-out page, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 211 | 144 |
| member page, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 272 | 280 |
| Add-on API, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 200 | 212 |
| health, unready candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 149 | 112 |
| Plan board through the gate, unready candidate, after an acknowledged write | pass | 195 | 0 | 0 | 100 | 351 | 282 |
| signed-out page, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 135 | 47 |
| member page, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 160 | 95 |
| Add-on API, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 143 | 81 |
| health, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 135 | 44 |
| Plan board through the gate, mismatched candidate, before routing | pass | 22 | 0 | 0 | 100 | 146 | 85 |
| signed-out page, mismatched candidate, between validation and commit | pass | 21 | 0 | 0 | 100 | 121 | 38 |
| member page, mismatched candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 144 | 83 |
| Add-on API, mismatched candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 142 | 75 |
| health, mismatched candidate, between validation and commit | pass | 21 | 0 | 0 | 100 | 129 | 43 |
| Plan board through the gate, mismatched candidate, between validation and commit | pass | 22 | 0 | 0 | 100 | 173 | 98 |
| signed-out page, mismatched candidate, during commit | pass | 31 | 0 | 0 | 100 | 264 | 182 |
| member page, mismatched candidate, during commit | pass | 31 | 0 | 0 | 100 | 283 | 233 |
| Add-on API, mismatched candidate, during commit | pass | 31 | 0 | 0 | 100 | 131 | 73 |
| health, mismatched candidate, during commit | pass | 31 | 0 | 0 | 100 | 135 | 53 |
| Plan board through the gate, mismatched candidate, during commit | pass | 32 | 0 | 0 | 100 | 136 | 87 |
| signed-out page, mismatched candidate, immediately after commit | pass | 30 | 0 | 0 | 100 | 168 | 89 |
| member page, mismatched candidate, immediately after commit | pass | 31 | 0 | 0 | 100 | 172 | 188 |
| Add-on API, mismatched candidate, immediately after commit | pass | 30 | 0 | 0 | 100 | 208 | 156 |
| health, mismatched candidate, immediately after commit | pass | 30 | 0 | 0 | 100 | 154 | 74 |
| Plan board through the gate, mismatched candidate, immediately after commit | pass | 30 | 0 | 0 | 100 | 299 | 237 |
| signed-out page, mismatched candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 169 | 191 |
| member page, mismatched candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 222 | 273 |
| Add-on API, mismatched candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 243 | 375 |
| health, mismatched candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 200 | 186 |
| Plan board through the gate, mismatched candidate, after an acknowledged write | pass | 194 | 0 | 0 | 100 | 299 | 414 |
| signed-out page, dead candidate, before routing | pass | 24 | 0 | 0 | 100 | 117 | 28 |
| member page, dead candidate, before routing | pass | 25 | 0 | 0 | 100 | 142 | 67 |
| Add-on API, dead candidate, before routing | pass | 25 | 0 | 0 | 100 | 133 | 60 |
| health, dead candidate, before routing | pass | 24 | 0 | 0 | 100 | 118 | 24 |
| Plan board through the gate, dead candidate, before routing | pass | 24 | 0 | 0 | 100 | 178 | 107 |
| signed-out page, dead candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 141 | 48 |
| member page, dead candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 163 | 94 |
| Add-on API, dead candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 157 | 79 |
| health, dead candidate, between validation and commit | pass | 24 | 0 | 0 | 100 | 146 | 50 |
| Plan board through the gate, dead candidate, between validation and commit | pass | 25 | 0 | 0 | 100 | 149 | 72 |
| signed-out page, dead candidate, during commit | pass | 34 | 0 | 0 | 100 | 121 | 45 |
| member page, dead candidate, during commit | pass | 35 | 0 | 0 | 100 | 171 | 108 |
| Add-on API, dead candidate, during commit | pass | 34 | 0 | 0 | 100 | 147 | 101 |
| health, dead candidate, during commit | pass | 34 | 0 | 0 | 100 | 138 | 46 |
| Plan board through the gate, dead candidate, during commit | pass | 34 | 0 | 0 | 100 | 200 | 153 |
| signed-out page, dead candidate, immediately after commit | pass | 33 | 0 | 0 | 100 | 207 | 124 |
| member page, dead candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 251 | 197 |
| Add-on API, dead candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 267 | 216 |
| health, dead candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 191 | 111 |
| Plan board through the gate, dead candidate, immediately after commit | pass | 34 | 0 | 0 | 100 | 215 | 229 |
| signed-out page, dead candidate, after an acknowledged write | pass | 198 | 0 | 0 | 100 | 243 | 163 |
| member page, dead candidate, after an acknowledged write | pass | 198 | 0 | 0 | 100 | 261 | 223 |
| Add-on API, dead candidate, after an acknowledged write | pass | 198 | 0 | 0 | 100 | 171 | 192 |
| health, dead candidate, after an acknowledged write | pass | 198 | 0 | 0 | 100 | 157 | 109 |
| Plan board through the gate, dead candidate, after an acknowledged write | pass | 198 | 0 | 0 | 100 | 232 | 265 |

</details>

## The baseline gate: A alone under the probes (#3652's follow-up)

| observation | verdict | samples | longest wait ms | reason |
|---|---|---|---|---|
| baseline: signed-out page, A alone under the probes | pass | 150 | 55 | A alone answered every request within 55 ms under the probes (at most 700 ms), 150 samples |
| baseline: member page, A alone under the probes | pass | 151 | 98 | A alone answered every request within 98 ms under the probes (at most 700 ms), 151 samples |
| baseline: Add-on API, A alone under the probes | pass | 151 | 98 | A alone answered every request within 98 ms under the probes (at most 700 ms), 151 samples |
| baseline: health, A alone under the probes | pass | 150 | 62 | A alone answered every request within 62 ms under the probes (at most 700 ms), 150 samples |
| baseline: Plan board through the gate, A alone under the probes | pass | 150 | 111 | A alone answered every request within 111 ms under the probes (at most 700 ms), 150 samples |
| broken fixture: a dirty baseline, A alone waiting over the limit | pass | 150 | 900 | caught: A alone waited 900 ms for an answer under the probes, over 700 ms: the probes load the host |

## The probes' cadence (#3652)

| observation | verdict | reason |
|---|---|---|
| cadence: signed-out page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.10000000003492 ms), up to 6 requests in flight at once |
| cadence: member page, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 8 requests in flight at once |
| cadence: Add-on API, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.20000000001164 ms), up to 5 requests in flight at once |
| cadence: health, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.19999999995343 ms), up to 4 requests in flight at once |
| cadence: Plan board through the gate, every window | pass | every 100 ms or closer in 23 windows (the slowest 100.40000000002328 ms), up to 6 requests in flight at once |
| broken fixture: the member page probed at a third of the cadence | pass | caught: the probe ran every 398.29999999999563 ms in the baseline gate, over 1.5 x the 100 ms asked |

<details><summary>Failure matrix (20 cases): fault, where it landed, commit, detection, route back, failover witness, the member page's longest wait (ms from the case's start; witness reads by outcome)</summary>

| case | fault | landed | commit | detected | routed back | confirmed | gate | denied | witness | witness reads | member page waited |
|---|---|---|---|---|---|---|---|---|---|---|---|
| slow candidate, before routing | 39 | before validation |  |  |  |  |  | 404 |  |  | 138 (200 A) |
| slow candidate, between validation and commit | 77 | between validation and commit |  |  |  |  |  | 404 |  |  | 59 (200 A) |
| slow candidate, during commit | 337 | during commit | 104–337 | gave no answer within 300 ms +352 | 1061–1636 | true | 200 contributor | 404 | fell back | fell back 20, straight to A 1 | 516 (200 A) |
| slow candidate, immediately after commit | 1319 | after commit | 890–1033 | gave no answer within 300 ms +395 | 2174–2739 | true | 200 contributor | 404 | fell back | fell back 22 | 757 (200 A) |
| slow candidate, after an acknowledged write | 9574 | after commit | 741–827 | gave no answer within 300 ms +346 | 10408–10951 | true | 200 contributor | 404 | fell back | fell back 19, straight to A 2 | 670 (200 A) |
| unready candidate, before routing | 11 | before validation |  |  |  |  |  | 404 |  |  | 80 (200 A) |
| unready candidate, between validation and commit | 62 | between validation and commit |  |  |  |  |  | 404 |  |  | 143 (200 A) |
| unready candidate, during commit | 353 | during commit | 91–353 | gave no answer within 300 ms +102 | 467–1094 | true | 200 contributor | 404 | fell back | fell back 2, straight to A 4, answered by the candidate 1, outside the window 13 | 195 (200 B) |
| unready candidate, immediately after commit | 205 | after commit | 104–186 | gave no answer within 300 ms +114 | 750–1261 | true | 200 contributor | 404 | fell back | straight to A 17, fell back 3 | 253 (200 A) |
| unready candidate, after an acknowledged write | 8752 | after commit | 123–212 | gave no answer within 300 ms +73 | 8861–9565 | true | 200 contributor | 404 | fell back | answered by the candidate 1, fell back 2, straight to A 3, outside the window 14 | 280 (200 A) |
| mismatched candidate, before routing | 9 | before validation |  |  |  |  |  | 404 |  |  | 95 (200 A) |
| mismatched candidate, between validation and commit | 60 | between validation and commit |  |  |  |  |  | 404 |  |  | 83 (200 A) |
| mismatched candidate, during commit | 325 | during commit | 89–325 | its name names another container +61 | 399–992 | true | 200 contributor | 404 |  |  | 233 (200 B) |
| mismatched candidate, immediately after commit | 217 | after commit | 108–203 | its name names another container +71 | 322–934 | true | 200 contributor | 404 |  |  | 188 (200 A) |
| mismatched candidate, after an acknowledged write | 8720 | after commit | 99–188 | its name names another container +84 | 8834–9731 | true | 200 contributor | 404 |  |  | 273 (200 A) |
| dead candidate, before routing | 306 | before validation |  |  |  |  |  | 404 |  |  | 67 (200 A) |
| dead candidate, between validation and commit | 343 | between validation and commit |  |  |  |  |  | 404 |  |  | 94 (200 A) |
| dead candidate, during commit | 660 | during commit | 132–660 | stopped +64 | 728–1319 | true | 200 contributor | 404 | fell back | fell back 4, straight to A 15, outside the window 16 | 108 (200 A) |
| dead candidate, immediately after commit | 676 | after commit | 107–215 | stopped +61 | 738–1287 | true | 200 contributor | 404 | fell back | straight to A 22, fell back 3, outside the window 17 | 197 (200 A) |
| dead candidate, after an acknowledged write | 9096 | after commit | 116–215 | stopped +70 | 9168–9721 | true | 200 contributor | 404 | fell back | fell back 3, straight to A 18, outside the window 16 | 223 (200 B) |

</details>

## Usable-content timings per journey (probe answers, ms)

| journey | span | samples | errors | closed | answer p50 | p95 | max | median gap | most in flight |
|---|---|---|---|---|---|---|---|---|---|
| signed-out page | baseline (A alone, no update) | 232 | 0 | 0 | 25 | 223 | 436 | 100 | 5 |
| signed-out page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 7 | 20 | 55 | 100 | 1 |
| signed-out page | warm-up, switch, owners and rollback | 1765 | 0 | 0 | 8 | 42 | 338 | 100 | 4 |
| signed-out page | unready candidate and broken pin | 105 | 0 | 0 | 6 | 15 | 34 | 100 | 1 |
| signed-out page | failure matrix (20 cases) | 3147 | 0 | 0 | 7 | 41 | 504 | 100 | 6 |
| member page | baseline (A alone, no update) | 231 | 0 | 0 | 60 | 308 | 756 | 100 | 8 |
| member page | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 31 | 64 | 98 | 100 | 1 |
| member page | warm-up, switch, owners and rollback | 1765 | 0 | 0 | 36 | 95 | 468 | 100 | 5 |
| member page | unready candidate and broken pin | 106 | 0 | 0 | 29 | 48 | 85 | 100 | 1 |
| member page | failure matrix (20 cases) | 3146 | 0 | 0 | 33 | 93 | 757 | 100 | 8 |
| Add-on API | baseline (A alone, no update) | 231 | 0 | 0 | 58 | 306 | 669 | 100 | 7 |
| Add-on API | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 24 | 54 | 98 | 100 | 1 |
| Add-on API | warm-up, switch, owners and rollback | 1765 | 0 | 0 | 27 | 80 | 311 | 100 | 4 |
| Add-on API | unready candidate and broken pin | 106 | 0 | 0 | 20 | 41 | 70 | 100 | 1 |
| Add-on API | failure matrix (20 cases) | 3146 | 0 | 0 | 23 | 75 | 445 | 100 | 5 |
| health | baseline (A alone, no update) | 231 | 0 | 0 | 23 | 172 | 328 | 100 | 4 |
| health | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 6 | 23 | 62 | 100 | 1 |
| health | warm-up, switch, owners and rollback | 1765 | 0 | 0 | 7 | 41 | 195 | 100 | 3 |
| health | unready candidate and broken pin | 105 | 0 | 0 | 5 | 18 | 38 | 100 | 1 |
| health | failure matrix (20 cases) | 3147 | 0 | 0 | 6 | 39 | 361 | 100 | 4 |
| Plan board through the gate | baseline (A alone, no update) | 231 | 0 | 0 | 62 | 386 | 727 | 100 | 8 |
| Plan board through the gate | baseline gate (A alone under the probes, nothing else asked) | 150 | 0 | 0 | 27 | 59 | 111 | 100 | 2 |
| Plan board through the gate | warm-up, switch, owners and rollback | 1765 | 0 | 0 | 31 | 112 | 399 | 100 | 4 |
| Plan board through the gate | unready candidate and broken pin | 105 | 0 | 0 | 26 | 56 | 90 | 100 | 1 |
| Plan board through the gate | failure matrix (20 cases) | 3146 | 0 | 0 | 28 | 101 | 570 | 100 | 6 |

## Trigger to save per journey (ms from the trigger)

| journey | writes | saved once | not saved | trigger to answer p50 | max | trigger to save p50 | p95 | max |
|---|---|---|---|---|---|---|---|---|
| a card move | 7 | 7 | 0 | 69 | 143 | 63 | 88 | 88 |
| a comment through the Plan board gate | 28 | 28 | 0 | 108 | 740 | 74 | 213 | 724 |
| a card description | 6 | 6 | 0 | 34 | 56 | 58 | 91 | 91 |
| a comment from the Plan board composer | 2 | 2 | 0 |  |  | 67 | 67 | 67 |
| a comment through the Plan board gate, answered at a few bytes a second | 4 | 4 | 0 | 129 | 160 | 62 | 93 | 93 |
| a comment sent twice at once under one key | 4 | 4 | 0 | 66 | 70 | 41 | 45 | 45 |

<details><summary>Every write (51): its phase, when it was triggered, each attempt's answer, its last answer's time, its rows and when the first was saved</summary>

| phase | journey | triggered | attempts | last answered | rows | saved |
|---|---|---|---|---|---|---|
| baseline | a card move | 19096 | 200 | 69 | 1 | 44 |
| baseline | a comment through the Plan board gate | 19222 | 201 | 81 | 1 | 53 |
| baseline | a comment through the Plan board gate | 19305 | dropped, 201 | 234 | 1 | 101 |
| switch | a comment through the Plan board gate | 172019 | 201 | 740 | 1 | 724 |
| switch | a card description | 191516 | 200 | 36 | 1 | 25 |
| switch | a comment through the Plan board gate | 191552 | 201 | 103 | 1 | 54 |
| switch | a card move | 191776 | 200 | 143 | 1 | 86 |
| switch | a comment from the Plan board composer | 194727 | cut 201, whole |  | 1 | 67 |
| switch | a comment from the Plan board composer | 196154 | whole |  | 1 | 66 |
| failures | a comment through the Plan board gate | 265463 | 201 | 159 | 1 | 136 |
| failures | a comment through the Plan board gate | 276704 | 201 | 77 | 1 | 48 |
| failures | a comment through the Plan board gate | 288097 | 201 | 60 | 1 | 33 |
| failures | a comment through the Plan board gate | 302363 | 201 | 84 | 1 | 50 |
| failures | a comment through the Plan board gate | 321605 | lost, 201 | 46 | 1 | 57 |
| failures | a card description | 321605 | lost, 409 | 34 | 1 | 91 |
| failures | a card move | 321605 | lost, 200 | 42 | 1 | 88 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 324738 | 201 | 44 | 1 | 26 |
| failures | a comment through the Plan board gate | 324861 | 201 | 49 | 1 | 29 |
| failures | a comment sent twice at once under one key | 333044 | 201, 201 | 65 | 1 | 41 |
| failures | a comment through the Plan board gate | 345037 | 201 | 125 | 1 | 96 |
| failures | a comment through the Plan board gate | 357256 | 201 | 230 | 1 | 176 |
| failures | a comment through the Plan board gate | 369493 | 201 | 160 | 1 | 59 |
| failures | a comment through the Plan board gate | 382141 | 201 | 323 | 1 | 213 |
| failures | a comment through the Plan board gate | 400433 | lost, 201 | 45 | 1 | 50 |
| failures | a card description | 400433 | lost, 409 | 30 | 1 | 64 |
| failures | a card move | 400433 | lost, 200 | 40 | 1 | 53 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 403561 | 201 | 160 | 1 | 93 |
| failures | a comment through the Plan board gate | 403576 | 201 | 197 | 1 | 127 |
| failures | a comment sent twice at once under one key | 411780 | 201, 201 | 56 | 1 | 36 |
| failures | a comment through the Plan board gate | 423751 | 201 | 108 | 1 | 86 |
| failures | a comment through the Plan board gate | 429379 | 201 | 80 | 1 | 63 |
| failures | a comment through the Plan board gate | 435784 | 201 | 78 | 1 | 52 |
| failures | a comment through the Plan board gate | 448176 | 201 | 228 | 1 | 168 |
| failures | a comment through the Plan board gate | 466020 | lost, 201 | 48 | 1 | 121 |
| failures | a card description | 466020 | lost, 409 | 28 | 1 | 58 |
| failures | a card move | 466020 | lost, 200 | 37 | 1 | 70 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 469154 | 201 | 129 | 1 | 62 |
| failures | a comment through the Plan board gate | 469165 | 201 | 194 | 1 | 74 |
| failures | a comment sent twice at once under one key | 477365 | 201, 201 | 66 | 1 | 45 |
| failures | a comment through the Plan board gate | 489780 | 201 | 63 | 1 | 48 |
| failures | a comment through the Plan board gate | 501850 | 201 | 77 | 1 | 63 |
| failures | a comment through the Plan board gate | 514227 | 201 | 164 | 1 | 117 |
| failures | a comment through the Plan board gate | 527700 | 201 | 133 | 1 | 102 |
| failures | a comment through the Plan board gate | 545415 | lost, 201 | 40 | 1 | 60 |
| failures | a card description | 545415 | lost, 409 | 56 | 1 | 51 |
| failures | a card move | 545415 | lost, 200 | 75 | 1 | 55 |
| failures | a comment through the Plan board gate, answered at a few bytes a second | 548622 | 201 | 76 | 1 | 33 |
| failures | a comment through the Plan board gate | 548981 | 201 | 210 | 1 | 167 |
| failures | a comment sent twice at once under one key | 557127 | 201, 201 | 70 | 1 | 38 |
| broken fixtures | a card move | 599168 | 200 | 79 | 1 | 63 |
| broken fixtures | a card description | 605829 | 200 | 30 | 1 | 19 |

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
| baseline (A alone, no update) | (none failed) | web 0.9 (1.36); gtmworks-engine-first 0.53 (1.49); practical_wozniak 0.44 (1.13); runner chromium 0.26 (0.86) | 115 / 108 / 0.74 | 29 / 18 / 0.15 |
| baseline gate (A alone under the probes, nothing else asked) | (none failed) | web 0.65 (0.79); practical_wozniak 0.3 (0.37); db 0.21 (0.39); runner chromium 0.17 (0.19) | 25 / 17 / 0.49 | 15 / 13 / 0.09 |

## The database's own account (#3755)

| between | seconds | new sessions a second | commits a second | busiest statements (share of one CPU, calls, ms a call) |
|---|---|---|---|---|
| before the probes → after 5 s with nothing asked | 5.2 | 0.6 | 11.4 | 0.03 postgres 1× 132.8 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.00 service_role 3× 0.7 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."c; 0.00 service_role 2× 0.6 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."p; 0.00 service_role 2× 0.5 ms: WITH pgrst_source AS (SELECT "pgrst_call".* FROM "public"."a |
| the gate's start → the gate's end | 17.3 | 0.5 | 198 | 0.06 authenticated 172× 6.3 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 517× 0.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 postgres 1× 137.8 ms: select coalesce(json_agg(t),$1) from (select s.queryid::text; 0.01 plan_board 863× 0.1 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on |
| after 5 s with nothing asked → the run's end, before the probes stop | 642.6 | 1 | 209.6 | 0.09 authenticated 6532× 9.1 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.02 authenticated 19599× 0.6 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S; 0.01 plan_board 32410× 0.2 ms: select public.plan_board_on($1::uuid,$2::timestamptz) as "on; 0.01 authenticated 13087× 0.4 ms: WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (S |


