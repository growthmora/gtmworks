# An install left alone: what loses work, stops it or says something untrue

Tested from 24 December 2026: the `gtmworks` command, the updater, the backup and the restore, the start of every part, and what grows or ends in a year. A real install was used, with the pinned Engine and a fake model: made by the one line, filled with work, copied, destroyed, restored, updated, cut off by power cuts and filled up.

**State:** in progress, 24 December, 09:20 UTC. "Merged" is on `main`; "open" is a pull request on its way; "ready" is written and tested, and waits for a free place (three open at once).

## Faults, by what they cost

### 1. Work or a sign-in lost, or a copy that does not restore

| What happened | State |
|---|---|
| **A restore cut off by a power cut left an empty gtmworks**, and `gtmworks status` advised the command that would have opened it as a new, empty install. The same when the updater itself was putting a backup back. | #4788, open |
| **After a restore every Agent was signed out of every App with a browser sign-in.** The same after an update that was put back from its full backup. | #4707, merged |
| **One file named "How to link to your shop.md" or "Lead -> Sale.png" in an Agent's work made every backup fail its check**: no nightly backup from then on, updates stopped, and a failed archive left every night. | #4716, merged |
| **After a power cut in the middle of an update, nights went by without a backup** and nothing said so. | #4750, merged |

### 2. An install that stops, or that a person has to repair

| What happened | State |
|---|---|
| **A backup could fill the disk the database is on, to the last byte**, and left its half copy there. Its log also held the whole archive a second time. | #4737, merged |
| **The logs grow without end.** The gateway alone writes about 90 MB a day with nobody signed in, over 30 GB a year. | ready |
| **An update cut off by a power cut left the worker stopped for good**: pages open, and no Agent answers. | #4750, merged |
| **An update cut off while an Engine was replaced could not be finished**: a half made container stood in the way of every later try. | #4776, open |
| **One command run with `sudo` broke the updater, the backup and the status** for the person who installed, without a word. | #4731, merged |
| **A wrong clock stopped the updater**: after a moment in the future was written down, it waited for that date. | #4741, merged |
| **An update that had come up healthy was rolled back because a clean-up step failed**, and would be each time. | #4723, merged |
| **Old Engine and database images were never removed**, and on a path with a space no old download was. Downloads cut off stayed too. | #4752, merged |

### 3. Something told that is not so

| What happened | State |
|---|---|
| `gtmworks status` said "All 7 services are healthy" with the Plan board down, never said when the last backup was made, and named an updater "every minute" that had not run for days. | ready |
| `gtmworks backup <folder>` put the backup in another folder than the one typed, and named a path that was not there. | ready |
| Settings › Backup did not say that what an Agent's screen is signed in to is left out. | ready |
| A restore ended on a database notice, not on "restored". A restored install said its update had failed. | ready; #4788 |

### 4. A longer stop than needed

| What happened | State |
|---|---|
| **After a power cut a chat waited 5 minutes** for an answer that the old Engine process still seemed to be writing. An App could not be signed in to again where the cut left root's files. | #4781, open |
| **A `gtmworks restore` typed by mistake on a working install stopped every Agent and the pages before it refused.** Now it refuses in under a second and stops nothing. | ready |

## Tried and found sound

- **The disaster.** An install with a chat and its file, a Routine, a Task, a Skill, an Agent's memory, the Plan board and an App: copied, every container, volume and file removed, installed again on a newer build, restored. All 208 database tables, the stored files, the encryption settings and the work folder came back identical. Only the App's sign-in was lost (#4707), and with the fix it came back too.
- **A copy from the last release.** An install of v0.4.0 was updated by its own old command to today's code, went back to v0.4.0 with the command the update advises, and its copy was restored on today's code. Sign-in, files, work, Skill and memory were there each time.
- **An update whose installer is broken**: the old version keeps serving, on its own files, and the message says so.
- **A restart with work running**: the Routine that was due while the server was off ran once, the message in the queue was sent once, and both were answered.
- **Power cuts** in a backup, before the migrations, while the Engines start and in the last checks: with the fixes above, all recover on the updater's first run.
- **An almost full disk**: with 300 MB left a backup is refused and changes nothing; with 1650 MB left it is made and never leaves less than about 1300 MB.
- **What ends on a date**: the install's own keys end in 2100. The Engine turns its own logs over and removes old Routine output by itself.
- **Read in the code and held by the repository's tests, not driven here**: a download that stops, a migration that fails, new pages that do not come up, two backups at once.

## Left, with the reason

- **A file name with a line break in it stops the backup.** It names the file, and the page says so. Links and line breaks cannot be told apart in an archive's list.
- **A backup whose own date is in the future** keeps one of the three places until that date.
- **An update cut off in the seconds after the new version was recorded** still reads as failed; the version that serves is the new one, and the next update is offered as usual.
- **Images left before #4752** are not removed by it, because nothing wrote down that they were gtmworks's: see the last section.
- **#4544** and **#4730** are another session's.

## Questions for Omar

1. Nothing measures the disk. Who should be told when it is nearly full: the install owner in the updates window, by email, or both?
2. When the updater has not run for a day, no new version and no nightly backup comes. `gtmworks status` will say it. Should the app say it too?
3. A backup leaves out what an Agent's screen is signed in to (ADR 0032). Should it be in the backup?
4. With automatic updates off, an update that a power cut left half installed waits for Update now. Should it finish by itself?
5. The bounded logs name Docker's own `json-file` kind for every container, over a host that chose another kind. Is that right for every install?

## What could not be judged here

Steps for Hermes on the live install. None stops anything.

1. `gtmworks status`: every service healthy, and the updater there.
2. `ls -la backups/`: one new `gtmworks-*.tgz` for each of the last nights, none ending in `.failed-check`.
3. `docker images nousresearch/hermes-agent`: each version but the one that runs can go, with `docker image rm <id>`.
4. `sudo sh -c 'du -sh /var/lib/docker/containers/*' | sort -h | tail -3`: how large the logs are today.
5. `find . -not -user "$(id -un)" -not -path './.work-disks/*' | head` in the install's folder: nothing is expected.
6. `systemctl list-timers | grep gtmworks` or `crontab -l`: the updater's schedule, which this machine cannot run.
7. In Settings › Apps, after the next restart of an Engine: each App still says that it is connected.
