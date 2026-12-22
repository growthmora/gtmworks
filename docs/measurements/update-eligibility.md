# Update eligibility & artifact verification (#3503)

The host Updater's auditable decision for the designated automatic main install: which exact published app and pinned
Plan board may advance, and why the last healthy pair stays. No promotion happens in this slice.

## Replay

```sh
node scripts/update-eligibility-evidence.mjs            # bounded fixture evidence, fixed seed 3503
node --import ./tests/offline.mjs --test tests/update-eligibility.test.mjs tests/get.test.mjs
```

The evidence is [`docs/measurements/update-eligibility/evidence.json`](update-eligibility/evidence.json). It records the
replay command, revision and file digests, monotonic timings, counts, errors and connection closures per journey. The
decision opens no live connection, so probe cadence, blind interval and connection closures are not applicable
(`null`/`0`); missing evidence holds, never passes.

## What each material invariant has

| Invariant | Passing control | Deliberately broken counterexample |
|---|---|---|
| Designated host | marker names this canonical install folder and `/etc/machine-id` | missing marker, another folder, another host, spoofed headers, identical build on another install |
| Published pair resolution | successful main CI run and required `check`, exact platform digests, matching Add-on pin and proven unchanged tree reuse | failed/missing CI provenance, wrong platform, moved tag/digest, mismatched pin, unproven Add-on reuse or ancestor |
| Running pair | web, worker and Plan board run and match the recorded app/Add-on digests | missing or unhealthy component, worker on another image, Add-on on another image |
| Artifact delta | only compiled CSS differs; an Add-on CSS-only change is allowed | base/runtime, dependencies, startup, build outputs, server components/actions, clients, authorization, protocol, jobs, streams, Engine, worker, data/migrations/cutover/schema or Add-on contract change |
| Rollback | reverse delta is presentation-only and all data/contract sections match | any non-presentation section differs in either direction |
| Proof revalidation | live tag, target image, pin, release, attempt, generation and running pair still match the proof | moved reference, superseded proof, stale callback, tampered/missing proof, wrong platform, mismatched pin, unknown running state |
| Quiet path, pause and repair | a held decision keeps the update due without a failure pause and re-evaluates when evidence returns | aged 04:00 fallback with an unsafe change; repair flag with an unsafe change; stale proof at revalidation |

## Real presentation-only positive under active use

The isolated pair-handoff GO run on `ac9782f` is the live positive control for a presentation-only delta under active
use and for the unchanged rebuild control:
[`docs/measurements/pair-handoff-go-rerun.md`](pair-handoff-go-rerun.md) and its
[`evidence-ac9782f.json`](pair-handoff-go-rerun/evidence-ac9782f.json). It ran a real A→B presentation-only CSS switch and
a repeat build of A with 291 pass, 0 fail, 1 inconclusive (same-host placement), all 85 broken fixtures caught, with the
per-journey timings, cadence, longest blind interval, connection closures, errors and counts recorded there. The
eligibility evidence above names its revision, identities and digests.
