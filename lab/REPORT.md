# An install left alone: what loses work, stops it or says something untrue

Tested from 24 December 2026: the `gtmworks` command, the updater, the backup and the restore, the start of every part, and what grows or ends in a year. A real install was used, with the pinned Engine and a fake model: made by the one line, filled with work, copied, destroyed, restored, updated, cut off by power cuts and filled up.

**State:** finished, 24 December, 12:15 UTC. Every pull request named here is merged. The whole suite, asked for on the last of them with all the others in it, is green, its 22 install jobs included.

## Faults, by what they cost

#4844 repairs a fault of my own: #4797 had made a broken backup read as an install that is not empty, and the whole suite found it.

Every fault was reproduced first, on a real install unless its pull request says otherwise, and each fix has a test that fails without it.

### 1. Work or a sign-in lost, or a copy that does not restore

| What happened | Fixed in |
|---|---|
| **A restore cut off by a power cut left an empty gtmworks**, and `gtmworks status` advised the command that would have opened it as a new, empty install. The same when the updater itself was putting a backup back. | #4788 |
| **After a restore every Agent was signed out of every App with a browser sign-in.** The same after an update that was put back from its full backup. | #4707 |
| **One file named "How to link to your shop.md" or "Lead -> Sale.png" in an Agent's work made every backup fail its check**: no nightly backup from then on, updates stopped, and a failed archive left every night. | #4716 |
| **After a power cut in the middle of an update, nights went by without a backup** and nothing said so. | #4750 |
| **A Git copy an Agent made on the same disk is broken after a restore** ("bad object HEAD"). A backup keeps only the first name of a file that has two. | Left: question 1. Settings › Backup says it since #4821 |

### 2. An install that stops, or that a person has to repair

| What happened | Fixed in |
|---|---|
| **An update run by hand to a version whose pages do not start had no way out**: `install`, `update` and `restore` each refused and named the other. (Update now puts the version before back by itself.) | #4808 |
| **A backup could fill the disk the database is on, to the last byte**, and left its half copy there. Its log held the whole archive a second time. | #4737 |
| **The logs grew without end.** The gateway alone wrote about 90 MB a day with nobody signed in, over 30 GB a year. | #4795 |
| **An update cut off by a power cut left the worker stopped for good**: the pages open, and no Agent answers. | #4750 |
| **An update cut off while an Engine was replaced could not be finished**: a half made container stood in the way of every later try. | #4776 |
| **One command run with `sudo` broke the updater, the backup and the status** for the person who installed, without a word. | #4731 |
| **A wrong clock stopped the updater**: once a moment in the future was written down, it waited for that date. | #4741 |
| **An update that had come up healthy was rolled back because a clean-up step failed**, and would be each time. | #4723 |
| **Old Engine and database images were never removed**, and on a path with a space no old download was. Downloads that were cut off stayed too. | #4752 |
| **An Engine that cannot read its own settings file never started again**, because of a script that only chooses the dashboard's theme. Rare. | #4824 |

### 3. Something told that is not so

| What happened | Fixed in |
|---|---|
| **Settings said "The update failed" for good**, with the version from before, after the person had updated or repaired gtmworks on the server. And an update that met a person's own one was called a failure. | #4817 |
| `gtmworks status` said "All 7 services are healthy" with the Plan board down, never said when the last backup was made, and named an updater "every minute" that had not run for days. | #4797 |
| On a full disk, `gtmworks status` advised a repair and never named the disk. | #4819 |
| An update the disk had no room for said "Check this machine's internet access". | #4797 |
| A version typed wrong said "Check this machine's internet access". | #4837 |
| `gtmworks backup <folder>` put the backup in another folder than the one typed. | #4797 |
| Settings › Backup did not say that what an Agent's screen is signed in to, and links between files, are left out. | #4797, #4821 |
| A restore ended on a database notice, not on "restored". A restored install said its update had failed. | #4797, #4788 |
| Two people reading the same Agent's list at once: the one who was behind could be told that nothing had changed. | #4781 |

### 4. A longer stop than needed

| What happened | Fixed in |
|---|---|
| **After a power cut a chat waited 5 minutes** for an answer that the old Engine process still seemed to be writing. An App could not be signed in to again where the cut left root's files. | #4781 |
| **A `gtmworks restore` typed by mistake on a working install stopped every Agent and the pages before it refused.** Now it refuses and stops nothing. | #4797, #4844 |

## Tried and found sound

- **The disaster.** An install with a chat and its file, a Routine, a Task, a Skill, an Agent's memory, the Plan board and an App: copied, every container, volume and file removed, installed again on a newer build, restored. All 208 database tables, the stored files, the encryption settings and the work folder came back identical. Only the App's sign-in was lost (#4707). Done again with two Companies, and once more on the published `main` with most of the fixes in it: the person was still signed in, the earlier chats were there, and the Agent answered.
- **A copy from the last release.** A copy made by v0.4.0 restores on the published `main` with its files, work, chats and sign-in. An install of v0.4.0 updates to it by its own old command.
- **An update that goes wrong.** A migration that fails: the pages never stopped, and the version before serves on. New pages that do not start, with Update now: the version before is back by itself, with about a minute away, and Settings says so. A broken installer: the version before serves on. A download the disk has no room for: Docker clears it and nothing stops.
- **Update now, the automatic update and `gtmworks update` in the same moment**, two backups at once, a backup and an update at once: one at a time, each once.
- **A restart with work running**: the Routine that was due while the server was off ran once, the queued message was sent once, and both were answered. An upload that is cut off leaves nothing half behind.
- **Power cuts** in a backup, before the migrations, while the Engines start, in the last checks and with a full disk: with the fixes, all recover on the updater's first run.
- **A full disk.** The database stops, the pages still open, and 15 seconds after there is room it serves again. A backup that would not fit is refused and changes nothing.
- **An install nobody uses** writes nothing to its database. The Engine turns its own logs over and removes old Routine output.
- **By reading, not by a year on the clock:** the install's own keys end in 2100.

## Left, with the reason

- **A file name with a line break in it stops the backup**, on purpose: it stops rather than lose the file. The updates window says that the nightly backup failed, and its log names the file to rename.
- **A backup whose own date is in the future** keeps one of the three places until that date.
- **An update cut off in the seconds after the new version was recorded** still reads as failed; the version that serves is the new one, and the next update is offered as usual.
- **Images left before #4752** are not removed by it, because nothing wrote down that they were gtmworks's: see the last section.
- **#4544** and **#4730** are another session's. The chat tests that fail in the suite after each merge (#4802, #4815) are the chat's.

## Questions for Omar

1. **Should a backup keep every name of a file?** Today it keeps the first and drops the others (ADR 0048), which breaks a Git copy an Agent made on the same disk. Keeping each as a file of its own is safe for a restore and makes the archive larger by those files. I would do it.
2. **Who is told that the disk is nearly full?** Today only `gtmworks status` says it. I would say it in the updates window, to the install owner.
3. **Should the app say that the updater has not run for a day?** Until it runs there is no new version and no nightly backup, and only `gtmworks status` says so. I would say it in the same place.
4. **Should a backup hold what an Agent's screen is signed in to?** ADR 0032 leaves it out. I would leave it out: the page says it now.
5. **With automatic updates off, an update that a power cut left half installed waits for Update now.** Should it finish by itself? I would let it: the person did ask for that update.
6. **The bounded logs name Docker's own kind of log for every container**, over a server that chose another kind. I would keep it, unless someone sends their logs elsewhere.

## What could not be judged here

Steps for Hermes on the live install. None stops anything.

1. `gtmworks status`, after the next update: every service healthy, the date of the newest full backup, and no line about the updater or the disk.
2. `ls -la backups/`: one new `gtmworks-*.tgz` for each of the last nights, none ending in `.failed-check`.
3. `docker images nousresearch/hermes-agent`: each version but the one that runs can go, with `docker image rm <id>`.
4. `docker inspect -f '{{.Name}} {{.HostConfig.LogConfig.Config}}' $(docker ps -q --filter name=gtmworks)`: every line names 20m and 5 after the next update. `sudo sh -c 'du -sh /var/lib/docker/containers/*' | sort -h | tail -3` says how large the logs are before it.
5. `find . -not -user "$(id -un)" -not -path './.work-disks/*' | head` in the install's folder: nothing is expected.
6. `systemctl --user list-timers | grep gtmworks` or `crontab -l`: the updater's schedule, which this machine cannot run.
7. In Settings › Apps, after the next restart of an Engine: each App still says that it is connected.
