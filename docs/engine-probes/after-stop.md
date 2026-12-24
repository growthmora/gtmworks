# What does an Engine find after a hard stop?

**A chat that waits for a process that is gone, and any folder root made in its volume.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/after-stop/run.sh` (about two minutes). It starts a turn, makes a folder of root's
where the Engine keeps App sign-ins, kills the container and starts it again: once as the image is, once with gtmworks's start
hook (`scripts/engine-after-stop.sh`). An answer other than the recorded one exits non-zero.

| | The image alone | With the hook |
| --- | --- | --- |
| The dead turn's lease on its session | still held, for up to five minutes | ended |
| The folder root made | the Engine cannot write in it | the Engine writes in it |

- **The lease.** A turn holds one for 300 seconds at a time (`agent/turn_facade_lease.py`, `LEASE_TTL_SECONDS`), renewed each
  minute. Hermes takes over from a holder whose process is gone only when that process was of the same process namespace
  (`hermes_state_pidns.py`), and a container that starts again has another. The next message of the session waits it out. On a
  real install, after a power cut, a message sent as the machine came back was answered three and a half minutes later, with
  "Thinking…" meanwhile.
- **Why the hook may end them all.** One container uses the volume, and the hook runs before any of its processes. It sets
  each lease's end to 0, which Hermes's own next turn takes over from (`hermes_state_compression.py`,
  `try_acquire_session_turn_lease`).
- **The folders.** Hermes's setup hook gives back `profiles`, `cron`, `platforms/pairing` and `logs/gateways` at every start,
  and the rest only when the volume's own root is not the Engine's user's (`docker/stage2-hook.sh`). `mcp-tokens` is not among
  them, and with it root's every new App sign-in failed.
