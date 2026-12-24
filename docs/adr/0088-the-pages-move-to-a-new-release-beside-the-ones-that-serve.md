---
status: accepted
date: 2026-12-24
---

# The pages move to a new release beside the ones that serve, and each half of an update has its own holds

Issue #4495 (spec #4489). It amends [ADR 0058](0058-update-now-through-an-updater-on-the-host.md): what holds an automatic update is said for each half apart. It is built turned off, and is turned on by hand on the one designated install after its independent acceptance (#3506).

## Context

- An update had two halves since #4492: the pages (the app, the worker, the Plan board and the database's staged migrations) and each Company's Agents. The pages still waited for an hour without anybody, because replacing them cut whoever was there.
- What an app process holds while Agents work can pass to another process ([ADR 0081](0081-the-right-to-act-for-a-running-turn-passes-between-two-web-processes-that-both-follow-it.md)), and staged migrations are applied while the version before serves ([ADR 0023](0023-a-change-the-previous-release-cannot-run-against-is-staged.md)).
- The private warm-up of #3504 starts a candidate beside the app, checks it and routes to it. It allows changes of appearance only, and leaves every stream and job with the old process for good, so a second one never follows.

## Decision

### What holds each half

| | The pages half | The Agents half (one Company's) |
|---|---|---|
| Goes | as soon as the build is seen, whoever works | when that Company's own Agents have finished (ADR 0058) |
| Held for good, for that build, until a quiet hour takes everything together | a cutover; a new pinned Engine; a change to a service around the app; a running plugin the release does not name; a Plan board migration that does not say it is staged; a migration that needs longer than people may wait; anything of these that cannot be read | |
| Held until it changes | too little free memory or disk (a quiet hour then takes everything together); a build not proved to be the one main's checks published; pages still open of the version before the last | an Agent at work, or one that cannot be asked; no full backup from the last 26 hours; the ten minutes in which the pages may still go back by themselves |
| After a failure | the build is not tried again for a day, by any automatic path; a newer one is, after the usual hour | tried again after an hour |
| Copied first | the database | nothing (the nightly backup) |

Why it waits is on the updates screen the install owner already has, and in `gtmworks status`. Update now, a person's own `gtmworks update` and an install that follows tagged releases are as they were.

### How the pages move

1. **Both versions are containers of the install's own Compose services** (`scripts/pages-switch.sh`). A service scaled to two keeps the old container as it is and gets one made from the new files. When the old one is removed, the new one is the service's container just as Compose would have made it, so every other command finds the install as it knows it, and the next switch starts from the same place.
2. **Nothing asks for a service by its name while there are two**, since both answer to it. The gateway's file names containers (`lib/pages-route.mjs`), and each container keeps its place in a file of its own (`lib/web-place.mjs`): what it is, who holds, which Plan board is its version's. The file outlives a restart of the container, so one that Docker starts again is never a second holder. This settles what ADR 0081 left open.
3. **The order is: private start, private checks, takeover, visitors, worker, timers.** Until the takeover nothing of anyone's has changed. Each app is the other's backup at the gateway, for a request that found nothing listening.
   The check signs in as an Administrator who is there already, by a session the host opens for two minutes and deletes (`lib/pages-check.mjs`). #3504's makes a Member for it: everyone in that Company would see one come at each release, a one-person Company would become a team, and the database lets nobody delete a Member.
   It asks for everything eight times over, and with it how the new version takes a message: one to an Agent nobody has, which the database refuses, so nothing is written. A process that does not hold yet passes such requests to the one that does; the check, which has the install's key, is answered by the new one itself. Without it the first message after a switch was the first the new process ever handled, and waited up to 2.1 s.
4. **One owner of each thing.** The Turns pass by ADR 0081. The old worker ends its pass and stops before the new one starts, and jobs wait in the database for those seconds. The Plan board's timers belong to the process that holds one advisory lock of the database (`addons/plan-board/timers.mjs`): the old one lets go once its passes have ended, then the new one asks.
5. **An open page keeps its own build.** Each signed-in page holds one socket to the web process of the build that drew it (`lib/page-open.mjs`) and nothing else. The gateway sends that build what the page asks its build for: files, reads of a page, Server Actions. Everything else goes to the version that holds. No page is loaded again.
6. **One version is kept beside the one that runs.** It is the way back, for ten minutes whoever is connected, and after that until nobody has been for two minutes. A device that sleeps longer than that counts as gone. Newer builds wait for it, and then the newest goes. An hour without anybody does not take it from a page that is still open; a person's own update does.
7. **Going back moves the visitors** and never the data: the database keeps what was written since, as its changes are staged. It happens by itself when a private check fails, when the new version stops answering within its first ten minutes, and when a run was cut off before the switch was whole. `gtmworks pages-switch back` does it by hand, until a Company's Agents have taken the new version. After that the old app only stands in while the new one starts again.
8. **A run that was cut off is undone, not finished.** Every step before the last has the same way back, so there is one thing to get right.
9. **People wait at most a moment for a migration.** Only what is new is sent; a lock not had in 0.8 s is let go, and a transaction over 1.8 s is ended by the database. A release that needs more is the quiet hour's.

It is off until `gtmworks pages-switch on` is run on the host, which writes a marker outside the install that names this folder and this machine. `gtmworks pages-switch off` turns it off.

## Considered options

- **Extending the held path of #3504 in place.** Its candidate is a container outside Compose, which nothing can later take for the install's app, so a second switch has nowhere to start. Its measure of free memory and disk and its build identity are used here. Its presentation-only path stays held beside this one until #3506 has judged both; on an install with this switch on it is never asked.
- **Finishing a run that was cut off.** Rejected: each step would need both a way on and a way back.
- **The worker and the timers as leases in a table.** Rejected: a lease can run out under a slow pass. A connection's lock ends with its process and not before.
- **Counting requests to tell who still uses the old version.** Rejected: a page left alone asks for nothing for hours, and still needs its own files at the next press.

## Consequences

- A tab that stays open all day holds the next version. The updates screen says so. It is the price of never loading a page again.
- The machine needs room for two apps and two Plan boards for as long as one is kept.
- A migration of the Plan board that the version before runs on says so with a line that starts `-- staged` (`addons/plan-board/README.md`). One that does not is safe, and waits for a quiet hour.
- Each switch's times are kept in `.gtmworks-switches`: when the build was made, when this machine saw it published (at most a minute late), and when it was live.
- What each journey waited, measured on a real install, is in [`docs/measurements/pages-switch.md`](../measurements/pages-switch.md).
