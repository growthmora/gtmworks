# Can gtmworks tell, with nobody on a page, that an App, a Routine or an outside request failed? (#4440)

**Yes: one route gtmworks's plugin adds to the gateway's own listener answers all three for every profile named, from what
the Engine already holds. No change to Hermes.** Measured on 2026-12-23 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with `lib/engine/gtmworks-plugin` mounted.

Run it again with `sh docs/engine-probes/work-faults/run.sh` (four to five minutes): it stands up the throwaway Engine of
`docs/engine-probes/engine-stack/`, prints each line below and removes everything it made. An answer other than the
recorded one exits non-zero.

# 1. What the Engine answered

One profile with a command App, a remote App, a remote App that needs a sign-in nobody made, two Routines and three
webhooks. No Run asks for an App.

| Step | Answer |
| --- | --- |
| `POST /gtmworks/work-faults` with a wrong key, and with no profile named | 401, 422 |
| A Routine whose model call is refused for quota, and an event whose is refused by a rate limit | the Routine and the request failed, cause `account`, with the provider |
| The same event sent again (since v1.1.0 what is signed says so, not the id beside it: ADR 0078) | the Engine answers `duplicate` and makes no Run: a failed request is not tried again by itself |
| The two Apps after the start | `connected`, and the one nobody signed in to `waiting` |
| The command App's process ended, the remote App answering 401 | both `down` 85 to 95 s later, and still `down` 20 s after that |
| The Engine restarted while a request's Run was going | that request failed, cause `other` |
| The failed Routine run again, now with a good answer | no longer told of |
| Both Apps back | `connected` |
| The failed request's session deleted and the event sent again once the limit is over | `done`, told only to a call that asks after it |

No answer held the event's words, the sender's id for it or an error's text.

# 2. Where each comes from

- **Apps.** `get_mcp_status` (`tools/mcp_tool_discovery.py`) in the gateway's process, under the profile's scope. By itself
  the Engine looks at a remote App each 180 s and tries five times more before it gives up, and at a command App only when
  an Agent calls it, which is later than an alert may be. So a connection not heard from for 90 s is asked with the
  Engine's own `_keepalive_probe` on its own loop, under its own lock and never during a call, and one that does not answer
  goes to the Engine's own reconnect (`mark_suspect`, `_signal_reconnect`), as its keepalive does. Each is asked in its own
  profile's home, as the asking may renew the App's sign-in (#4551, [shared-app-sign-in](shared-app-sign-in.md) `idle`).
- **Routines.** The profile's jobs (`cron.jobs.load_jobs`): `last_status`, `last_error`, `last_run_at`.
- **Requests.** `session_admissions` in the profile's `state.db`, for sessions whose source is `webhook`. Its
  `principal_id` names the webhook and the delivery, so the event itself is never read; a digest of it is the request's name.
- **Why.** `failure_reason` of the Run's kept result (`state_meta`, `hermes_state_terminal.RESULT_PREFIX`), else the
  Engine's `classify_cron_failure_reason` of the error, else its own sentences for an account that cannot be used, which
  that classifier answers `unknown`.

# 3. Private names it leans on

`gateway.run._profile_runtime_scope`, `_multiplex_profile_homes`, `_gateway_runner_ref`; `tools.mcp_tool_common._core`
(`_servers`, `_lock`); `tools.mcp_tool_scope._resolve_server_key`; `tools.mcp_tool_discovery._owner_secret_scope`;
`tools.mcp_tool_loop._run_on_mcp_loop`, `_signal_reconnect`; and of a server `_rpc_lock`, `_inflight_tasks`,
`_ever_connected`, `_stdio_children_dead`, `_keepalive_probe`, `mark_suspect`. Each part that fails answers null, which
raises and ends no alert.
