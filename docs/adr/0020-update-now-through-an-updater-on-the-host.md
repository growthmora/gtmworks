---
status: accepted
date: 2026-11-20
---

# Update now goes through an updater on the host; the web app never controls Docker

Hermes's decision of 2026-11-20 (#443), reversible. Built with #443. It keeps [ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)'s rule that no container of the install reaches Docker.

## Context

The install owner should take each new gtmworks version with one click, as T3 Code's "Update ready" does (#442 tells them one exists). An update stops and recreates every container, so whatever runs it needs Docker on the server. Giving the web app Docker would mean anyone who broke into the web app owns the server.

## Decision

- The install puts a small **updater** on the host, run as the user who installed, every minute: a systemd user timer, or a cron line where systemd user units are missing. It is the `gtmworks` command itself (`gtmworks updater`), so it always matches the version installed. The one line, `gtmworks install` and every `gtmworks update` that moves to another version write it again; nothing removes it.
- The web app only records **that the install owner asked** (#917, decision 0156): `request_install_update()` sets one row, `public.install_updates`, to `requested`. No database role the app uses through the API reaches that row otherwise, the service role included: reading goes through `install_update()`, which answers the install owner only, and the install owner's switches and the updater's results are written by the updater as `postgres` inside the database container. Until #446 the web container held the database password (its environment was the whole `.env.install`), so a break-in into the app could write the row directly. It now holds neither the password nor the JWT secret, so it reaches the row only as the service role does; the switches are still recorded as the install owner's preference, not a security boundary, and the boundary is the next point.
- The updater **chooses the version itself**: it runs `gtmworks update` with no option, exactly as a person would, under the same update lock, so it goes to the newest version of the install's own channel. It reads four values from the row (the button, automatic updates, the state and how long ago a person last used the install) and passes none of them on. The worst a broken-in web app can do is start a normal update to the official newest version.
- **Who can click:** the install owner alone (#917, decision 0156), as the one who installs and updates the install (GLOSSARY); an Administrator of a Company who is not the install owner is refused. `gtmworks update-button off` hides the button and makes the updater ignore any request; it is on by default.
- **Automatic updates wait for a quiet hour** (Omar, 2026-12-12, #2889): `gtmworks auto-update on` makes the updater run the same update by itself; off by default. It runs only once the install has been quiet for 60 minutes in a row: no action by a signed-in person in the app, and no Engine with an Agent working. While it stays quiet, every run (every minute) asks whether the channel holds a newer version and installs it, so versions published one after another go in on the runs after them, with no hourly gap. Each run that finds an update due and the install not quiet writes one line to the updater's log saying why (someone used gtmworks N minutes ago, an Agent is working on a named Engine, an Agent worked N minutes ago), and `gtmworks status` says "Automatic updates: on, waiting for a quiet hour (last use N minutes ago)". Update now is a person's own choice and never waits.
  - **A person's use** is recorded by the app on the update row itself, `public.install_updates.used_at`, which the updater already reads as `postgres`: `note_install_use()`, run as the signed-in person, moves it to now at most once a minute, and only for an active member of a Company, so the updater waits a minute longer on it than each wait reads; no role of the app reads it. It keeps the time alone, never who or what, and it is about people, so it is gtmworks's to keep (ADR 0033). The middleware calls it for a request that writes (a message, a click that saves, a server action) and for the browser's own navigation to a page. Next takes its own headers off before the middleware sees a request, so a page followed inside the app says so itself: the root layout's `InstallUse` posts to `/api/install-use` on each move. A tab left open that only reads on a timer (fetch GETs, a stream, a prefetch) is not use, nor is a page's own POST that follows a sign-in until it is connected, which says so with the `x-gtmworks-poll` header.
  - **An Agent working** is asked of every Engine's own `GET /health/detailed` (Bearer auth; Hermes's `gateway_busy` and `active_agents`, nothing counted anew) on every run while automatic updates are on, and the updater keeps the time it last saw one in `.gtmworks-busy-at`. An Engine that does not answer is not busy (#2119). The rule that went ahead over a busy Engine after 60 minutes is gone: a working Agent holds the update with no limit but the fallback.
  - **Is a newer version out?** Asked every minute, so the updater reads the channel's own image tag (`main`, or `stable`, which the release workflow moves to the newest stable release) with `docker pull`, never GitHub's API, which answers a machine without a token 60 times an hour. A tag naming a build the install runs, or one an automatic update already found nothing newer behind (`.gtmworks-auto-checked`), is no news; a tag that cannot be read is no news either. The update itself still chooses the version as before. The pull can take minutes, so a person's use and the Engines are read again after it, before the update begins.
  - **Fallback:** an update due for 24 hours (`.gtmworks-auto-due` keeps since when) with no quiet hour runs at 04:00 server time, after every Engine reports no Agent working, and never within 5 minutes (and the minute above) of a person's action. The log says it ran as the fallback.
  - Tests shorten the waits: `GTMWORKS_UPDATE_QUIET_WAIT` (the 60 minutes), `GTMWORKS_UPDATE_FALLBACK_WAIT` (the 24 hours) and `GTMWORKS_UPDATE_FALLBACK_HOUR` (04).
- **One failure, then a pause:** for an hour after a failed update a new request is refused, so clicking again does not repeat a backup-and-restore cycle while the same release is still the newest. An automatic update keeps the same pause (#2889): for an hour after an update fails, automatic or Update now, counted from when it failed, the updater asks nothing automatically (`.gtmworks-auto-failed`), so a quiet install never repeats the cycle every minute.
- **Safety:** every update takes the backup it already takes. When the new version does not come up healthy, the update puts the previous release back itself if no migration ran; if one ran and the new version never recorded itself as running, the updater restores the update's own backup with the previous version (`gtmworks restore <archive> --version <previous> --yes --no-backup`: that backup is the data from before, and the half-started install cannot be backed up again). The row then says `failed` with the version still running, and the app shows it.

## Considered options

- **The web app runs the update** (Docker socket in the web container). Rejected: one break-in owns the server.
- **A request that names the version.** Rejected: the web app would choose what the server runs.
- **A small daemon listening on a port.** Rejected: one more service to secure and keep running, where a timer and the database already exist.

## Update ready reads the published image, not the branch (#468)

Update ready (#442) used to read `lib/whats-new.json` from the `main` **branch**, while the updater installs the published `:main` **image**. The image lags the branch by a whole CI and release run, and never catches up to a commit whose CI failed, so in that window the app offered what the updater could not install and **Update now** did nothing.

- The offer now reads the commit the published `:main` index records in its `org.opencontainers.image.revision` annotation — the same value the release workflow compares before publishing (#448), so there is one source for "the newest main" and not a second one. The app fetches an anonymous pull token for the public package, then the index, over HTTPS: it still chooses no version and still reaches no Docker.
- A merge with no published image yet offers nothing, and a main install is offered only the entries that image carries that its own build lacks.
- When the updater finds nothing newer after the install owner's request, it records `current` with the version still running, and the install owner reads that they already run the newest gtmworks rather than the same offer coming back.

## Consequences

- A click reaches the server within a minute, not at once.
- A user's systemd timers run only while that user is signed in unless linger is on: the install says so and prints `sudo loginctl enable-linger <user>` when it cannot turn it on itself.
- A machine with neither systemd user units nor cron gets no updater; the install says so, and `gtmworks update` still works.
- The updater's last run is kept in `.gtmworks-updater.log` in the install folder, readable by the install user only.
