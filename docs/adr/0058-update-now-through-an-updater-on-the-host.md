---
status: accepted
date: 2026-11-20
---

# Update now goes through an updater on the host; the web app never controls Docker

Numbering: written as ADR 0020, a number two other records held ([full power first](0020-full-power-first-limits-only-after-a-real-problem.md), [the work sandbox image](0059-the-work-sandbox-image.md)); renumbered 0058 by #3043. A mention of "ADR 0020" about Update now, the updater or automatic updates, outside this repository, means this record.

> Amended by [ADR 0088](0088-the-pages-move-to-a-new-release-beside-the-ones-that-serve.md) (#4495, 2026-12-24): on an install that has it turned on, the pages half of an update waits neither for a quiet hour nor for idle Agents, and that record says what holds each half. Everywhere else this one stands as it is.

Hermes's decision of 2026-11-20 (#443), reversible. Built with #443. It keeps [ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)'s rule that no container of the install reaches Docker.

## Context

The install owner should take each new gtmworks version with one click, as T3 Code's "Update ready" does (#442 tells them one exists). An update stops and recreates every container, so whatever runs it needs Docker on the server. Giving the web app Docker would mean anyone who broke into the web app owns the server.

## Decision

- The install puts a small **updater** on the host, run as the user who installed, every minute: a systemd user timer, or a cron line where systemd user units are missing. It is the `gtmworks` command itself (`gtmworks updater`), so it always matches the version installed. The one line, `gtmworks install` and every `gtmworks update` that moves to another version write it again. A machine has one updater (#4499): the timer, once enabled, takes the cron line out, and a run that cannot reach the user's systemd (one cron started) keeps the enabled timer, which it finds by its link on disk, and adds no cron line. `gtmworks status` says so where both are there.
- The web app only records **that the install owner asked** (#917, decision 0156): `request_install_update()` sets one row, `public.install_updates`, to `requested`. No database role the app uses through the API reaches that row otherwise, the service role included: reading goes through `install_update()`, which answers the install owner only, and the install owner's switches and the updater's results are written by the updater as `postgres` inside the database container. Until #446 the web container held the database password (its environment was the whole `.env.install`), so a break-in into the app could write the row directly. It now holds neither the password nor the JWT secret, so it reaches the row only as the service role does; the switches are still recorded as the install owner's preference, not a security boundary, and the boundary is the next point.
- The updater **chooses the version itself**: it runs `gtmworks update` with no option, exactly as a person would, under the same update lock, so it goes to the newest version of the install's own channel. It reads four values from the row (the button, automatic updates, the state and how long ago a person last used the install) and passes none of them on. The worst a broken-in web app can do is start a normal update to the official newest version.
- **Who can click:** the install owner alone (#917, decision 0156), as the one who installs and updates the install (GLOSSARY); an Administrator of a Company who is not the install owner is refused. `gtmworks update-button off` hides the button and makes the updater ignore any request; it is on by default.
- **Automatic updates wait for a quiet hour** (Omar, 2026-12-12, #2889): `gtmworks auto-update on` makes the updater run the same update by itself; off by default. It runs only once the install has been quiet for 60 minutes in a row: no action by a signed-in person in the app, and no Engine with an Agent working. While it stays quiet, every run (every minute) asks whether the channel holds a newer version and installs it, so versions published one after another go in on the runs after them, with no hourly gap. Each run that finds an update due and the install not quiet writes one line to the updater's log saying why (someone used gtmworks N minutes ago, an Agent is working on a named Engine, an Agent worked N minutes ago), and `gtmworks status` says "Automatic updates: on, waiting for a quiet hour (last use N minutes ago)". Update now is a person's own choice and never waits.
  - **A person's use** is recorded by the app on the update row itself, `public.install_updates.used_at`, which the updater already reads as `postgres`: `note_install_use()`, run as the signed-in person, moves it to now at most once a minute, and only for an active member of a Company, so the updater waits a minute longer on it than each wait reads; no role of the app reads it. It keeps the time alone, never who or what, and it is about people, so it is gtmworks's to keep (ADR 0033). The middleware calls it for a request that writes (a message, a click that saves, a server action) and for the browser's own navigation to a page. Next takes its own headers off before the middleware sees a request, so a page followed inside the app says so itself: the root layout's `InstallUse` posts to `/api/install-use` on each move. A tab left open that only reads on a timer (fetch GETs, a stream, a prefetch) is not use, nor is a page's own POST that follows a sign-in until it is connected, which says so with the `x-gtmworks-poll` header.
  - **An Agent working** is asked of every Engine on every run while automatic updates are on, and the updater keeps the time it last saw one in `.gtmworks-busy-at`. The rule that went ahead over a busy Engine after 60 minutes is gone: a working Agent holds the update with no limit but the fallback.
    - Since #3096 the answer is the Engine's own live one: inside the Engine, as its user, Hermes's own client of the gateway's owner-only control socket asks `identify`, the unscoped `active-work` verb (every profile it serves, delegations included) and `identify` again; nothing but kinds and counts leaves the Engine, and nothing new is exposed on a network. Hermes's `GET /health/detailed` (`gateway_busy`, `active_agents`) derives its count from the saved `gateway_state.json`, which an installed Engine kept at 1 after its last Agent finished, so an idle install never had its quiet hour.
    - A live answer that is missing, unsupported, malformed or from another gateway is no proof of idle and holds the quiet hour; the saved count then says what is known, and holds the 04:00 fallback too when it says an Agent works. An Engine that answers neither way (its gateway down, its container paused) never holds the fallback, so no Engine holds the install's updates for good. An Engine whose container Docker names exited, created or dead holds nothing: an update cannot cut work on an Engine that is down (#2119); one Docker cannot be asked about, or that is restarting, counts as not answering. `scripts/engines-busy.mjs` decides; the log and `gtmworks status` say whether a person, live work, an Engine that could not be checked or the rest of the hour holds it, and name a saved count that disagrees.
  - **Is a newer version out?** Asked every minute, so the updater reads the channel's own image tag (`main`, or `stable`, which the release workflow moves to the newest stable release) by its digest alone (`docker buildx imagetools inspect`), never GitHub's API, which answers a machine without a token 60 times an hour. It downloads no image (#3064): an update that waits for an Agent used to pull the tag every minute, and each move of the tag while it waited left a whole image behind with neither a tag nor a digest. A machine that cannot read the digest that way pulls the tag as before, and every pull of `main` or `stable` writes the exact image ID it brought to `.gtmworks-pulled`; the updater then has the installer remove, under its lock, the recorded downloads that no container, update, go-back or the running release needs. A tag naming a build the install runs, or one an automatic update already found nothing newer behind (`.gtmworks-auto-checked`), is no news; a tag that cannot be read is no news either. The update itself still chooses the version as before. A pull can take minutes, so a person's use and the Engines are read again after the check, before the update begins.
  - **Fallback:** an update due for 24 hours (`.gtmworks-auto-due` keeps since when) with no quiet hour runs at 04:00 server time, after every Engine reports no Agent working, and never within 5 minutes (and the minute above) of a person's action. The log says it ran as the fallback.
  - Tests shorten the waits: `GTMWORKS_UPDATE_QUIET_WAIT` (the 60 minutes), `GTMWORKS_UPDATE_FALLBACK_WAIT` (the 24 hours) and `GTMWORKS_UPDATE_FALLBACK_HOUR` (04).
- **One failure, then a pause:** for an hour after a failed update a new request is refused, so clicking again does not repeat a backup-and-restore cycle while the same release is still the newest. An automatic update keeps the same pause (#2889): for an hour after an update fails, automatic or Update now, counted from when it failed, the updater asks nothing automatically (`.gtmworks-auto-failed`), so a quiet install never repeats the cycle every minute.
- **Safety:** every update takes the backup it already takes, or, on the main channel, when an automatic one moves the pages alone, a copy of the database alone (#4493, #4492, [ADR 0057](0057-a-backup-holds-the-install-still-for-a-moment-instead-of-stopping-it.md), "What is copied when"). The backup keeps the install serving and holds its writers still only for a moment ([ADR 0057](0057-a-backup-holds-the-install-still-for-a-moment-instead-of-stopping-it.md)); an automatic update asks again right before that backup and right before it switches, and a Member who came back or, unless it moves the pages alone (#4492), an Agent that began working since the quiet hour holds it (#3079).
  - **A backup is used by a later try** (#4451): an automatic update that waits after its backup, for people, an Agent or a held install lock, keeps the archive, and a later try uses it instead of taking another, whatever version it moves to: the archive is of the release that runs, not of the target. It is used only while it is less than 2 hours old, counted from when it began, the install still has the release, the data volume and the migrations it was taken on, and the file is the recorded one by its SHA-256 (`.gtmworks-deferred-backup`); otherwise the try backs up again. Why: a backup of a large install takes about 20 minutes, so a try that always backed up again needed the quiet wait and those minutes in a row. Neither asking is loosened: the try starts after the full quiet wait and asks again right before it switches. Update now and a person's own `gtmworks update` always take their own.
  - **What a restore loses:** what people wrote after the backup was taken. So the line that says how to go back names that moment, for every update, since people also work while Update now backs up.
  - **What was written since a kept backup is saved before the updater puts it back** (Hermes, 2026-12-23, #4451): a kept backup can be up to 2 hours older than the switch, and nobody asked for its restore, so the updater never puts one back by itself over work it has not saved.
    - Before the switch the update dumps the database into `backups/database-before-update.dump`, on the schema of the release that runs. The last asking comes after it, so a use after the dump holds the try. A dump that fails means the kept archive is not used: the try takes a full backup. The dump goes once the install runs a release whole.
    - Only when the new version does not come up, the updater stops the services, every Engine and work sandbox and saves the files changed since the backup began (`install.sh save-since`): Storage, the Engines' volumes and the work folders, without what a backup leaves out, and every file of a SQLite database when one of them changed. They stay stopped for the restore. A normal update pays nothing for this.
    - Both go in `backups/written-since-backup-<UTC time>/`, a name no restore or pruning takes for a backup, readable by the install user only. The log says when the backup was taken, that what was written since is not in the running install, and where it is. Nothing is merged back, and a person removes the folder. What went into the database between the dump and the put-back, while the update ran, is in neither, as with any update's own backup, and the log says so.
    - A restore, or a Company added or given other limits, ends the use of a kept backup: a restore replaces the data without a new volume, and a Company's Engine key is in a file no dump holds.
    - When they cannot be saved (a full disk), nothing is restored: what was stopped starts again, the data stays as it is, the failure is recorded as not recovered, and the log gives the restore command and says what it loses.
    - An update that took its own backup, automatic or not, puts it back as before.
  - **An update that fails:** when the new version does not come up healthy, the update puts the previous release back itself if no migration ran; if one ran and the new version never recorded itself as running, the updater restores the update's backup with the previous version (`gtmworks restore <archive> --version <previous> --yes --no-backup`: that backup is the data from before, and the half-started install cannot be backed up again). The row then says `failed` with the version still running, and the app shows it.

## Each Company's Agents update by themselves (#4492, amended 2026-12-23 and 2026-12-31)

One working Agent held the whole install's update, every Company's. On the main channel an automatic update now has two
halves, and what holds each is its own:

| | What it is | What holds it |
| --- | --- | --- |
| The pages | the app, the worker, the Plan board, the database's staged migrations | a person's use in the last hour, as above. An Agent at work does not: no Engine and no work sandbox is touched |
| One Company's Agents | its Engine with gtmworks's plugin, its work sandbox and that one's helpers, always together | that Company's own Agents at work, an Engine that cannot say, no full backup finished within 26 hours, the hour after a start that failed |

- **What cannot be split keeps the path above, whole:** a cutover, a new pinned Engine, a change to the services around
  the app, pages the release does not name as proven with the plugin some Engine loaded (#4491), and anything the
  release's installer cannot tell (`install.sh agents-follow`). So do an install
  that follows tagged releases, and the finish of an update that did not finish. A release that said no while Agents
  worked is not asked again before the quiet hour (`.gtmworks-needs-quiet`).
- **Update now and a person's `gtmworks update` take the two halves too** (#5774), at once and whoever works, when the
  installer allows it, a full backup finished within 26 hours and the updater is there to finish the second half. They keep
  the whole path in the cases above and in those of [ADR 0057](0057-a-backup-holds-the-install-still-for-a-moment-instead-of-stopping-it.md),
  "What is copied when", item 7. The price: a restore after such an update puts the database back to the moment of the
  update, and the Agents' files back to the last nightly backup, so up to a day of the Agents' file work can be lost if
  those files are damaged.
- **What the pages' half costs a working Agent.** Its Turn, Run or Card lives in the Engine and goes on; the app finds it
  again when it is back (ADR 0046). For the seconds the app restarts, a call an Agent makes to gtmworks itself (the Plan
  board's tools) is answered that gtmworks cannot be reached. Moving the pages with no such gap is #4495.
- **Each Engine runs from files of its own.** A release's Engine files, template and plugin used to be written over the
  ones every Engine mounts. An Engine reads them at any start, by itself too, so a Company that waits would have met
  another release's files after a restart of the server. They are now in a folder named by what is in them
  (`.engines/.releases/<plugin>-<files>/`), never written again; an Engine's own file names its template there and its
  work sandbox's image, and those lines, written in one rename, are all that moves a Company from a release to another.
  `.engines/.release` holds the lines of the release the install runs whole: a Company waits while its Engine's file has
  others, so nothing else records who waits. The first update to this layout starts every Engine once.
- **Whether an Agent works is asked of the Engine, each time, and kept nowhere.** The gateway's `active-work` does not see
  a private Conversation's Turn, which runs in the Engine's other process: its management listener's idle proof
  (`GET /api/health/idle`) is asked beside it, for the quiet hour too. Measured: [agents-update](../engine-probes/agents-update.md).
- **Nothing is cut between the asking and the stop.** The last asking is made inside the Engine with nothing new let in,
  by what Hermes has for it: its emergency stop holds Routines, the board and messages, its drain refuses new Runs, and
  the management listener's retirement permit refuses a private Conversation's next message and proves in the same step
  that none is being answered. Work found under them lets everything go again and leaves the Company for the next run. The
  Engine is stopped right after, and is let go once the new one reaches its work sandbox. An emergency stop a person
  pressed is never lifted.
- **An Engine that does not come up whole is put back** with its work sandbox on the version before, and that Company is
  not tried for an hour. The Engine's file from before stays beside it until the move is whole
  (`.engines/<Engine>/.env.before`), so a run cut off at any step is undone by the next run of the installer, the
  updater's own minute tick included, or finished when the new Engine is up already; it pauses that Company as a failure
  does. A new Engine keeps the emergency stop alone, so a message may reach it before its Company's move is whole: an
  Engine at work is never stopped to go back, and the next run looks again.
- **The fallback.** A Company that has waited 24 hours is also tried at 04:00, once a night, with new work held back for up
  to five minutes while the running work finishes, since a look once a minute can always meet some. Work that goes on
  longer holds it, as it holds the fallback above.
- **It finishes what an update began.** Companies that wait go on taking the release after automatic updates are turned
  off, since the pages already run it; Update now, and `gtmworks update`, bring them all at once when nothing newer is out,
  with the full backup.
- **What the install owner sees** is one line in the updates window, naming each Company that waits and why, for them
  alone; `gtmworks status` says the same by the Engine's name. The updater writes it on its own row
  (`install_updates.agents_waiting`): why its last look left a Company, never what an Agent does.

Considered: holding the app's network off the Engine while it is asked (a message then fails instead of being refused,
and the Engine's own Routines and board go on); Hermes's `pause-for-update`, which cannot be taken back once asked, so an
Agent found working would be waited for and then stopped; keeping who waits in the database (a second record of what the
Engine's file says).

## An update that did not finish finishes itself (#3411)

On Omar's live copy (2026-12-14) an automatic update failed while starting the Engines on a passing Docker fault (a stop that "did not receive an exit event"). Its migrations may have run, so the install stayed on the new release's files with the release from before still serving, and every later run of the updater refused at `gtmworks update`'s check that the files are those of the release it runs: automatic updates stopped silently until a person ran `gtmworks install`.

- When the install's files are not those of the release it runs, a run of the updater carries out `gtmworks install` itself instead of `gtmworks update`, under the same rules as any update: an automatic one in a quiet hour, after the hour's pause that follows a failure; Update now at once. It needs nothing newer on the channel: it finishes the release it began. A person's own `gtmworks update` keeps its refusal and its message.
- A failure that leaves the install in that state is recorded with the reason `unfinished`; nothing is put back from the update's backup, since its migrations may have run. The updates window says the update finishes by itself, and `gtmworks status` says "Automatic updates: on, waiting to finish the update that stopped N minutes ago" (or, with automatic updates off, that the updater finishes it in the next quiet hour).
- **With automatic updates off too** (31 December 2026): someone asked for that update, and no nightly backup is made until it is finished, so an install a power cut left half updated went without one until somebody looked. The updater finishes the release that was begun, under the same quiet hour, and brings nothing newer.
- An Engine start whose stop Docker answered with "did not receive an exit event" is tried once more, a few seconds later, when the container has stopped (`scripts/install.sh`, `engine_up_again_once`); a container still running, or the same answer twice, fails as before.

## What the install owner sees of an update (#3409)

Omar (2026-12-15) was interrupted by every update on the `main` channel: What's new opened by itself as a dialog after each build, and Update now's progress window, docked under the page (#3098), pushed a Conversation's composer up and stayed until closed. It now tells and never interrupts:

- **One place:** the item at the foot of the sidebar, the install owner's alone, shown with its accent-green dot (named for a screen reader) whenever there is something to say: a newer version waits, an update runs, the last update failed, or What's new holds entries not seen yet. With nothing to say there is no item.
- **The updates window** opens only when it is pressed: What's new first (the entries not seen, then the earlier ones counted), then the running update's stage and measured bar or how the last update ended with its reason and what to do, then the newer version with Update now and the command. Opening it records the entries and the result as seen; a failed update keeps its dot until the window was opened.
- **What the server says of itself** (#5766): that its disk has less than 3 GB left, or that the updater has not run for a day, each with the date or the room left and `gtmworks status` to look closer, until it is so no more. Every run of the updater writes both on the row (at most every ten minutes, or when what it says of the disk changes). An updater that never ran is told by `gtmworks install` and `gtmworks status` alone.
- **Nothing on the page:** no dialog opens by itself after an update and no window is docked under the page, so no update moves the composer or any page control. An update's start and its end are each one toast (the shell's own, an overlay that takes no room) for 8 seconds, never stacked; pressing it opens the window. The page reads the update's state once a minute, and every few seconds while one runs, so an automatic update is seen too.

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

## Automatic main updates need an auditable eligible pair (#3503)

The designated GTM Works main-channel install alone may take an automatic main update under the new eligibility decision;
every other install keeps the updater path it already has. The designation is trusted host-side state in the install
owner's private state folder (`$XDG_STATE_HOME/gtmworks/designated-main`, or `~/.local/state/gtmworks/designated-main`),
naming the canonical install folder and the machine's `/etc/machine-id`. It is not a web setting, a command, a request
header or a client-selected scope: unknown hosts and other installs are denied, even with automatic updates on.

On that install, before an automatic main update, the updater resolves the exact published app and the Plan board Add-on
it pins from successful main CI provenance and immutable platform digests (accepting an unchanged Add-on reuse only when
its recorded tree equals the target commit's `addons/plan-board` tree), validates the running web, worker and Plan board
against the recorded pair, proves the whole running-to-target delta and its rollback are presentation-only (compiled CSS
alone, with every other build, dependency, startup, server/client, authorization, protocol, job, stream, Engine, worker,
data, migration/cutover, schema and Add-on contract section unchanged), and records the decision with its reason in
`.gtmworks-eligibility.json`. A held decision keeps the update due without the failure pause and is re-evaluated on the
next run; the aged 04:00 fallback and an unfinished-update repair never bypass it. An eligible proof is revalidated under
the update lock before the backup and before the switch; a moved reference, stale callback, superseded proof, wrong
platform, mismatched pin, missing evidence or unknown running state switches nothing and waits.

No promotion path (private warm-up, paired routing or rollback) is enabled by this decision; it only proves what may
advance. ADR 0067's attempt/generation identity, ADR 0057's serving backup, the quiet hour, the failure pause and the
protected quiet path are preserved.

## The private warm-up path stays held on the isolated install (#3504)

The updater carries the private warm-up and atomic paired rollback path, exercised only in isolation: it needs the
same designated-main marker and a second private host marker (`$XDG_STATE_HOME/gtmworks/warm-switch`, schema=1,
install=, host=) that no command writes, so activation stays held pending the open-tab continuity track (#3505) and
independent acceptance. It warms one exact candidate page process privately beside the serving owner, proves real
authenticated app and Add-on-gate probes, validates the paired routing file with `nginx -t` before replacing the
served file and reloading once, and commits only a verified pair; a failure before or after commit routes back to
verified last-good by routing alone, keeping the owner's backup for the owner and never restoring it over newer data.
The journal (`.gtmworks-pair`, with last-good files and routes under `.gtmworks-warm/`) makes crash recovery
deterministic under the update lock, blocks a third version while a pair is active or a rolled-back candidate still
has retained clients, and never retires a candidate on elapsed time alone.
