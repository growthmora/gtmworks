---
status: proposed
date: 2026-12-22
---

# What waits on the Engine before it is drawn

The closing slice of #3707 has no stand-in for a capability the pinned Engine (Hermes v0.23.0) does not
offer a working management route for. Each one waits on the Engine, with what it needs:

- **Emergency stop of all work.** The Engine's stop is an `ESTOP` file written by `hermes pause`; there is
  no route, and only its cron path reads it (docs/engine-probes/agent-pause.md). It needs a management route
  that stops new Runs and Routines for one Agent while open Runs finish.
- **Egress and network policy.** The Engine's egress proxy applies only to its `docker` terminal backend.
  Agents work in the Company's work sandbox over `ssh` (ADR 0018), where an allow-list would not limit
  them. It needs the Engine's egress policy on the `ssh` path, or a work-sandbox firewall the Company can
  set.
- **File checkpoints and rollback.** List, diff and restore are socket methods on a live session only, and
  they snapshot folders of the Engine's own disk, not the sandbox's work folder. It needs a management route
  that checkpoints the Company's work folder.
- **State snapshots.** `/snapshot` is a CLI-only operation over the whole Engine install's state. It needs a
  per-Company snapshot and restore route before Settings › Backups can offer one.
- **Custom endpoints and local models.** A custom endpoint would dial any address from the Engine's
  network, with no private-address or metadata-address check; local models download and run on the Engine's
  disk, which every Company shares (ADR 0018). They need a guarded endpoint policy and a per-Company runtime.
- **Sub-agent backends and routing.** The pinned image ships only the `default` delegation backend; the
  routing tables are read only by backend plugins it does not include. It needs a backend the pinned Engine
  ships that routes a sub-task by model or Agent profile.
- **Kanban swarm and PR acceptance.** Swarm runs are a CLI command (`hermes kanban swarm`) with no management
  route, and PR acceptance runs `gh` on the Engine's disk. It needs a management route for a swarm and an
  acceptance check that runs in the Company's work sandbox.
