---
status: accepted
date: 2026-12-12
---

# A backup holds the install still for a moment instead of stopping it

From #3079. Every update backs the install up before it switches versions (ADR 0058), and an update that drops tables
backs it up again before its first migration (ADR 0023). Both used the installer's `backup` path, which stopped the
whole stack, every Engine and every work sandbox, wrote and compressed the archive, then started everything again.

An install can also name a store outside the server, where the same held moment is kept in two parts and only what changed is
sent: [ADR 0116](0116-a-backup-can-go-to-a-store-outside-the-server-in-two-parts-of-one-moment.md). What follows is the archive's shape.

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
- The copy and the archive are written while gtmworks serves, often on the disk the database is on, so neither may fill it:
  a copy that would leave less than 1 GB free there is not begun, and the archive stops before the last 1 GB
  (`GTMWORKS_BACKUP_SPARE`, in MB, tests only). The helper that compresses keeps no log: Docker wrote all it printed there
  too, as text, over four times the archive's size.
- The held copy copies again whole every file that changed while the live copy ran, a database relation segment of up
  to 1 GB included, so a busy database holds the install longer. The backup says how long it held, and the every-Engine
  install area measures the longest wait a Member meets.
- The check unpacks the archive once, for three readers. Node hands them the bytes, not BusyBox `tee`, which moves 1 KB
  at a time and made the check longer than the compression (#5816). The backup says how long the check took and how much
  it read.
- A socket (an Engine's `gateway.sock`) is the door of a running process, not data, and is no entry of the archive.
- The first update onto the release that brings this decision backs up with the installer of the release before it,
  which stops the install for its copy, and its updater does not check again after the quiet hour: both come with the
  files of this release, so they hold from the update after it.
- An automatic update checks for the last time right before the installer starts. An installer that then takes its
  own backup (a release whose migrations drop tables, ADR 0036) takes it after that check; it serves while it copies,
  and a check inside the installer would need the Engines' busy read there too.

## What is copied when (#4493, amended 2026-12-23 and 2026-12-31)

Every update used to take the full backup. On a large install it copies for about 20 minutes, any use of gtmworks in
that time held the automatic update, and most of it is the Agents' own files, which most updates do not change. A copy
of the database alone took about 3 seconds. Omar accepted the price on 2026-12-23: if the Agents' files are damaged, up
to a day of their work can be lost.

| When | What is copied |
| --- | --- |
| An automatic update of an install on the main channel that moves the pages alone (#4492, ADR 0058) | the database alone |
| Update now, or `gtmworks update` typed by a person, on the main channel, when the release's installer says the same and a full backup finished within 26 hours (#5774) | the database alone |
| One Company's Agents taking the version the pages run (#4492) | nothing: the last full backup must have finished within 26 hours, or that Company waits |
| Any other update: an install that follows tagged releases and a cutover that drops tables included | the full backup, as above |
| Every night, on every install with the updater | the full backup, as above |

Where each copy is, and what is gone when the server is (#5818, #5819, ADR 0116):

| Copy | With no store named | With a store named | When the server is lost |
| --- | --- | --- | --- |
| The full backup: the nightly one, an update's own, the one before tables are dropped, a restore's own of the data it replaces, `gtmworks backup` | an archive in `backups/` | in the store, and no archive here | without a store it goes too; with one, everything up to the last good backup comes back |
| The copy of the database an update or a restore takes | `backups/` | `backups/` | it goes too, in both |
| What was written since a backup that was put back (`written-since-backup-*`) | `backups/` | `backups/` | it goes too, in both |

With a store named, "the last full backup" of this table and of the items below is the store's last good one.

1. **The release's own installer says whether the database is enough** (`install.sh agents-follow`, since #4492; an
   updater from before it asks `leaves-agents`), before anything of it is placed, by what it would start against what
   runs. It says no for a cutover the database has not applied, a service around the app (database, sign-in, the
   database's API, storage, gateway) that would be made again, reads a changed file or does not run, another pinned
   Engine, an Engine whose plugin the release does not name as one its pages work with (#4491), and anything it cannot
   read. The update asks again right before its first migration, and stops there as
   a wait when the answer changed, and every try after it takes the full backup until an update is installed.
2. **A copy counts only once it was read back whole** (`pg_restore` to nowhere). When it cannot be made or read, nothing
   is updated. It is a `pg_dump` of the one database, taken while everything serves: it holds nothing still.
3. **The full backup runs once a night** from the updater's own run, from 03:00 server time, so nothing more is installed
   on the host. It is due until it was made, so one missed while the server was off is made when it is back. It holds the
   update lock from start to end.
4. **The nightly backup never uses item 5 above.** Nobody chose its moment and an Agent may be working, so where Docker
   cannot hold a container still it fails and says so, instead of stopping everything.
5. **A copy is no full backup.** It has a name of its own (`database-<date>-<number>.dump`), is kept by the same number
   counted apart, and is never what "the last good backup" names. A nightly backup that failed is shown in the install
   owner's updates window with the date of the last good one, read from the archives still on the disk.
6. **A copy goes back beside the database that serves.** It is loaded into an empty database of the same server; only a
   whole one, that the release can run and that names the same Companies' Engines, takes the other's place, by renaming
   both in one transaction. So a copy that fails changes nothing, and the server's roles and keys, which no copy of one
   database holds, are the ones there. An update that copied only the database and does not come up is put back this way
   with the release from before; no Engine is touched.

7. **A person's update asks the same question** (#5774). It always took the full backup, so whoever asked got the slower
   path, and the one a full disk stops, for a release that needed seconds. It now takes the full backup only when the
   installer says no, a copy was refused since the last update, no full backup finished within 26 hours, the version it
   moves to is not the newest of the main channel, no updater is installed to give the Agents the version later, or
   nothing newer is out and it brings the Companies that wait. The line it prints says which. It still waits for nobody:
   when the second asking of item 1 finds that the answer changed, it goes again at once with the full backup.
   **Its price** is the automatic update's: a restore after it puts the database back to the moment of the update, and the
   Agents' files back to the last nightly backup, so up to a day of the Agents' file work can be lost if those files are
   damaged.

Considered: a physical copy of the database's folder (it needs the held copy above, or a replication connection the
install does not open, and a restore that replaces the volume); restoring over the serving database with
`pg_restore --clean` (one that fails half way leaves neither).
