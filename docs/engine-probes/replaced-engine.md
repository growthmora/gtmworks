# What becomes of a Task whose Engine is replaced under it?

**It stays `running` for ever, unless the new container has the old one's host name.** Measured on 2026-12-31 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/` (#5850).

Run it again with `sh docs/engine-probes/replaced-engine/run.sh` (about two and a half minutes). A worker is bound to a Task and waits for
its model; the container is removed and another is made on the same volume, as an update does; then the dispatcher ticks until
well past the claim's time. An answer other than the recorded one exits non-zero.

| The new container | The Run the old one began | The Task |
| --- | --- | --- |
| Docker's own name, its id (before #5850) | still open | `running`, and no sweep frees it |
| the old one's name, from the template | ended, `crashed`, by Hermes's sweep | free to go on |
| the first with the template's name, and the start hook | ended, `reclaimed`, by the hook | free to go on |

- **Why.** Hermes signs a claim `<host>:<pid>` (`hermes_cli/kanban_db.py`, `_claimer_id`). The crash sweep and the time limit
  (`kanban_db_dispatch.py`) pass over a claim of another host, and the stale-claim release holds one its owner did not settle
  (`kanban_owner_recovery.py`, `owner_attempt_provably_over`).
- **A pid used again is not taken for the worker.** The worker's fingerprint holds the boot id and the start of the
  container's first process (`_process_fingerprint`), so the same number in the new container is another process.
- **Nothing leans on the name being the container's id.** gtmworks's start hooks and plugin never read it, and a container that
  is only restarted has always kept its name. Of Hermes's other readers, a Routine's claim (`cron/scheduler_ownership.py`) asks
  the same question and gains the same answer, and the file locks add the pid namespace to the name (`filelock`). The others
  only label with it (`cron/jobs.py`, `agent/turn_author.py`, `tui_gateway/session_reaper.py`, `gateway/relay`,
  `plugins/platforms/a2a`), use it where there is no `/proc` (`agent/idle_schedule.py`) or ask about a browser of the Engine's
  own (`browser/launcher.py`), whose lock from this name is then rightly an old one. Settings shows it beside the Engine's system.
- **Why the hook may release every other host's claim.** One container uses the volume, and the hook runs before any of its
  processes, so a claim under another name is of a container that is gone.
