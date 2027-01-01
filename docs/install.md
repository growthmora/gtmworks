# Installing and running gtmworks

The full guide to installing gtmworks, running one or many Companies on it, updating, backing up and restoring it, and how its releases are made. For what gtmworks is, start with the [README](../README.md).

## Install

On a Linux server with Docker, run:

```sh
curl -fsSL https://raw.githubusercontent.com/growthmora/gtmworks/main/scripts/get.sh | sh
```

It installs the latest stable release into `~/gtmworks`: it downloads that
release's two files (`docker-compose.install.yml` and `install.sh`) from its GitHub
Release, generates the secrets, pulls the images by digest and starts gtmworks.
Nothing is built on the server and no source is downloaded. Options go after
`sh -s --`, for example `... | sh -s -- --version vX.Y.Z` (the published tags
are on the [Releases page](https://github.com/growthmora/gtmworks/releases)):

- `--version vX.Y.Z` installs that release instead of the latest.
- `--channel main` installs the newest build of `main`, which no release has
  tested yet. Main publishes no GitHub Release, so its two files are written from
  inside that image (`scripts/release-assets.mjs`) for the digest just pulled.
- `--dir <folder>` installs into another folder. One machine runs one install
  (its containers and volumes are all named `gtmworks-install`), so the line
  refuses a second folder while another one runs gtmworks, before changing anything.
  It also refuses a folder without the keys of gtmworks data Docker still holds
  (containers removed, volumes kept), and names the folder that made it: each
  install keeps the creation time of its data volume (`.gtmworks-data`), so an old
  folder whose data another install has since made anew is refused too.

It also puts a `gtmworks` command in `~/.local/bin`, and adds that folder to the
PATH in your shell profile only when no profile names it yet (`~/.profile`, and
`~/.zshenv` when your login shell is zsh, which reads no other); open a new shell
to use it. `gtmworks status` reports each service's health and every
Company's Engine; `gtmworks backup`, `gtmworks restore` and `gtmworks update` are
described below.

Run every command as the user who installed gtmworks, never with `sudo`: that user is
the one its files belong to and the updater runs as. A command run as anyone else is
refused before it changes anything, with the same command to run as that user. An
install whose files an earlier `sudo` took gets them back by itself, on the updater's
next run.

Before it changes anything, the line checks for Docker and Docker Compose v2.20+
and stops with a plain message naming what to install. Running the line again (or
`gtmworks install`) repairs and restarts the release the folder runs, keeping its
secrets and data; to move to another release or channel (`--channel stable` on a
`main` install included), use `gtmworks update`. A repair refuses a release older
than the data (see Update). In a folder whose release is not recorded (one installed
by hand from its two release files), the line checks the release against the data
first, and moving to another release is an update, backup first.

Requirements: Docker Engine 25+ with Docker Compose v2.20+ (`docker compose`), POSIX
`sh`, `curl`, `flock` (from util-linux, present on nearly every Linux install),
internet access to pull images, **20 GB free disk** plus room for your data (each
Company's work disk takes up to its limit, 10 GB by default, as it fills), and
the CPU and RAM of one of the two server sizes below. No host Node.js, Git,
Supabase CLI, cloud project or external account is required.

**Server size.** Two sizes, from the install job's measurement (`install-sizes`,
run 44848354569, which prints these numbers on every run) and the Company's Screen
measured on the pinned Engine (#711):

- **Without video: 2 CPU cores and 4 GB RAM.** Idle, the install's own services
  (web app, worker, Postgres, sign-in, REST, Storage and gateway) use
  493 MiB, the first Company's idle Engine 466 MiB and its idle work sandbox 1 MiB: about
  1 GB for one Company, which leaves room for the system, an Engine at work, the
  Company's Screen awake and a few more Companies.
- **With video: 4 CPU cores and 8 GB RAM.** One short render (60 frames of
  1280x720 drawn by Chromium and joined by ffmpeg into a two-second video) took
  13.7 s and peaked at 337 MiB in its sandbox. A sandbox may use up to its limit,
  **2 GB of RAM and 2 CPUs** by default, so each Company rendering at the same time
  needs up to 2 GB and 2 cores more than the size without video.
- **A Company's Screen** is one desktop and browser its Agents share (one awake
  per Company, with one browser profile, so a sign-in on it serves every Agent).
  It costs nothing asleep. Awake, its desktop (Xvnc and Xfce at 1440x900) holds
  about 100 MiB of the Company's sandbox, and 400 to 690 MiB with one page open in
  its browser (a Wikipedia article 405 MiB, YouTube 588 MiB, the Google Ads page
  545 to 687 MiB), peaking at **831 MiB**; the driver `computer_use` runs there adds
  26 MiB. It sleeps after 30 minutes unused. The default sandbox limit of 2 GB holds
  the Screen awake with such a page beside a render, or beside the Agents' own
  commands and code.
- **Each added Company** costs its Engine, 466 MiB idle with its main Agent (the
  same `install-sizes` run; an Engine holding twenty more Agent profiles is measured
  apart, see below), its sandbox, 1 MiB idle and up to its 2 GB limit while it
  works, and its internet exit, a small proxy held to 256 MiB.

The limits are the install's defaults, set in one place (the sandbox service of
`scripts/engine-template.yml`), and the install job runs the render at them on every
run. A Company can have its own: `gtmworks company add --memory 2g --cpus 1.5` gives
the new Company's sandbox those, and `gtmworks company limits "Second Company"
--memory 3g` (or `--cpus 3`, or both) changes an existing Company's, the first one's
included. Memory is a whole number of megabytes or gigabytes (`512m`, `2g`) and CPUs a
number above 0 (`1`, `1.5`); a limit not named keeps its value. `company limits`
starts only that Company's sandbox again, with its work folder kept, while its Engine
and every other Company keep running; if the sandbox does not start with the new
limits (more CPUs than the server has, say), it starts again with the earlier ones and
the command says so. A Company's limits are kept with its own files beside its
Engine's key, so an update, a backup and restore and a repeat install give its sandbox
the same limits; a Company given none follows the install's default. The update that
raised the default to 2 GB (for the Company's Screen) raises a Company's own lower
memory limit to it once and never lowers one; a limit you set after that is kept. A render that needs more memory than its Company's limit is stopped at the
limit, and every other Company's sandbox keeps answering: one Company's video cannot
starve the others.

**Each Company's disk.** A work sandbox writes to nothing of the server's own disk:
its root is read-only, its scratch folders (`/tmp`, 1 GB, and `/var/tmp`, 256 MB) are
memory counted in its memory limit, and its work folder and home (the Screen's
browser profile with its sign-ins, the tools' settings and caches) are on the
Company's own work disk, a filesystem of a fixed size and number of files kept as one
image file under `.work-disks/` in the install's folder. Each Company gets a work disk
of **10 GB** by default; the image grows on the server's disk only as the Company
writes. A command that fills it stops with "No space left on device", and the database,
the app and every other Company keep running. `gtmworks company add --disk 20g` gives
a new Company another size and `gtmworks company limits "Second Company" --disk 20g`
changes one (a whole number of megabytes or gigabytes, at least `1g`): that Company's
Engine and sandbox stop for the moment the disk is resized, with its files kept. A size
below what the disk holds is refused, the command says how much it holds, and the
disk stays as it was. The limits of all Companies together may be more than the
server's disk, so size the server for what your Companies write. Making and mounting
a disk takes a short-lived privileged container from the work sandbox image, with no
network, that exits once the disk is ready ([ADR 0032](adr/0032-a-fixed-size-work-disk-per-company-made-by-a-one-off-privileged-helper.md)). After the server restarts, each
Company's Engine and sandbox start once the gtmworks updater (which runs every minute,
see Update) has mounted its disk, within a minute; on a machine without the updater,
run `gtmworks install`. An update from a release before the work disks moves each
Company's work folder onto its disk, with a disk large enough to hold it.

**The sandbox shares the server's kernel.** A work sandbox is a container, not a
virtual machine: every Company's sandbox, the Engines and the install run on the
one Linux kernel of the server. What holds a sandbox in is Docker: an ordinary user,
no capabilities, no new privileges, a network of its own and its memory, CPU and
process limits. So a flaw in the Linux kernel or in Docker that lets a process leave
its container would let a command an Agent runs (and so a Member, or a web page that
steers the Agent) reach the server and every Company on it. Keep the server's kernel
and Docker updated, run nothing else of value on it, and give a client whose work
must not share a kernel with another's a server of its own.

On a fresh install, the installer's last line is a one-time **setup link**:
`<APP_ORIGIN>/first-run#code=<code>` (http://localhost:3000 unless you set
`APP_ORIGIN`). The code is generated on this server and kept in `.env.install`.
It sits after `#`, a part of the address the browser keeps to itself, so no proxy
or server request log ever receives it; the page sends it only with the setup form.
first-run setup opens only through that link, so whoever runs the installer sets
the install up, not whoever reaches the address first. Lost it? Run the line
again: until setup is finished it prints the same link, and afterwards the
sign-in address instead.

Port **3000** (app and Supabase gateway) must be free; it binds **only to
127.0.0.1**: an install on a machine where another program holds it stops before
it migrates anything. For a remote server, forward it over SSH
(`ssh -L 3000:localhost:3000 your-server`) and open the setup link there. On a
fresh install, enter your name, email, a password of at least 10 characters
(twice) and your first company name; you are signed in at once, with no email
step. You become the first company's Administrator. Setup then closes
permanently and the setup link stops working; later visits sign in with email
and password, and a sign-in lasts 30 days on that browser unless you sign out.
Public sign-ups stay disabled. No demo people or companies are created. People
join by Invite link, and a forgotten password is a password link an
Administrator or a Manager makes from the Team page, or `gtmworks company
password-link` on the server for a Company's last Administrator.

The install starts the web app, worker, Postgres,
GoTrue, PostgREST, file Storage, an Nginx gateway and the first Company's
Engine. gtmworks makes that Engine from a fixed template shipped
with the release: the official Hermes image, pinned by tag and digest and kept
unmodified, with its own data volume, its own generated key and its own network.
The app and the worker join the Engine's network; the Engine joins nothing else,
so it cannot reach the database, the sign-in service, REST, Storage or another
Engine. No container of the install mounts the server's Docker socket. The
installer names every Company's Engine network for the app and the worker in
`docker-compose.engines.yml`, beside `docker-compose.install.yml` in the install
folder, and writes it again before each Compose command it runs; a Compose
command of your own that recreates them keeps them on those networks when it
reads both files: `docker compose --env-file .env.install -f
docker-compose.install.yml -f docker-compose.engines.yml up -d web worker`. An
Engine counts as healthy only while both its Run API and its management listener
answer.

**The work sandbox image ([ADR 0059](adr/0059-the-work-sandbox-image.md)).** Every Company's work sandbox runs it: one image,
built on the Engine's own sandbox image with ffmpeg, Chromium, LibreOffice, Node, Python and the
Arabic fonts added, the Python libraries Hermes tells an Agent it has (`sandbox/requirements.txt`: Excel,
Word, PowerPoint and PDF files, requests, NumPy) and an ordinary user to work as. A release pins it by tag and digest
and the install pulls it, so a release install builds nothing; a source checkout builds
it from `sandbox/Dockerfile`. It takes about **3.87 GB** on disk, with no Open Design since #911 (the install job prints
the measured size on every run). A Company's work folder is a volume, not a copy of the
image, so the image is fetched once for the whole install.

**One Engine per Company ([ADR 0018](adr/0018-an-engine-and-a-work-sandbox-per-company.md)).** Every Company runs on its own Engine, so one
Company's Agents, memory, Skills, Conversations and model sign-in stay in its own
container and are not reachable from another Company's Engine. The installer makes
the first Company's Engine; a later Company gets its own Engine from the same
template when the install owner adds it on the server:

```sh
gtmworks company add --name "Second Company" --owner person@example.com
gtmworks company add --name "Third Company"     # prints a first-Administrator link instead
gtmworks company password-link "Second Company" --email person@example.com   # a password link for its Administrator
gtmworks company list
```

`--owner` names a Person who already has an account on this install; an email that
belongs to no Person is refused before anything is made. With no `--owner`, the
Company's name waits behind a first-Administrator link that the command prints once: whoever
opens it types their name, email and password, becomes that Company's Administrator and lands
in it signed in. Its secret sits after `#` in the address, so only its hash is kept,
it works once, and opening the page without sending the form leaves it open. A lost
link is replaced with `gtmworks company link "Third Company"`, which ends the earlier
one. Until the link is used the Company exists nowhere, and `gtmworks company list`
shows it waiting for its first Administrator. `company add` makes the Engine, waits until it is
healthy, registers it and then makes the Company with that Person as its Administrator, or
holds the name behind the link; the worker then gives the Company its main Agent on
its own Engine. If the Engine does not become healthy the command says so in one line,
removes what it made (its container, volume, network and folder, and its record), and
leaves no Company, so running it again is safe. The Company's work sandbox and exit
are made with its Engine, with the memory, CPU and disk limit `--memory`, `--cpus` and
`--disk` name (the install's default with none), and the Engine must reach the sandbox before the
command says anything; a sandbox that does not start or cannot be reached is removed
the same way, with its work folder and its keys. `gtmworks company list` shows every
Company with the state of its Engine and of its work sandbox, and `gtmworks status`
reports every Engine and every sandbox.
Each Engine adds roughly the memory one Engine takes. The install job prints the memory one idle Engine uses on every run
(`install-sizes`): 466 MiB with its main Agent, as Server size states. An Engine that holds many Agent profiles takes more: the `install-measure`
job's Engine held 825 MiB with twenty of them (below), so size the server for that much per Company with many Agents.

**Agent profiles and isolation ([ADR 0014](adr/0014-one-hermes-profile-per-company.md)).** Inside its Engine a Company keeps the
shape gtmworks has: the worker gives the Company its own profile (`co-<company
id>`), with its own memory, skills and sessions, and attaches the Company's agents
to it; each other agent gets its own `ag-` profile once it moves there, and a
Company's shared space is `cs-<company id>`. Every Agent gets one fixed set of
tools ([ADR 0018](adr/0018-an-engine-and-a-work-sandbox-per-company.md)): web, vision, image generation, skills, a task list, memory,
session search, the question tool and scheduled work. The work sandbox's terminal,
files and code, and the Agent's tools as a whole, are set out in Settings, Company.
Every Agent also gets `computer_use` on its Company's Screen: one desktop and
browser the Engine places inside the Company's work sandbox and the Company's
Agents share, sign-ins included, which starts by itself when an Agent needs it and
sleeps after the Engine's idle time (30 minutes). `browser` and
the desktop and project tools stay off for every Agent, so a member cannot ask an
agent to read another Company's data. An install
was proven with four Agents across two
Companies, and twenty more Agent profiles for capacity: each of the 20 took 0.66 to
1.04 seconds to be ready, the Engine held 775 MiB before and 825 MiB after making
them, and one profile takes 5136 KiB of disk with the Engine's bundled Skills and
1727 KiB without. Those twenty-profile figures come from the `install-measure` job's log, which runs on a push to
`main` and on a manual run only, never on a pull request (#408), and prints them in its line `capacity: …`. Settings,
Company says in one line what every Agent can use and that anything published or spent still waits for a person's
Approval.
Each agent gets its own agent engine profile, with its own memory, once it moves there; until then it shares the company profile with the other agents on it. The agent that was the main agent of a company when the moves began keeps what its agents remembered before, even if another agent is made main later, and an agent moved to its own profile starts with an empty memory. A company still on the shared default profile from an earlier install shares that memory with the other agents of the same Company only: every profile lives in that Company's own Engine, and no other Company's Engine, Agents or people can read it.

The Administrator connects a subscription in Settings, Providers: ChatGPT
signs in from that page. A Company's subscription is signed in once on its own
Engine's root profile, and every Agent of that Company uses it. Another
Company's Engine and its Agents never see it. One account serves one Company, so
each Company signs in with its own account or sets its own API key. Claude signs in
only from the install's command line, with the command shown there, run from this
folder:
`gtmworks sign-in claude --company "<Company id or name>"`.
A Company's API key lives in its own Engine only: gtmworks passes it to that Company's Engine, never to another Company's, and never keeps, logs or shows it.
An install updated from before [ADR 0014](adr/0014-one-hermes-profile-per-company.md) keeps a Company's agents on the shared
`default` profile until its own profile holds a sign-in; the worker then moves it
there. Memory already written on `default` stays there, and earlier conversations
do not carry their Engine context to the new profile.
A backup includes every Company's Engine: each Company's Agents' profiles, rules
and memory, its skills, the Company knowledge, and its conversations' history. A
backup made before this was included holds none of it; restoring one says so in a
line, and the worker makes the profiles again, empty, so the Companies sign in
again.
A backup leaves out what an Engine rebuilds by itself, its tool environments and
their cache, and every link in an Engine's volume or a work folder ([ADR 0048](adr/0048-a-backup-leaves-out-what-an-engine-rebuilds-and-every-link.md)): after
a restore, a tool an Agent had installed is installed again the next time it is used.
Realtime, Studio, analytics and edge functions are not installed. Service settings
follow the [official Supabase self-hosted stack](https://github.com/supabase/supabase/blob/master/docker/docker-compose.yml).

Secrets are generated on this machine in **`.env.install`**, with owner-only
permissions (600), ignored by Git and excluded from image builds. Never commit,
delete or regenerate this file for an existing database; each Engine's key is kept
apart, in that Engine's own `.engines/<name>/.env` (600). An install made before
Supabase Auth had a signing key of its own gains one there at its next update
(`SUPABASE_JWT_SIGNING_KEYS`, #4456), and nobody is signed out by it. A release
from before it, gone back to, refuses a sign-in made since for up to an hour, so a
person may have to sign in again.
`.env.install.example`
documents the keys but deliberately cannot start the app. Public HTTP is rejected;
HTTP is allowed only for this install's loopback origin. For a public deployment,
put HTTPS in front and set `APP_ORIGIN` and `SUPABASE_PUBLIC_URL` to that origin.
Run that proxy on the install machine, pointed at `127.0.0.1:3000`, and have it put
each visitor's address in `X-Forwarded-For` (Caddy's `reverse_proxy` does this by
default; an Nginx `$proxy_add_x_forwarded_for` works too). The gateway reads the
last address in that header, so repeated wrong passwords are limited per visitor
rather than for everyone behind the proxy; the app counts the error and wait
reports a browser sends it per visitor too, taking that address only from the
gateway. The gateway believes the header only from connections that come from the
install machine itself; a container on the install network is never believed. Every process on the install machine is trusted to name
a visitor this way, so do not run untrusted programs on it. With no such header,
every visitor behind the proxy shares one sign-in allowance.

An outside system can start an Agent's Run by sending a signed event to the address on
that Agent's page, `https://<your address>/api/agent-events/<Agent>/<webhook>`. A proxy
that already passes every path to `127.0.0.1:3000` needs no change. Three things to know
if yours does more than that: it must pass the request's body and its signature headers
as they came; it must not write an `X-Request-ID` of its own over a sender's, which is
the event's own id; and a sign-in wall in front of the whole
address must leave this path open, since a sender has no session. An event may hold 1 MB,
and a sender may send 60 a minute. A sender that got no answer sends the same request
again, its time and signature unchanged: signed again with a new time, it is a new event
and starts a second Run.

Run the same command again to resume an interrupted install or start it again.
It preserves secrets and data, and applies only unrecorded migrations, in filename
order, atomically under a database lock. Verification companions and demo seed data
are never applied. Migration history lives in `gtmworks_install.schema_migrations`.

Persistent data lives in Docker named volumes `gtmworks-install_database`
(Postgres), `gtmworks-install_database-config` (database encryption configuration),
`gtmworks-install_files` (Storage files) and `gtmworks-install_hermes` (the first
Company's Engine data); each later Company's Engine keeps its own
`gtmworks-engine-<name>` volume, under Docker's data root (normally
`/var/lib/docker/volumes`). Never use `down -v`
on live data.

### From source

To run a source checkout instead (for development, or a version with no release),
unpack this repository's source archive on the server and, from that directory, run
`sh scripts/install.sh`. It builds the web image there (8 GB RAM including that
build, and internet access for npm packages) and otherwise installs as above. In a
source checkout, `sh scripts/install.sh update [tag or commit]` downloads that
source (latest `main` by default), migrates, rebuilds and restarts; for private
source set `GH_TOKEN` to a GitHub token with Contents read access. The `backup` and
`restore` below run as `sh scripts/install.sh backup` and `sh scripts/install.sh
restore <archive>` there.

## Companies

```sh
gtmworks company add --name "Second Company" --owner person@example.com
gtmworks company add --name "Third Company"     # prints a first-Administrator link instead
gtmworks company add --name "Video Company" --owner person@example.com --memory 2g --cpus 1.5 --disk 20g
gtmworks company limits "Second Company" --memory 3g --cpus 3 --disk 30g   # its work sandbox's limits
gtmworks company link "Third Company"          # a fresh link for a Company still waiting
gtmworks company password-link "Second Company" --email person@example.com   # a password link for its Administrator
gtmworks company list
```

`company add` makes the Company's own Engine from the same template, waits until it is
healthy, and makes the Company with that existing Person as its Administrator; with no
`--owner` it prints a first-Administrator link instead and makes the Company when that link is
sent. `company link` prints a fresh link for a Company still waiting and ends the
earlier one. `company password-link` prints a password link for an Administrator of an
existing Company, one use for 24 hours, for when that Administrator forgot their password
and no other Administrator or Manager can make one from the Team page; it names the Company
and the address and refuses a Person who is not an Administrator there. A Company's last
Administrator, and the install owner, whose link no Administrator makes, get theirs this
way. The secret is only in the printed link; only its hash is kept.

A failed Engine leaves nothing behind and the same command can be run
again. `company limits` changes a Company's work sandbox memory, CPUs and disk and starts
only that sandbox again, and its Engine too when the disk changes (see **Server size**
and **Each Company's disk** under Install). `company list` shows
every Company with the state of its Engine, including one still waiting for its
Administrator, and each Company's work sandbox and its state. `gtmworks status` reports every
Engine and every sandbox beside the services. See **One Engine per Company** under Install for what each Engine holds and
how much memory it adds.

## The Desktop program

gtmworks opens in any browser, so nobody needs this. It is a program for Windows that
holds one install or several in one window, each with its own sign-in, and shows what
waits on you in all of them.

To get it, open the [Releases page](https://github.com/growthmora/gtmworks/releases)
and take `gtmworks-setup-X.Y.Z.exe` from the newest release that lists one. Not every
release does: one that did not change the program carries none, and the one before it is
still the newest. Open the file, then give the program your install's address, the one
you open in the browser.

Windows warns you the first time. The program is not signed: gtmworks has not bought the
certificate by which Windows knows who made a program. So a blue window says "Windows
protected your PC" and names an "Unknown publisher". It means Windows does not know the
file, not that it found something wrong in it. Go on only if you took the file from the
Releases page above: press **More info**, then **Run anyway**. A browser may ask first
whether to keep the file. On a computer a company manages, its administrator may have
turned **Run anyway** off; then use gtmworks in the browser.

The program looks for a newer one when it starts and once a day, fetches it behind the
window and puts it in the next time it starts, or at once when you press **Restart now**.
It checks each file against the checksum its release gives and throws away one that
differs. **Installs › About gtmworks** says the program's release and each install's. An
install that a program is too old for says so in its own place and offers the update;
your other installs go on working.

## Update

```sh
gtmworks update                              # back up (or copy only the database, as below), then move to the latest stable release
gtmworks update --version vX.Y.Z             # or to that release
gtmworks update --channel stable             # a main install back to the latest stable release
```

The install owner can also update from the app: **Update now** asks the install's updater, a
small timer the install puts on the server (a systemd user timer, or cron), which
runs `gtmworks update` within a minute and shows "Updated to <version>", or that
the update failed and which version still runs ([ADR 0058](adr/0058-update-now-through-an-updater-on-the-host.md)). The app never reaches
Docker and never names the version: the updater always takes the newest of the
install's channel.

```sh
gtmworks update-button off                   # hide Update now; the updater ignores requests (on by default)
gtmworks auto-update on                      # install each newer version by itself once an hour passes with no one using gtmworks and no Agent working (off by default; on the main channel, a working Agent holds only its own Company's Agents)
gtmworks status                              # shows both switches and how the updater runs
```

An automatic update asks again right before its backup and right before it switches
versions: a Member who came back or an Agent that began working since it decided holds it.
Nothing is switched, the release you run keeps serving, the backup it took is kept, and
it waits for the next quiet hour (or its 04:00 fallback); the updater's log says why.
That next try uses the kept backup instead of taking another while it is less than 2 hours
old, the install still has the release, the data and the migrations it was taken on, and the
file is unchanged. It saves the database as it is then first, and takes a full backup when it
cannot. If the new version then does not come up, the updater saves what was written since that
backup before it puts it back: `backups/written-since-backup-<date>/` holds `database.dump` (the
whole database as it was right before the update, read with `pg_restore`) and `files.tgz` (the files written since, in Storage, the
Engines and the work folders). The updater's log names the folder; nothing merges it back or
removes it, so remove it yourself once nobody needs it. When it cannot be saved, nothing is put
back, and the log gives the restore command and says what it would lose.
Update now and `gtmworks update` never wait. An update is reported done only once the app
and every Company's Engine answer.

On the main channel, an automatic update comes in two parts:

1. **The pages** (the app, its worker, the Plan board and the database) move once nobody has used
   gtmworks for an hour. Every Company's Agents go on running and working on the version they have. Only the database is
   copied first, which takes seconds, and the log says so and names the copy (`Database copy:`).
   "[What each copy holds](#what-each-copy-holds)" says what that saves and what it does not. The update
   goes ahead only once the copy was read back whole; when it cannot be made, nothing is updated.
2. **Each Company's Agents** then take the new version by themselves, at the first minute none of
   them works, with nobody pressing anything. A busy Company holds nobody else. Its Engine is
   stopped only after it said that nothing runs and let nothing new begin; a message sent in the
   minute it restarts stays in the box with Try again, and a Routine that comes due then runs once,
   right after. An Engine that does not start on the new version goes back to the one before, and is
   tried again after an hour.

A Company's Agents wait, and the Updates window and `gtmworks status` say for which reason, while an
Agent works, while its Engine cannot say whether one does, after a start that failed, and while
there is no full backup from the last 26 hours (the [nightly one](#every-night) is the way back for
the Agents' own files). One that has waited 24 hours is also tried once a night at 04:00 with new work
held back for up to five minutes; an Agent that still works then holds it as before.

#### Pages that move while people and Agents work

This is off, and it is meant for the one install its owner has chosen for it. On the main channel, with automatic updates on:

```sh
gtmworks pages-switch on      # the pages of each newer version go live at any time
gtmworks pages-switch off     # back to waiting for a quiet hour
gtmworks pages-switch back    # the version before serves again, while it is kept beside the new one
```

With it on, the pages do not wait for anybody. The new version starts beside the one that serves, with no
visitor, and is checked. Then it takes over the replies being written, the requests that wait for an answer and the
background work, and only then do people reach it. A page that was already open goes on as it is, and once the new version
has served for ten minutes it loads itself again, at a moment when nobody is using it and nothing on it would be lost: an unsent message,
its files and the place in the page are still there. Each Company's Agents follow as above, once they have finished.

The version before stays beside the new one, ready to take back, for ten minutes and then until every page opened on it
has been closed or loaded again for two minutes. Only one is kept, so a page that is never left alone holds the next version; the Updates window
says so. Going back moves the people and leaves the data: whatever was written since stays.

- **The pages wait for a quiet hour, as described above, when** the release changes the database in a way the version
  before cannot run on, or for longer than people may wait; when it pins another Engine or changes a service around the app; when
  its pages are not proven with the version the Agents run; when the server has less than 1.5 GB of free memory or 4 GB of free disk; or
  when any of this cannot be told. The Updates window and `gtmworks status` say which.
- **A version that fails its checks, or stops answering, is taken back by itself.** Automatic updates do not try that build
  again for a day. A newer one is tried after an hour. Pages opened on
  the version taken back load themselves again in the same way, and then it is removed.
- **A switch that was cut off** (the server restarted) is undone within a minute of the next start.

`gtmworks status` says how long after its publication the last version was live; `.gtmworks-switches` in the install folder has a line for each.

Every other update takes the full backup and moves everything together, once no Agent works: one
that applies a cutover, pins another Engine, changes a service around the app or a file it reads, or
whose pages are not proven with the version some Company's Agents run, and one the updater cannot tell.
So does every update of an install that follows tagged releases.

**Update now and `gtmworks update`** on the main channel come in the same two parts, but start at once, whoever uses
gtmworks and whichever Agent works. They take the full backup instead, and the log says why, in the cases above and when:

- no full backup was finished in the last 26 hours;
- you name a version or another channel;
- the updater is not installed on the server, as it is what gives the Agents the version later;
- nothing newer is out and some Company's Agents still wait: they then all take the version at once.

An update that takes the full backup prints the archive's path, or its name in the
[store](#a-store-outside-the-server) when the install names one (`--no-backup` skips it). It
downloads the new release's two files, pulls its images by digest, applies its
migrations from inside the new image and recreates the containers whose image
changed — every Company's Engine included: an Engine whose image the release
changed is recreated from the new release's Engine template with its own data
volume, its key and its network, so no Company is left on an old Engine. As an
Engine starts, Hermes migrates its root `config.yaml`, and gtmworks runs the same
migrator for every Agent's profile too, with its backups. It keeps
the existing volumes and `.env.install`, downloads no source,
and every file in the install folder stays owned by you. Its last line is the
exact command that goes back to the release you ran before:
`gtmworks update --version <previous>` when the update applied no migration, or,
when it did, `gtmworks restore <archive> --version <previous>`, with the time the backup
was taken: what people wrote after it is lost. An update whose new version does not
come up names it as well, and so do `gtmworks install` and `gtmworks status` until the install is whole; the
database is then copied first in the place of a full backup, and the files written since that backup (in Storage, every
Engine's volume and every work folder) are saved in `backups/written-since-backup-<date>/files.tgz`. Before it changes
anything, that command checks the archive as restore does (only a backup's own
entries, each of them present) and refuses an archive whose database applied a
migration `<previous>` does not carry, or whose `.env.install` that release's own
check refuses; then it names what it replaces and asks you
to type `yes` (`--yes` answers for a script). It then downloads every image that
release runs, and changes nothing when one cannot be downloaded. It then backs up the current data,
makes the install anew with that release, restores the archive and applies that
release's migrations the archive predates (every Engine's data, now in the
archive, goes back with it).

An update whose release drops tables for good also backs itself up, with or
without `--no-backup`: before its first migration it takes a full backup where
`gtmworks backup` puts one (`backups/`, or the [store](#a-store-outside-the-server) the install
names), checks it as a restore would, and prints `Backup:` and the
archive's path or its name in the store. gtmworks keeps serving while it copies, as `gtmworks backup`
does, still on the release you run. A backup that cannot be
written or fails its check stops the update before any migration: nothing is
dropped, the release you run keeps serving, and the message says why. An update
that drops no table takes no backup of its own.

An install made before each Company had its own Engine has every Company on the
one Engine, and this release has no way to give each of them one. With one
Company the update keeps that Company's Engine — its data volume and its key,
with its Agents, their memory, Skills, history, sessions and sign-in — now under
the Engine's own Compose project on a network of its own, with the key moved from
`.env.install` to `.engines/first/.env`, the only place an Engine key is kept.
With more than one Company the update stops before it changes anything: each
Company now needs its own Engine, there is no path for such an install in this
release, no migration is applied, no container is changed, and the release you
run keeps serving. Running the install command again on an updated install keeps
the Engine it adopted.

An install made before the work sandbox gets one for each Company it has, one
or many, from the update: the Company's sandbox, its exit and its work folder,
made beside its Engine as `company add` makes them. Each Engine is recreated on
its own data volume and pinned to its Company's sandbox, so every Agent's
terminal, files and code run there, and the worker brings every Agent, those
made before the update included, to the one fixed set of tools. Agents, their
memory, Skills, history and the Company's sign-in are kept, and so are the files
each Agent made: the update copies the files of the Agent's old Library folder
(`workspace` in its profile, on the Engine's disk) once into the Agent's own
folder of its Company's work folder, never over a file already there and never
into another Agent's or another Company's folder, and leaves the originals on the
Engine as they were. The Company's Agent
level is gone, and its past level changes still read in the Company's log. The
sandbox image is pulled before any migration, so an update whose image cannot be
pulled, like one whose migration fails, leaves the release you ran serving with no
migration applied and no sandbox begun. A sandbox that fails after the migrations
ran (one that does not start, say) leaves the install on the new release, as any
failure after the migrations does: `gtmworks install` finishes the update. Running
the install command again on an updated install keeps every sandbox and its work
folder, and copies no old file again.

An update whose release changes nothing of the Agents (the plugin, the Engine, the work
sandbox) leaves every Company's Engine and work sandbox running. One that replaces no Engine
stops the worker only to replace it. The update says which it was: `The Agents were left running`, or `The Agents
were replaced` with how many Engines and work sandboxes it started again.

When a release pins another work sandbox image, the update pulls it and makes every
Company's sandbox and exit again from it. Each Company's work folder is a volume of
its own, so the files in it are kept; what lives only on a sandbox's own disk (its
home folder and the tool caches there) starts empty.

It refuses a release older than the data: when the database has applied a
migration the chosen release does not carry, a later release migrated it, and
the update stops with a plain message before changing anything. Going back past
a migration is a restore of a backup made before it. If a migration fails, the
transaction is rolled back, the previous release's files are put back and it keeps
serving, and the command exits non-zero naming the migration. If the update fails
after its migrations ran (while starting the new containers, say), the install
stays on the new release: `gtmworks install` finishes it. The same holds when the
machine stops in the middle of an update: the two files of the release it was
moving to are saved and that release recorded first (`.gtmworks-pending.d`,
`.gtmworks-pending`; a main build by its digest), and `gtmworks install` finishes
the update from them. One install runs at a time: install.sh holds a lock on
`.install.lock` that the kernel drops when its process ends, so an install that
was killed never blocks the next run, and one that is still running is never
taken over. `gtmworks update`, `gtmworks install` and `gtmworks restore` hold one
lock for the whole run, kept beside the record of the install folder
(`$XDG_STATE_HOME/gtmworks/update.lock`, by default
`~/.local/state/gtmworks/update.lock`): a second one with the same state folder
stops and says another update is running. The whole command is serialized for
one user only: a run by another user (or with another `XDG_STATE_HOME`) is held
back only while install.sh itself runs, by its lock on `.install.lock`, so run
updates of one install as one user. An install
on the `main` channel updates to the newest main build; the update keeps the two
files of the build it ran (`.gtmworks-main/`, each for two weeks), so its go-back command names that
exact build, `--version main@sha256:<digest>`. The images the last two releases run stay on
the disk; an older one goes, unless a container uses it or you tagged it. The `gtmworks` command itself is
the `get.sh` of the build the folder runs, which each image carries: an install,
an update or a `restore --version` leaves the command of the release or channel it
installed, checked to be the gtmworks installer before anything changes. A release's
`install.sh` leaves its command too, so an update run by an older command, one that
never replaced itself, still ends with the new one.

## Backup

```sh
gtmworks backup                              # dated archive in backups/
```

Backup keeps gtmworks serving: nothing stops or starts again, and Members keep opening and
reading their Conversations while it runs ([ADR 0057](adr/0057-a-backup-holds-the-install-still-for-a-moment-instead-of-stopping-it.md)). It copies the database and its
configuration (which holds each Company's Engine record), the Storage files,
each Company's Engine data volume, each Company's work folder (the files its Agents made
in its work sandbox), each Engine's key file (`.engines/`) and `.env.install` while
everything runs; then it holds still, with `docker pause`, the containers that write them (the
database first, the Storage files, every Company's Engine included, and its work sandbox) and copies
again only what changed meanwhile, so the archive is the whole install at one moment, as a
snapshot of its disk would be. A request that reaches a held container waits and is
answered, and a Turn is held, never cut. Everything runs again before the archive is
compressed and checked as a restore checks it, and the backup says how many seconds it
held the install. The copy needs free space where Docker keeps its volumes, about the size
of the data, beside the archive, and 1 GB more on each disk it writes: a backup that would
leave the database and the Engines less than that stops before it holds anything, and says so. Where Docker cannot pause a container, or one it would hold
is restarting, the stack stops for the second copy and starts again as it was. The update that brings this backs up with the
installer of the release before it, which stops the stack while it copies; the updates
after it keep serving.
It leaves out the tool caches an Agent's commands leave in a work folder (folders named
`.cache`, `node_modules` or `__pycache__`), which a command makes again, the symbolic
links an Agent made in a work folder (the file one points to is kept, and a file with two names comes back
under both, as two files), and whatever lives only on a sandbox's own disk. Each
Engine's data holds that Company's Agents, their profiles, rules, memory, skills and
history, so a restore brings every Company back as it was. An
optional directory after `backup` changes the destination.
**A backup holds every company's data and the encryption key. Keep it private.**
A copy of the database alone holds every company's people, boards and settings: keep it private too.
Archives have owner-only permissions (600); copy them to private storage on another
machine, or name a [store](#a-store-outside-the-server). The default `backups/` directory is excluded from Git and image builds.

Every backup into `backups/` (an update's, a restore's, and `gtmworks backup` without a
directory) prunes it once its archive is written: it keeps the newest 3 archives and removes
the rest, whatever the free space, so on a disk other services share the backups never grow
until it is full. It matches only the archives gtmworks itself made
(`gtmworks-<date>-<number>.tgz`); a file you put there stays. The archive the backup just
made and the archive a restore names are never removed, a backup that fails removes
nothing, and `gtmworks backup <directory>` with an explicit destination never prunes that
folder. Change the number with `GTMWORKS_BACKUP_KEEP` (default 3, at least 1) in
`.env.install`, and copy the archives you want for longer to another machine. Before writing
a backup, gtmworks checks that twice the last archive's size is free; when it is not, it
prunes first, and if that is still not enough it stops with a clear message, changing
nothing. `gtmworks status` prints how many archives
`backups/` holds and their total size. Copies of the database alone
(`database-<date>-<number>.dump`) go by the same number, counted apart: a copy never takes the
place of a full backup.

### A store outside the server

An archive in `backups/` is lost with the server's disk. Name a store, and the nightly backup and
`gtmworks backup` go there instead, and send only what changed ([ADR 0116](adr/0116-a-backup-can-go-to-a-store-outside-the-server-in-two-parts-of-one-moment.md)):

```sh
gtmworks backup-store        # asks for the address and the keys, tries the store, then saves it
gtmworks backups             # what the store holds: moment, release and size, and the archives here
gtmworks backup-store off    # archives in backups/ again; nothing is removed from the store
```

The address is a bucket of any S3-compatible service, as `https://<server>/<bucket>`, with an access
key that may read, write and remove there, or the whole path of a folder on another disk. gtmworks
writes, reads and removes a small file there first, and saves nothing when that fails. The command
also reads its answers, a line each, from what is piped into it: the address, for a bucket the key ID and
the secret key, then the password of a store that already exists, or an empty line for a new one.

**The password it shows once is the only way to read the backups.** Keep it with the address and the
keys, away from this server: the copy in `.env.install` is lost with it, and without the password
nobody can bring a backup back.

- Everything is encrypted before it leaves the server, and gtmworks keeps serving throughout. Nothing waits for the
  store while the install is held still.
- A backup counts only once both of its parts were read back and checked, and each night a seventh of the
  stored data is read back too, another seventh the next night.
- The store keeps the newest backup of each of the last 7 days, 4 weeks and 3 months, and lets the others
  go after a good backup, never after a failed one. A second backup of a day takes the first one's place.
- When the store does not answer, is full or refuses the keys, that night's backup fails and is told as any failed
  backup, with the last good one named; the next night tries again.
- Give each server a store of its own. One that names another's store never removes that one's backups, so
  after a move to a new server the old server's last backups stay in the store.
- `gtmworks backup <directory>` still writes an archive there.
- An update that needs a full backup, and the one before tables are dropped, take it in the store too, so no full copy is written
  on the server. While the store does not answer, such an update changes nothing and says so; an update of the pages alone
  goes on, with its copy of the database in `backups/`.
- The store's last good backup is the one an update, `gtmworks status` and the Updates window go by.
- Once the store holds seven good nightly backups, the archives gtmworks made in `backups/` are removed, and
  `.gtmworks-backup.log` names each. A file you put there stays, and so do the copies of the database.

When a new version does not come up, only what differs from the backup is brought back from the store, over the data that is there.
So it is with `gtmworks restore <name> --version <version>` when the backup was made on that very version. What was written since
is saved first, as Update describes. When the store does not answer, nothing is changed. When it stops answering in the middle,
gtmworks does not serve until the rest is back: the updater tries again within the hour, and the line it prints says what to
run yourself, which goes on from there.

What it costs: the first backup sends the whole install, compressed; later ones send what changed. A night makes a
few hundred requests, and reads a seventh of what is stored. On the server it needs room for what changes while it
runs and up to 256 MB for restic's own lists, beside the 1 GB kept free for gtmworks, and
leaves none of it behind.

**On a new server**, install gtmworks, name the store with its address, keys and password, then restore
by name:

```sh
gtmworks backup-store
gtmworks backups
gtmworks restore gtmworks-<date>-<number>
```

There, and for a backup made on another version than the one it goes to, the restore first downloads the whole backup and makes an archive of it in `backups/`, so it needs room for the data twice
and its archive for a while; the archive goes when the restore is over. From there it is the restore below, with
the same refusals, and `--version` as there.

### Every night

The updater takes a full backup by itself once a night, from 03:00 on the server's clock,
whether or not anything was updated and whether or not automatic updates are on. One missed
because the server was off is made when it is back, and an update that did not finish is finished before it. It never runs beside an update: Update now
pressed meanwhile starts once the backup is made, and `gtmworks update` says to wait for it.
It goes to the [store](#a-store-outside-the-server) when the install names one.
Agents keep working through it, held still only for the moment every backup holds them; where
Docker cannot do that, the nightly backup fails rather than stop them, and `gtmworks backup` takes
one by hand. Its output is in `.gtmworks-backup.log` in the install folder.

When it fails, the install owner's Updates window says so, with the date of the last good full
backup, and `gtmworks status` names both. The next one is the next night; a full backup made
before then, by hand or by an update, ends the notice.

### What each copy holds

| | Full backup, `gtmworks-<date>-<number>.tgz` | Copy of the database, `database-<date>-<number>.dump` |
| --- | --- | --- |
| Taken | every night, by `gtmworks backup`, and before every update but the ones beside | before an update on the main channel that moves the pages alone, and before a copy is restored |
| Holds | the database, the stored files, every Company's Agents with their memory, skills, history and work folders, the keys and settings | the database alone: people, Companies, each Conversation's record, boards, Settings |
| Does not hold | the tool caches and links named above, and the Screen's browser with its sign-ins | the stored files, anything of the Agents, the keys and settings |
| What a restore loses | everything written since it was taken, by people and Agents | what went into the database since it was taken; files and the Agents' own work stay as they are |
| Restore it with | `gtmworks restore <archive>`, or with `--version` on a running install | `gtmworks restore <copy>` |

So if the Agents' files are damaged, up to a day of their work can be lost: the nightly backup is
then the newest that holds them.

Where each is, and what is lost when the server is:

| | Without a store | With a [store outside the server](#a-store-outside-the-server) |
| --- | --- | --- |
| Full backups | `backups/` on the server: lost with it, unless you copied one to another machine | in the store: everything up to the last good one comes back on a new server |
| Copies of the database | `backups/`: lost with the server | the same |
| What was written since a backup that was put back | `backups/`: lost with the server | the same |

## Restore

```sh
gtmworks restore backups/gtmworks-<date>-<number>.tgz
```

Restore only accepts an empty install, and refuses any other before it stops anything: install the same release as the backup
first, then restore the trusted archive (or, on a running install, use
`gtmworks restore <archive> --version vX.Y.Z` as Update describes). A backup that a
later release made is refused too, before anything changes: move the install to that
release or a newer one first (`gtmworks update`, or `gtmworks update --channel main`
for a backup of a main build), then restore it. It replaces that
empty install's volumes, each Engine's key (`.engines/`) and `.env.install`, including its keys and origin settings,
and restarts the stack, every Company's Engine included: each Company comes back on
its own Engine, in that Engine's own container with its own network, volume and key,
so its Engine record still finds it. This is a full-install backup, not a company
export, and it includes every Company's Engine data, so every Agent comes back with
its knowledge, rules, skills and memory, and every Company's work folder comes back
into its own sandbox, without the tool caches the backup left out. Before it changes
anything, restore refuses an archive it cannot fully restore, such as one naming an
Engine without that Engine's data or its key, or one holding the work folder of some
Companies and not the others. An archive made before work folders were included
still restores: each Company gets an empty work folder and a working sandbox. An archive made before each Company had its own Engine
still restores: it holds one Engine and comes back as one Company on its own Engine.
An archive made before that data was included still restores: the
command says in one line that the Agents' Hermes data was not in it, and the worker
makes each company's profile again, empty. Do not use it to change the pinned Postgres version.
A copy of the database is restored on the running install that made it:

```sh
gtmworks restore backups/database-<date>-<number>.dump                       # on the release that runs
gtmworks restore backups/database-<date>-<number>.dump --version <previous>  # with the release from before an update
```

It asks you to type `yes`, copies the current database first, and loads the copy into a new, empty
database while gtmworks keeps serving. Only when all of it loaded does the app stop for a moment
for the new database to take the other's place, and start again; the Agents' Engines keep running.
The stored files, the Agents' own files and the keys stay as they are now, so a file deleted since
the copy is listed and cannot be opened, and one added since is not listed. It changes nothing
when the copy is not whole, when a later release made it, or when a Company was added or removed
since: a Company's Engine and its key are in the full backup only. With `--version`, everything runs that
release again, the Agents of a Company that had already taken a newer one included.

A relative archive path the current folder does not hold is read from the install
folder, so `gtmworks restore backups/<name>` works from any folder.

## Releases

A tag `vX.Y.Z` publishes only a commit that is on `main` and whose required CI
check passed on its push to `main`; any other tag publishes nothing through this
release workflow. A collaborator with write access can still run workflows of their
own from any commit they push, and publish with them: only repository access and
rules on tags and branches limit that, not a workflow file. The repository's active
tag ruleset `release tags: admins only` lets only repository admins create, move or
delete a `v*` tag; the release workflow relies on that rule and adds no credential
of its own. Each such tag
publishes the image `ghcr.io/growthmora/gtmworks:X.Y.Z` for
`linux/amd64` and `linux/arm64`, and a GitHub Release with two files:
`docker-compose.install.yml`, which pins every image by digest, and `install.sh`.
When `desktop/` changed since the last release that carries the Desktop program, the
release also carries its Windows installer and `gtmworks-desktop.json`, its version,
size and checksum, which an installed program reads. A failed build of the installer
does not stop the release: it goes out without one, and the next release builds it.
The work sandbox image is published by its source, `ghcr.io/growthmora/gtmworks-sandbox:source-<git tree of sandbox/>`:
releases with the same source, `main`'s builds included, pin the same image.
Published releases are immutable (the repository's immutable releases setting):
once a release is published its files can never be replaced. So the workflow
uploads them to a draft release, checks the draft holds exactly the files
the install test passed on, and only then publishes it. A re-run of a tag whose
release is already published leaves that release as it is and neither rebuilds
nor re-tags its image `X.Y.Z`; it only runs the promotion of `stable` and
`latest`. A fix ships as a new release `vX.Y.Z`. In a directory holding only those two files, `sh install.sh` pulls the image and
takes the migrations and install files from it; nothing is built on the server.
`stable` and `latest` move only after a release's install passes on its exact image,
and always to the highest published release, so an older or hotfix tag never moves
them back; `main` follows the newest commit of main whose CI passed, never an older one. A release install
updates when both files are replaced with the next release's and `sh install.sh
update` runs; it applies the new migrations, then recreates every service whose
image changed. Back up before replacing them: backup and restore refuse to run with
the files of a release the install does not run yet, and after an update that did
not finish. If an update fails, the previous app keeps serving; put the previous
release's two files back and run `sh install.sh update` to return to it (migrations
already applied stay, as they move only forward). The one line and `gtmworks update`
take the latest stable release to be the highest published `vX.Y.Z`, the one
`stable` names, read from every page of the GitHub Releases list, and download
its two files from that release. CI points both at local test releases instead with the test-only
`GTMWORKS_RELEASES` (a base URL holding `releases.json` and `<tag>/<file>`) and
`GTMWORKS_GET` (the address of main's `get.sh`, read for a build whose image carries none); `scripts/get.sh`
describes them.

A tag `plan-board-vX.Y.Z` publishes the Plan board Add-on's image
`ghcr.io/growthmora/gtmworks-plan-board:X.Y.Z` for both platforms, from a commit
proven the same way and whose `addons/plan-board/package.json` is version `X.Y.Z`;
a re-run of a published version builds and tags nothing. A gtmworks release pins
the Add-on version gtmworks's catalogue offers (`lib/addons.mjs`) by digest, and
fails before building anything while that version is not published, so a new
Add-on version is tagged before the gtmworks release that offers it: until it is,
`main` stops publishing too. Once the tag's image is pushed, its run starts the newest
refused `main` release again, so `main` publishes its newest checked commit without
another push. Who may create a `plan-board-v*` tag is limited the same
way as a `v*` tag: the tag ruleset `release tags: admins only` must include
`refs/tags/plan-board-v*` beside `refs/tags/v*`.

The first push creates the package `ghcr.io/growthmora/gtmworks` **private**, and
nothing in the workflow can change that. Its owner makes it public once: on GitHub,
open the package's **Package settings**, choose **Change visibility** and set it to
**Public**, and the same for `gtmworks-sandbox` and `gtmworks-plan-board`. Until then
a release's install test stops on its anonymous read, and
`stable`, `latest` and the GitHub Release are not published; afterwards, re-run that
workflow run's failed jobs.
