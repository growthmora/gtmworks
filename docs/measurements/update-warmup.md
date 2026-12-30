# Private warm-up and atomic paired rollback (#3504)

The host Updater's private warm-up and atomic paired rollback for the designated main install (#3498 parent spec):
the eligible exact pair from #3503 is prepared once as a page candidate beside the serving owner, proves real
authenticated app and Add-on-gate probes, has its paired routing validated before atomic replacement and one gateway
reload, and commits only after new visits are verified. A failure before or after commit routes back to verified
last-good by routing alone; the owner's backup stays for the owner and is never restored over newer data, and a
retained-client candidate is never retired on elapsed time. Activation stays held: the path needs the designated-main
marker and a private host marker (`$XDG_STATE_HOME/gtmworks/warm-switch`) that no command writes; only an isolated
fixture writes it pending the open-tab continuity track (#3505) and independent acceptance.

## Replay

```sh
node scripts/update-warmup-evidence.mjs --write
node scripts/update-warmup-evidence.mjs
node --import ./tests/offline.mjs --test tests/update-warmup.test.mjs tests/update-warmup-probe.test.mjs tests/get.test.mjs
```

The evidence is [`docs/measurements/update-warmup/evidence.json`](update-warmup/evidence.json), reproduced from the
fixed seed 3504 with the file digests, monotonic timings, per-journey cadence, blind intervals, connection closures,
errors and counts recorded there. The isolated presentation-only live handoff positive and unchanged rebuild control
are the recorded #3502 GO run named in the evidence and in [`pair-handoff-go-rerun.md`](pair-handoff-go-rerun.md).

## What was built

- **Held activation and designation.** `activationCheck` (`lib/update-warmup.mjs`) requires both the designated-main
  marker and a private host-side `warm-switch` marker naming the canonical install folder and `/etc/machine-id`; no
  web setting, request header or command writes it. `scripts/get.sh` checks the same two markers before taking the
  held path.
- **Bounded private warm-up.** Under the update lock, `update_to` keeps the normal backup and revalidation, then
  `warm_switch_to` rechecks headroom (memory, disk, no existing candidate, max two app versions), starts one exact
  target image as `GTMWORKS_WEB_ROLE=page` on the install network with the owner's environment and no published port,
  checks owner fingerprints (worker, gateway, Add-on unchanged), probes the Company page and the Plan board Add-on's
  gate (`lib/update-warmup-probe.mjs`) with a two-minute session of an Administrator who is there already, which the
  host opens and deletes as the pages' switch does (`scripts/pages-switch.sh` `sw_sign`). It makes no person or Member:
  the database lets nobody delete one (#4544).
- **Validated paired routing.** `pairRouting`/`validateRouting` (`lib/update-warmup.mjs`, CLI
  `scripts/update-warmup.mjs`) produce the coherent pair from the last-good gateway file: named owner and candidate
  builds map to their own processes, unknown builds are refused 421, page parts fail over per request to the owner
  without resending writes, and every API, stream, socket, dashboard and Add-on gate location stays on the owner. The
  candidate file is validated both semantically and with `nginx -t` in the pinned gateway image before replacement.
- **Atomic switch, journal and rollback.** `.gtmworks-pair` records `preparing → committing → verifying → active`
  (or `rolling-back → rolled-back`) with route digests and previous/target files under `.gtmworks-warm/`. Replacement
  is followed by one gateway reload and a routed-pair verification; any failure before or after commit restores the
  last-good route and files, reloads once and leaves verified A serving. A rolled-back candidate stays only while it
  has retained client connections; zero readable connections and no Engine work allow retirement and later progress,
  never a timer. Crash recovery runs under the update lock before the updater reads its row, completes a committed
  target from the saved files, or restores verified last-good.
- **No owner or data changes.** No installer update recreates the web owner, worker, gateway or Engines on the
  winning path; no migration, role or schema change is made; rollback actions contain no restore/rewind/drain.

## What each material invariant has

| Invariant | Passing control | Deliberately broken counterexample |
|---|---|---|
| Designated, held activation | designated marker and private warm-switch marker name this install and host | missing activation, missing designation, other install, other host, spoofed headers |
| Headroom and third version | two versions overlap with memory/disk and no retained client | low memory, low disk, unknown headroom, third version, retained clients |
| Paired routing | validated route keeps owner stateful locations and names both builds | mixed builds, missing failover, fail-open map, unsafe resend, changed owner API/stream, duplicate upstream, missing route, invalid base |
| Switch journal | validated digests and reload reach active | wrong route digest, failed reload, unverified commit, stale attempt/generation, third version while active, invalid transition |
| Crash recovery and rollback | uncommitted switch restores last-good; matching active stays | crash before/during/after commit, active mismatch, dead candidate, unreadable phase, backup rewind or drain |
| Retained clients and retirement | zero clients and no Engine work allow progress | retained client with age, owner connection, Engine busy, unknown connections |
| Under-lock decision recheck | activation, eligible proof, live generation, artifacts and headroom match | held activation, ineligible/superseded proof, stale attempt/generation, pin mismatch, changed artifacts, low headroom, active pair, unfinished recovery, retained clients |
| Authenticated app and board probes | real local HTTP Company page and Add-on-gate reads with a session it is given, nothing written | unhealthy app, wrong build, gate failure (delayed Add-on), malformed board read, no Company, no session, refused session, wrong page role |
| Shell warm-up, failures and recovery | private candidate, validated route, verified pair, held third version, restored last-good | failed probe, public port, owner fingerprint change, route validation/gateway/reload failure, retained clients, crash around commit, post-reload verification failure |

## Observations recorded

These are of the first run (#3504), when the probe still made a Member of its own; #4544 replaced that with a session.

- 16/16 bounded journeys passed from fixed seed 3504; exact revision, file digests, monotonic start/end/elapsed per
  journey, probe cadence, longest blind interval, connection closures, errors and request/cleanup counts are in the
  evidence file.
- Real local HTTP probe control: 13 requests, 3 cleanup deletes, no connection closure or error, median probe cadence
  and longest blind interval recorded under `real-probes`; every broken control was caught for its own reason.
- Shell fixtures ran the real `scripts/update-warmup.mjs` routing generation and validation code; the candidate,
  gateway, owner/probe identities and Docker operations were bounded fakes. The live isolated pair handoff control
  remains the #3502 GO evidence named above; activation is held and no production host was changed.
