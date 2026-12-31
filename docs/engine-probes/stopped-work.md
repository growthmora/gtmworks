# What the Engine says of a Task and of a Routine its model provider refuses

Measured on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28…` with gtmworks's managed settings and plugin (#5382):

```sh
STACK_MOUNTS="$PWD/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PWD/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
 sh docs/engine-probes/engine-stack/stack.sh run stopped-work node docs/engine-probes/stopped-work/probe.mjs
```

The stack's model answers each call with the status and the words a provider uses (`ANSWER <status> <json>`,
`docs/engine-probes/engine-stack/fake-model.mjs`). `tests/work-stopped-by-provider.test.mjs` holds the answers below as they came,
and `providerRefuses` of `tests/task-window-fake.mjs` ends a Task's try the same way.

## A Task

| The provider answers | The Task | Its Run | Its failures |
| --- | --- | --- | --- |
| no credit: 402, 400 `credit balance is too low`, 429 `insufficient_quota` | back in `ready` | `rate_limited` | 0 |
| a usage limit: 429 `The usage limit has been reached` | back in `ready` | `rate_limited` | 0 |
| the key refused: 401 | `blocked`, at the first try | `crashed` | 1 |
| no such model: 404 | `blocked`, at the first try | `crashed` | 1 |
| nothing asked: the Agent's provider has no key | `blocked`, after two tries | `crashed` | 2 |

1. **Put back.** The worker exits with 75 and the Engine writes one sentence for all of them, on the Run and on the Task's
   `last_failure_error`, which the board's read carries: `pid 779 exited rate-limited (quota wall) — requeued without counting a
   failure [owner admission settled failed]`. The events are `rate_limited {"exit_code":75,"retry_status":"ready"}`, then
   `respawn_guarded {"reason":"rate_limit_cooldown"}` at every tick, and the Task is tried again five minutes later, for as long
   as the provider refuses it. A Task in Review is put back in `review`. Why it was refused is only in the worker's log
   (`GET /tasks/{id}/log`), after the line of its exit code:

   ```text
   [kanban-worker-exit] rc=75
   Billing or credits exhausted: HTTP 402: Insufficient credits. Add more using the billing page.
   ```

   `Billing or credits exhausted:` stands before a usage limit too (`HTTP 429: The usage limit has been reached`), so the words
   after it are what tell the two apart.
2. **Stopped at the first try.** The worker exits with 78. The Run's error is `pid 782 exited on a terminal provider error (exit
   78): the provider rejected this profile's credential or model — fix the configuration, then unblock.`, with the provider's
   words after `Worker's last output:`. The events are `crashed {"exit_kind":"terminal_provider","terminal_provider":true}` and
   `gave_up {"failures":1,"effective_limit":2}`, and `block_kind` is null: the count of failures does not say that the Engine
   stopped this Task, its last move `gave_up` does. A Task whose Agent asked a question ends its moves with `blocked`.
3. **No key at all, or no model.** The worker never reaches a provider, and what it leaves says nothing of one (`pid 782
   exited with code 1 [managed worker lost: managed_worker_failed]`, then `Kanban owner refused: Kanban execution unknown;
   retained by owner`), on the Run and in the log. The reason (`ProviderNotConfiguredError: Profile 'ag-…' has no model
   provider set.`) is only in the Engine's own `managed-worker.log`. So gtmworks asks what it knows by itself: of a Run that
   broke so, whose Agent has no model, or no account or key of its model's provider and no Fallback model, the Task says that
   no model provider is connected for the Agent. Any other keeps saying that its worker stopped.

The Engine clears `last_failure_error` when the Task is completed, unblocked or given to another Agent, and not when a later try
hands it in for review, so the Task is held back only while its last Run is `rate_limited` too.

## A Routine

`last_status` is `error` in every case, and `last_error` holds the provider's words with nothing before them but the kind of error:

```text
RuntimeError: HTTP 402: Insufficient credits. Add more using the billing page.
RuntimeError: HTTP 401: Incorrect API key provided.
RuntimeError: HTTP 429: The usage limit has been reached
ProviderNotConfiguredError: Profile 'ag-…' has no model provider set. … or set model.provider in ~/profiles/ag-…/config.yaml.
```

The error names a profile and a path of the server, so `lib/run-cause.mjs` reads the cause from it and the text stays on the
server. A result that could not be delivered is not in it (`last_delivery_error`), and a Routine's own script that failed begins
with `Script `.
