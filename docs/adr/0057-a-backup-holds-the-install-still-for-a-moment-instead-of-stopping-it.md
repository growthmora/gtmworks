---
status: accepted
date: 2026-12-12
---

# A backup holds the install still for a moment instead of stopping it

From #3079. Every update backs the install up before it switches versions (ADR 0058), and an update that drops tables
backs it up again before its first migration (ADR 0023). Both used the installer's `backup` path, which stopped the
whole stack, every Engine and every work sandbox, wrote and compressed the archive, then started everything again.

## Context

- A monitored update on 2026-12-12 stopped the web container for 181 s while the backup compressed; the gateway
  answered 502 meanwhile. When the stack came back the public health check answered 200 while Company Engines were
  still starting and the worker was stopped (`engines_up` stops it while Engines start).
- A Conversation's messages are read from the Company's Engine (`lib/conversation-messages.ts`), so a Member can read
  one only while the web app, the database and that Engine all run.
- The quiet hour (#2889) decides when an automatic update begins. A backup and a pull can take minutes after that, so
  a Member can come back, or an Agent begin a Turn, before the version switch.
- The archive's layout and its check (`check_backup`, ADR 0048) are what every restore and `gtmworks restore --version`
  read, and they must not change.

## Decision

1. **Nothing that serves stops for a backup.** The installer copies the data into a staging Docker volume
   (`gtmworks-install-backup`) twice, then compresses it from there:
   - **live**: every entry the archive takes, copied while everything runs, with a record of each file just before
     its copy (device and inode, size, mode, owner, links, modification and change times) and the second the copy
     began; what did not reach the staging volume as recorded is dropped from the record;
   - **held**: the containers that write what is copied (the database first, then Storage, then every Engine and its
     work sandbox) are paused with `docker pause`, and every entry whose record differs, that is new, or whose change
     time (ctime, which no program can set back) falls in or after the second before the live copy began is copied
     again. What was removed meanwhile is not in the held copy's list, so the archive leaves it out. Then they run
     again;
   - **compressed and checked** from the staging volume while everything serves, with the same `check_backup` a
     restore runs, for `gtmworks backup` as for the backup before a drop.
2. **The archive is one moment of the whole install.** Paused containers cannot write, so the held copy reads what a
   snapshot of the disk would hold at that moment. Postgres replays its write-ahead log when the restored database
   first starts, as after a power cut, and an Engine's SQLite does the same; the database's `postmaster.pid` is left
   out, so a restored database never takes it for a process still running. The database is held first, so nothing
   the archive holds can name what its database does not.
3. **A pause is not a stop.** A request that reaches a held container waits and is answered: the gateway never answers
   502 for a backup, and a Turn is held, never cut. Nothing has to start again, so no Engine and no worker are down
   when the backup ends; each held container is read running, unpaused and, where it was healthy before the backup,
   healthy again before the backup reports, with the seconds it held the install. One that was not healthy before (an
   Engine that keeps failing its check) is named and not waited for, so it never fails a backup it did not cause.
4. **A backup cut off while it holds the install** names each container in `.install-paused` before it pauses it. The
   exit handler lets them run again, and so does the next run of the installer, which the updater's minute tick runs,
   before it does anything else. The file goes only once each container it names runs again or is gone: while Docker
   cannot tell a container's state, it stays for the next run, and no backup replaces it until each container it names
   runs again. A file that cannot be written holds nothing, and a container Docker paused but cannot say is held stops
   the backup with everything running again. The writers are listed again right before the hold, so one that started
   during the live copy is held too.
5. **Where Docker cannot pause a container** (some rootless setups), or one it would hold is restarting (it may run
   again during the copy, and no pause holds it), the stack, every Engine and every work sandbox stop for the held copy
   and start again as they were, as every backup did before.
6. **An automatic update asks again before it holds or switches anything.** The updater names the moment it decided in
   `GTMWORKS_AUTOMATIC_UPDATE`. Right before the backup and right before the switch, `gtmworks update` asks every
   Engine's own live work, as the quiet hour reads it (ADR 0058, #3096), and the app's record of a person's use
   (`install_updates.used_at`); an Agent working, an Engine whose work cannot be known, or a use at or after that
   moment, holds the update (an update the 24-hour fallback decided, named in `GTMWORKS_AUTOMATIC_FALLBACK`, is held
   by what holds the fallback in ADR 0058 through to its switch: live work, or an Engine not checked live whose saved
   count says an Agent works; an Engine that answers neither way never holds it, so none can hold updates for good): nothing is switched, the backup taken is kept
   for a later try (ADR 0058, #4451), the update stays due with the time it has waited and is not counted as failed (exit 76). Update now and a person's own
   `gtmworks update` name no moment and never wait (ADR 0058).
7. **Ready means every Engine answers and the worker works.** An install or an update probes every Company's Engine's
   `/health`, not only the first one's, and waits for the worker's first pass without an error since it started (the
   line the image's boot proof waits for), before it prints ready or records the release it runs.

## Consequences

- An update's backup no longer turns into an outage: the longest a Member waits is the held copy, which grows with
  what changed while the live copy ran, not with the install's size.
- A backup needs free space where Docker keeps its volumes, about the size of the data it copies, beside the archive.
  A copy that fails (a full disk) stops the backup with nothing changed: the release that runs keeps serving.
  A staging volume an earlier backup left is removed first, and one that cannot be removed stops the backup: a copy
  never lands on what another run left.
- A file written through a shared memory map without a write call may keep its change time; the Engine's SQLite and
  Postgres write with write calls, and nothing in the install writes its data through a map.
- A restore and its archive layout are unchanged: an archive made before this decision restores as it did, and one
  made after it restores with releases before it.
- `GTMWORKS_BACKUP_SLOW_PREPARE` and `GTMWORKS_BACKUP_SLOW_COMPRESS` (seconds, tests only) slow the live copy and the
  compression, so a proof can read the app while a backup runs.
- The held copy copies again whole every file that changed while the live copy ran, a database relation segment of up
  to 1 GB included, so a busy database holds the install longer. The backup says how long it held, and the every-Engine
  install area measures the longest wait a Member meets.
- A socket (an Engine's `gateway.sock`) is the door of a running process, not data, and is no entry of the archive.
- The first update onto the release that brings this decision backs up with the installer of the release before it,
  which stops the install for its copy, and its updater does not check again after the quiet hour: both come with the
  files of this release, so they hold from the update after it.
- An automatic update checks for the last time right before the installer starts. An installer that then takes its
  own backup (a release whose migrations drop tables, ADR 0036) takes it after that check; it serves while it copies,
  and a check inside the installer would need the Engines' busy read there too.
