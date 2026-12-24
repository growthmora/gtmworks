# What the pinned Engine tells of its work, and how it lets nothing new begin (#4492)

**The gateway's `active-work` does not see a private Conversation; the management listener's idle proof does. Hermes's own
emergency stop, drain and retirement permit together let nothing new begin and cut nothing that runs, and what came due
meanwhile begins once when they are let go.** Before one Company's Agents are updated, `scripts/install.sh agents_hold`
asks both inside the Engine with the three engaged, and stops the Engine only when neither runs anything.

Measured on 2026-12-23 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and plugin and the
probes' fake model. The hold and its end are the installer's own code, read out of `scripts/install.sh`.

| What | Where in the Engine | What it does |
| --- | --- | --- |
| `active-work` | the gateway's control socket (`gateway/run_active_work_verb.py`) | names Runs, Routines, Cards, messages and delegations of the gateway's process; nothing of a private Conversation, which runs in the management listener's (1.2, 1.5) |
| `GET /api/health/idle` | the management listener (`hermes_cli/web_server_idle_proof.py`) | `idle: false` while a Conversation's Turn, a `/bg` task or a sub-agent runs there or a request waits for its person; `null` when it cannot tell |
| The emergency stop, `ESTOP` in the Engine's home | `agent/estop.py`, what `hermes pause` writes | the scheduler, the board's dispatcher and new gateway messages wait; running work is left alone. It outlives a restart until it is lifted |
| The drain, `.drain_request.json` | `gateway/drain_control.py` | a new Run is refused 503 `gateway_draining`; a one-time Routine due meanwhile keeps its grace. A new container ignores the old one's |
| The retirement permit, `POST /api/health/retirement` `{action: prepare}` | `hermes_cli/backend_retirement.py` | freezes the management listener's admission, then proves it idle: refused while anything runs, else a permit of 30 seconds, under which a Conversation's message is refused with error 5035 |

What gtmworks does with it:

- The updater's look (`scripts/get.sh engine_live_probe`) asks the idle proof beside `active-work`, for the quiet hour too:
  a Turn that ran for more than an hour after its person left used to be invisible to it.
- A message refused with 5035 was never taken, so the Conversation keeps it in the box, not sent, with Try again
  (`lib/engine/turns/send.mjs`, `unreachable`).
- The emergency stop is lifted only when its reason is gtmworks's own, so one a person pressed stays.

What the probe does not see: a command an Agent left running in the work sandbox after its Turn ended (`terminal` with
`background`) is no work of the Engine's to either answer, as before this ticket, and goes with a work sandbox that is made
again; and a message of a messaging platform sent in the hold is answered with Hermes's own pause notice.

Run it again with `sh docs/engine-probes/agents-update/run.sh` (about four and a half minutes, most of it the Engine's own
minute ticks).

```
Engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
1.1 with nothing running: the gateway's active-work active_agents 0, kinds none; the management listener's idle proof idle true
1.2 with a private Conversation's Turn running: the gateway's active-work active_agents 0, kinds none; the management listener's idle proof idle false, reason turn_in_flight
1.3 a hold asked for meanwhile answers: working
1.4 and that Turn: ends with its whole reply
1.5 with a /bg task running: the gateway's active-work active_agents 0, kinds none; the management listener's idle proof idle false, reason turn_in_flight
1.6 with a Run going: the gateway's active-work active_agents 2, kinds api, chat; the management listener's idle proof idle true
1.7 a hold that waits for running work answers: held
1.8 and that Run ended: whole Run
2.1 under the hold, a message on the Conversation's socket is answered: error 5035 backend is retiring; reconnect to continue
2.2 under the hold, a new Run is answered: 503 gateway_draining
2.3 a Routine, a one-time Routine and a Card that came due under the hold began: 0, 0, 0
3.1 the next process of the Engine: still holds its emergency stop: True; its drain: False
3.2 once let go, the Routine and the one-time Routine ran: 1, 1
3.3 a new Run is taken again: yes
```
