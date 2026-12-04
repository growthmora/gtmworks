# What does the Engine do with a Conversation's turn that was running when it restarted? (#1407)

**It keeps the turn lost and the session paused behind it until someone discards it.** The turn's Run reads `unknown`,
naming the admission and generation its acknowledgement takes; every Run sent on the session after it is admitted and
waits, `queued`, with its event stream ended at once by `run.failed` `unknown_execution`. `POST /v1/runs/<id>/resolve-unknown`
with that admission and generation ends the lost turn (`cancelled`, never run again), closes it in the session with the
Engine's own row, and the Runs behind it then run in order and reply. Hermes Desktop shows the same state as "Turn lost
during restart" with "Discard" (`apps/desktop/src/app/chat/composer/queue-panel.tsx`), and a chat as "/discard".

Measured on 2026-12-04 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on the throwaway Engine of `engine-stack/` with its fake model,
through the Engine's own HTTP routes only, with a Run started as gtmworks starts one (a session id it chose and an
Idempotency-Key), and the Engine's container restarted with `docker restart` while the Run worked. Run it again with
`sh docs/engine-probes/lost-turn/run.sh` (about two minutes).

## What the Engine answered

| Step | Answer |
| --- | --- |
| Run A on session S, 4 s into a 90 s model call | `running`, `execution_generation: 1` |
| The Engine restarted; A read | 200 `status: unknown`, `admission_id`, `execution_generation: 1`, `output: ""` |
| A's events | 404 `run_not_found` |
| Run B started on S | 202 `started`; read 4 s later: `queued`; its events: one `run.failed` with `error: unknown_execution`, then the stream closes |
| Run C started on S | the same, `queued` |
| `POST …/runs/A/stop` | 409 `unknown_execution`: a lost turn cannot be stopped |
| `POST …/runs/A/resolve-unknown` with another generation | 409 `stale_generation` |
| `POST …/runs/A/resolve-unknown` `{admission_id, execution_generation}` | 200 `status: terminal`, `outcome: interrupted`; the same again: 200, the same receipt |
| A read | `cancelled` |
| B, C read | `completed` with their replies, generations 2 and 3, in order; a Run D after them completes too |

The session then holds A's message, then `role: assistant`, `display_kind: failed_turn`, "This turn did not complete.
Some actions may already have run; verify their effects before resending." with no `display_metadata`, then B's and C's
messages and replies.

## Why, in the Engine's code

- `gateway/session_authority.py` `_claim_with_retry`: a turn of a person's that recovered `unknown` keeps the session's
  queue paused ("only a person's lost turn keeps the FIFO paused for them to resolve"); `_pause` releases the waiters of
  the Runs behind it with `unknown_execution`, which is the `run.failed` their events end with, while their admissions
  stay queued (`api_server_authority_runs.py` `run_projection` reads them `queued`).
- `resolve_unknown` ("Operator acknowledgement that an `unknown` turn will not finish; the paused FIFO behind it
  resumes. Never requeues the input.") through `api_server_authority_runs.py` `resolve_unknown_run`, which takes exactly
  `admission_id` and `execution_generation`; `gateway/session_results.py` `close_discarded_turn` writes the boundary row
  (`agent/turn_failure_copy.py` `PARTIAL_FAILED_TURN_NOTICE`).

## What gtmworks does with it

`lib/engine/runs.mjs` reads a lost turn as `unknown` with its id (`<admission_id>@<generation>`) and sends the
acknowledgement (`resolveUnknownRun`); the contract calls the turn `paused` and the acknowledgement `discard`.
`lib/paused-turn.mjs` finds the lost turn that holds a Conversation back: the Run followed, or, for one queued behind it,
the Run of the newest message the session holds. The live read (`app/api/conversation-live`) tells the page, which says
the reply was lost with Discard (`app/c/[slug]/conversations/[id]/conversation.tsx`); Discard is the Conversation's
`discard` intent (`lib/conversation-steer.ts`), checked against the Run's own record and the row's session. Once
discarded, the Runs behind it are followed by their records, as their events already ended. The boundary row, which the
Engine also writes for a turn that failed after its calls, is drawn as a reply that did not finish, not a stopped one
(`lib/stopped-turn.ts`). gtmworks stores nothing of it.

## The probe's lines

```
A before the restart: {"http":200,"status":"running","code":null,"admission_id":"<set>","execution_generation":1,"output":""}
A after the restart: {"http":200,"status":"unknown","code":null,"admission_id":"<set>","execution_generation":1,"output":""}
A's events after the restart: 404 {"error": {"message": "Run not found: run_f9c7…", "type": "invalid_request_error", "param": null, "code": "run_not_found"}}
B started: 202 {"run_id": "run_71b9…", "status": "started", "replayed": false}
B 4 s later: {"http":200,"status":"queued","code":null,"admission_id":"<set>","execution_generation":null,"output":""}
B's events: 200 : open id: 0 data: {"event": "run.failed", "run_id": "run_71b9…", "timestamp": 1796393209.72, "error": "unknown_execution", "seq": 0} : stream closed
C 3 s later: {"http":200,"status":"queued","code":null,"admission_id":"<set>","execution_generation":null,"output":""}
stop A: {"error": {"message": "unknown_execution", "type": "invalid_request_error", "param": null, "code": "unknown_execution"}}
resolve A, wrong generation: {"error": {"message": "stale_generation", "type": "invalid_request_error", "param": null, "code": "stale_generation"}}
resolve A: 200 {"run_id": "run_f9c7…", "admission_id": "b4f0…", "ref": {…}, "sequence": 1, "status": "terminal", "outcome": "interrupted", "authority_epoch": 1, "execution_generation": 1}
resolve A again: 200 {… the same receipt}
A after: {"http":200,"status":"cancelled",…,"execution_generation":1}
B after: {"http":200,"status":"completed",…,"execution_generation":2,"output":"here B"}
C after: {"http":200,"status":"completed",…,"execution_generation":3,"output":"here C"}
D: {"http":200,"status":"completed",…,"execution_generation":4,"output":"here D"}
session: {"role":"user","display_kind":"internal_notification","content":"Make me a plan.\nDELAY 90\nREPLY never seen",…}
session: {"role":"assistant","display_kind":"failed_turn","content":"This turn did not complete. Some actions may already have run; verify their effe…","display_metadata":null}
session: {"role":"user",…,"content":"Are you there?\nREPLY here B",…}
session: {"role":"assistant","display_kind":null,"content":"here B","display_metadata":null}
… C and D the same
```
