# Is the value of an argument kept or logged when gtmworks's plugin calls an App? (#5331)

**Yes, in the Engine's own log, when the App's answer repeats the value in one of three ways, and always at log level DEBUG.** So
`ctx.call_mcp`, as it is, is no way to send a secret: it needs a guard first (#5331). Measured on 2026-12-26 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/secret-argument/run.sh` (about a minute and a half). An answer other than the recorded one exits
non-zero. `SHOW=1` prints the log lines, the value taken out where it is whole.

A chat of the main Agent has a plugin's tool make a value and send it to an App over HTTP, as Vercel's is (`plugin/`, `server.py`). The
value is then looked for in `/opt/data`, which holds the sessions, the plugin's data and the log files, and in what the container
printed, whole and by any 8 characters of it in a row, as a log may cut what it prints. Each value did reach the App.

| | What the App does with the call | Log level | Where the value is afterwards |
| --- | --- | --- | --- |
| S2 | takes it, and its answer repeats the value | default (INFO) | nowhere |
| S3 | sends a log notification that repeats it | default | `agent.log`, whole: `MCP server log [standin]: made …` |
| S4 | answers with a tool's own error that repeats it | default | nowhere |
| S5 | refuses with HTTP 400 and a body that repeats it | default | `agent.log` and `errors.log`, whole: `MCP tool standin/reject call failed: … (HTTP 400 from POST …: …)` |
| S6 | answers with what is no JSON-RPC and repeats it | default | `agent.log` and `errors.log`: pieces of it, both ends and the middle cut |
| S7 | takes it | `logging.level: DEBUG` | `agent.log`, whole: `Sending client message: … 'value': '…'` |

- S7 is the MCP library's own line (`mcp/client/streamable_http.py`), printed for every message it sends. The Engine quiets some
  libraries at DEBUG (`hermes_logging.py` `_NOISY_LOGGERS`), and this is not one. `scripts/engine-managed.yml` does not hold the level.
- S5 is `tools/mcp/call_failures.py` `_http_rejection_detail`, S3 `tools/mcp/connection.py`. The Engine masks what it knows as a secret
  in its log, and a random value with no known shape is not masked.
- The stored session held none of it because the probe's tool answers only how the call ended. A tool that passed the App's own
  words on would put them, and the value in S2 and S4, into the session.
- Read in the code and not run: an App marked `trust: untrusted` in its entry has each call asked about with a card that shows the
  arguments (`tools/mcp/policy.py` `_ask_for_call`).
- Vercel was not called. Whether its server ever answers as S3, S5 or S6 is not known here.
