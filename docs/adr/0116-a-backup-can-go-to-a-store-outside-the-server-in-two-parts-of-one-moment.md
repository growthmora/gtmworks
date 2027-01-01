---
status: accepted
date: 2026-12-31
---

# A backup can go to a store outside the server, in two parts of one moment

From #5818, and #5819 for items 9 to 12. It adds a second place to [ADR 0057](0057-a-backup-holds-the-install-still-for-a-moment-instead-of-stopping-it.md), whose
hold and whose check stay as they are.

## Context

- Every full backup is an archive on the server's own disk. It is lost with that disk, it is written whole every night however little
  changed, and it needs room for a copy of all the data beside the archive.
- Most of an install changes seldom: the Agents' files, the stored files, most of the database's segments.
- The install must never be held while something waits for a network (ADR 0057: a request that meets the hold waits).

## Decision

1. **An install names one store, or none.** A store is an S3-compatible bucket or a folder on another disk, named with
   `gtmworks backup-store`, which writes, reads and removes a small file there before it saves anything. With one, `gtmworks backup` and
   the nightly backup go there and leave no archive on the server. With none, nothing changes.
2. **restic keeps the store**, run from its own published image, pinned by digest; nothing is installed on the host. It encrypts what it
   sends with a password gtmworks makes, cuts files into pieces and sends only the pieces the store does not hold, and reads no content
   of a file whose size, times and inode are those of the last backup.
3. **A backup is two parts of one name.** The *live* part is the whole install, read straight into the store while everything serves. The
   *held* part is what changed until the hold, with the list of every entry there was at the hold: it is copied to the server's disk while
   the install is held, and sent once everything runs again. Nothing held waits for the network, so a store that stops answering at that
   moment costs nobody a second. An entry of the list is taken from the held part when it is there, and from the live part otherwise; what
   neither holds makes the backup incomplete, and what the list does not name is no part of it.
4. **The live part is trusted only for what it holds as recorded.** Each entry is recorded before restic reads it. One the store then holds
   with another size, time or kind, or not at all, is dropped from the record, so the hold copies it, as it copies whatever changed since a
   second before the live part began.
5. **A backup counts once it was checked**, by a mark (`good`) on its held part, given last. The check is the one an archive has
   (`check_read`: no link, no entry nobody knows, every Company's Engine, its key and `engines.list`), then the store's own structure, then a
   seventh of the stored data read back, another seventh each night. A run cut off anywhere earlier is never listed. The next run removes its lock and
   lists the data it had sent, so nothing is sent twice.
6. **The newest backup of each of 7 days, 4 weeks and 3 months stays** (UTC, weeks from Monday). gtmworks picks them itself
   (`lib/backup-store.mjs`), only after a good backup, and lets both parts of its others go, with those of its runs that never became one.
7. **A restore into an empty install, or to another release, first makes an archive.** `gtmworks restore <name>` checks both parts, downloads them, puts them together and writes the archive
   the same backup would have been. From there everything is ADR 0057's: the same refusals, `--version`, and finishing a restore that was
   cut off. The archive goes once the restore is over.
8. **Keys and password are read from a mounted file by restic's own container**, never given in an argument or an environment that
   `docker inspect` shows, and they are left out of every settings file another container gets. A restore keeps the store this server names, never the
   one the backup's own settings name.
9. **With a store named, its last good backup is the install's last full backup** (#5819): for the 26 hours an update of the pages alone
   asks for, for `gtmworks status`, and for what the updates window and a failed night say. An archive on the server no longer counts. An
   update of the pages alone asks the store nothing, so one that does not answer never holds it up.
10. **An update that needs a full backup, and the one before a migration that drops tables, take it in the store**, with the same check, in
   that same run, before anything changes. When the store does not answer, nothing changes. The backup of the last update, one a
   waiting update keeps and one a restore goes back to stay in the store whatever item 6 would let go.
11. **Going back to the release a backup was made on is done in place** (#5819). The data volumes stay; what the backup does not name is
   removed, and restic writes only the files that differ, each compared by its content. The held part is written last. The same checks
   come first, and what was written since the backup is saved first, as with an archive (ADR 0058). A run that stops in the middle leaves
   `.install-restoring`: nothing serves, the line says what to run, and the same run goes on from there, the updater's own within the hour.
12. **After seven good nightly backups in the store the archives gtmworks made in `backups/` are removed**, each named in the log. A failed night does
   not count and does not begin the count again; naming another store does. An owner's own file, the copies of the database and what was
   written since a backup stay.

## The price

- **A restore into an empty install, or to another release than the backup's, downloads all it puts back first**, and needs room for the data, the
  archive and the restored copy at once.
- **Going back in place reads every file here to compare it**, and brings a file that differs back from the pieces the server does not hold; restic
  counts such a file whole. While it runs there is no second whole copy of the data on the server.
- **An update that needs a full backup now needs the store.** While it does not answer, only the pages alone can move.
- The password is a second thing to keep. Without it nobody reads the backups, gtmworks included.
- A store is meant for one install. Each install has a name of its own there (`.gtmworks-backup-store-id`, in its folder and in no backup), on
  its locks and its parts of a backup, so a second server that names the same store, such as one a backup was tried on, never removes a
  backup of the first or a lock that one holds. The price: a server that is gone leaves at most 14 backups in the store that nothing lets go.
- A backup makes a few hundred requests and reads a seventh of the store each night. A provider that charges for what is read back counts that.
- restic keeps its lists in the staging volume while a backup runs, at most 256 MB between steps, and they go with it, so each night reads the
  lists from the store again.
- A store that stops answering in the middle is waited for by restic for about 15 minutes, then that night's backup fails. One that does not
  answer at the start fails within a minute.

## Alternatives not taken

- **Copying each night's archive to a bucket.** The whole install is sent every night, since a compressed archive shares nothing with the one
  before, and it still needs twice the room on the server.
- **One part, read while the install is held.** The hold would last as long as the network takes.
- **One part, read live.** The database, the files and the Engines would each be of another moment.
- **restic's own `forget --keep-daily`.** It counts snapshots, and knows neither that two make one backup nor which was checked.
- **Restoring every backup from the store straight into the volumes.** A backup of another release needs that release's migrations and
  Engines settled first, which the archive's path does. Item 11 takes the straight way only where nothing of that is asked.
- **Keeping the update's own archive on the server beside the store.** It is a second full copy of all the data, taken for minutes of use.
- **Keeping restic's lists on the server between nights.** It saves a download of a few megabytes, and leaves a cache beside the data that
  only this one tool can clean.
