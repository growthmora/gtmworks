# Does an App whose first connection the Engine lost come back by itself? (#5851)

**Not by itself: only after the Engine restarts. With gtmworks's plugin, on the Agent's next turn.** Measured on 2026-12-31
on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with the fake model of `engine-stack/`, gtmworks's plugin mounted as an install holds
it, and `app-reload/server.py` as the App.

Run it again with `sh docs/engine-probes/half-connected/run.sh` (about a minute). An answer other than the recorded one exits
non-zero. It mounts the image's own `tools/mcp/runtime.py` with one change, for the probe alone: the loop that the Apps'
connections run on starts 0.2 s late, so a race that is rare on an install is met at every start. `PLUGIN=<folder>` before the
command mounts another copy of the plugin: one from before #5851 gives the "without" column below, and exits non-zero.

# 1. What the Engine does

- `_ensure_mcp_loop` (`tools/mcp/runtime.py`) starts the loop's thread and returns without waiting until the loop runs.
  `_run_on_mcp_loop`, called next, raises `MCP event loop is not running` when it looks too soon. With the two functions called
  one after the other in the image, with no change to it, that happened by itself once in 56,819 starts.
- The pass marked each server as `connecting` before that. `_run_discovery_pass` (`tools/mcp/manager.py`) takes the marks off
  only after a timeout or an interruption, so any other error leaves them.
- Every later pass skips a server so marked (`_select_new_servers`), and nothing is logged above debug: the App is `connecting`
  until the process ends. The gateway and the management process each hold connections of their own, so one can be without
  an App that the other has.

# 2. What the probe answers

One App on the profile, the Engine restarted, then three new private Conversations that each call it:

| | without the plugin's part | with it |
| --- | --- | --- |
| the first, the second and the third | no call | called |

# 3. What the plugin does

At the start of a turn that no other turn of the profile overlaps, `servers.py` (`_let_go`) takes off a mark that nobody is
working on, and connects the server with the reload it already makes for an App that was changed (`server-restart.md`). A mark is
nobody's when the profile's own discovery lock (`_try_acquire_mcp_discovery_lock`), which a pass holds from before its marks to its
end in either process, is free, and no pass without that lock is at work on the loop at a second look 0.2 s later. It leans on those Engine internals, so
each bump of the Engine pin runs this probe again; when the pinned Engine waits for its loop and takes the mark off after any
error, `_let_go` can go.
