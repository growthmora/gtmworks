# Is the value of an argument kept or logged when gtmworks's plugin calls an App? (#5331)

**Not when it goes through the plugin's guard (`lib/engine/gtmworks-plugin/secret_call.py`): it is then nowhere, whatever the App
answers and at any log level. Without it, yes, in the Engine's own log**, when the App's answer repeats the value in one of three
ways, and always at log level DEBUG. So a secret goes to an App through the guard alone. Measured on 2026-12-26 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/secret-argument/run.sh` (about two minutes). An answer other than the recorded one exits
non-zero, and `tests/secret-probe-pins.test.mjs` fails while the run at the end is of another image than the pin. `SHOW=1` prints
the log lines, the value taken out where it is whole.

A chat of the main Agent has a plugin's tool make a value and send it to an App over HTTP, as Vercel's is (`plugin/`, `server.py`). The
value is then looked for in `/opt/data`, which holds the sessions, the plugin's data and the log files, and in what the container
printed, whole and by any 8 characters of it in a row, as a log may cut what it prints. Each value did reach the App.

| What the App does with the call | With the guard, at INFO and at DEBUG | Without it, at INFO |
| --- | --- | --- |
| `put`: takes it, and its answer repeats the value | nowhere | nowhere; at DEBUG `agent.log`, whole: `Sending client message: …` |
| `refuse`: a tool's own error that repeats it | nowhere | nowhere |
| `log`: a log notification that repeats it | nowhere | `agent.log`, whole: `MCP server log [standin]: …` |
| `reject`: HTTP 400 and a body that repeats it | nowhere | `agent.log` and `errors.log`, whole: `… call failed: … (HTTP 400 from POST …: …)` |
| `garble`: what is no JSON-RPC and repeats it | nowhere | `agent.log` and `errors.log`: pieces of it, both ends and the middle cut |
| `cutlog`, `cutreject`: as `log` and `reject`, the value where the Engine cuts what it logs | nowhere | not run |

What the guard is, and what the runs showed:

- **The Engine's own store of exact values** (`agent/redact_vault_values.py`) takes the whole value out of every line. It is kept by
  home. A line is written under the home of whoever logs it, and for a profile made since the Engine started that is the Engine's
  own, so the value is registered in both.
- **A filter for a value that was cut.** The library cuts what it prints of a message it cannot read, and the Engine cuts a
  notification at 2000 characters and a refusal's body at 1200 bytes. That store knows a whole value alone.
- **The filter is on the root logger's handlers.** An earlier version had it on the loggers known to print an App's words, and that
  was not enough: at DEBUG, `tools.registry` printed pieces of a `garble` too (`tool error body truncated for context`). That run
  is not the one below.
- With no store, no handler, or a value that is not random as Hermes's are, nothing is sent, and while a call runs the library's own
  DEBUG lines, which are the messages themselves, are left out (`tests/plugin-webhook-tool.test.mjs`).

What it does not cover:

- The stored session held none of it because the probe's tool answers only how the call ended. A tool that passed the App's own
  words on would put them into the session.
- Read in the code and not run: an App marked `trust: untrusted`, or with a spend limit, has a call asked about with a card that
  shows the arguments (`tools/mcp/policy.py` `_ask_for_call`). `vercel_env.py` sends nothing to such an App.
- Vercel was not called. Whether its server ever answers as `log`, `reject` or `garble` is not known here.

# The run

```
engine nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e
default: how each call ended: ["ok","error","error","ok","error","error","ok","ok","error","error","ok","error"]
default put: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default refuse: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default reject: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default log: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default garble: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default cutreject: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default cutlog: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default bare-log: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,["agent.log"],[],"nothing"]
default bare-garble: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],["agent.log","errors.log"],"nothing"]
default bare-refuse: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default bare-put: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
default bare-reject: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,["agent.log","errors.log"],[],"nothing"]
DEBUG: how each call ended: ["ok","error","error","ok","error","error","ok","ok"]
DEBUG put: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG refuse: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG reject: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG log: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG garble: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG cutreject: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG cutlog: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,[],[],"nothing"]
DEBUG bare-put: it arrived, the files that hold it whole, those that hold a piece, what was printed: [true,["agent.log"],[],"nothing"]
every answer is as recorded
```
