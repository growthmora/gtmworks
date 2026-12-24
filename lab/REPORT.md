# An install left alone: what loses work, stops it or says something untrue

Tested from 24 December 2026: the `gtmworks` command, the updater, the backup and the restore, the start of every part, and what grows or ends in a year. A real install on the main channel was used, with the pinned Engine and a fake model: made by the one line, filled with work, copied, destroyed, restored and updated.

**State:** in progress. First version, 24 December, 06:45 UTC.

## Faults, by what they cost

### Work or a sign-in lost

| What happened | Now |
|---|---|
| **After a backup was restored, every Agent was signed out of every App with a browser sign-in.** The links that say who has a sign-in are left out of a backup, and nothing made them again. The same after an update that was put back from its full backup. | #4707 |
| **One file called "How to link to your shop.md" or "Lead -> Sale.png" in an Agent's work made every backup fail its check.** No nightly backup was kept from then on, every update that needs a full backup stopped, and each night left a failed archive as large as a backup. | Fix written |

### An install that stops, or that a person has to repair

| What happened | Now |
|---|---|
| **The logs grew without end.** The gateway alone wrote about 90 MB a day with nobody signed in, over 30 GB a year, on the disk the database is on. | Fix written |
| **An update that had come up healthy was rolled back because a clean-up step failed**, and would be each time it was tried. | Being fixed |
| **On a path with a space, the downloads a newer version replaced were never removed**: the installer took the first half of its own folder's name for another install. | Being fixed |

## Tried and found sound

- **The disaster**: an install with a chat and its file, a Routine, a Task, a Skill, an Agent's memory, the Plan board and an App, copied, every container, volume and file removed, installed again on a newer build and restored. All 208 database tables, the stored files, the encryption settings and the work folder came back identical. Only the App's sign-in was lost (above).

## Left, with the reason

To be filled in.

## Questions for Omar

To be filled in.

## What could not be judged here

To be filled in.
