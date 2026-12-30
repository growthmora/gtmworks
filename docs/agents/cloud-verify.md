# Bring the app up and use it, in a cloud session

Every Claude Code cloud session that builds a ticket brings the whole app up inside its VM and uses its own change in it
as a person would before it pushes (Omar, 2026-11-21, #485; once per session since 2026-12-06, #1702). The repo owns every step, so it works on any Claude account with no
setup of the account's own. Only the local stack's credentials are used: no production key, no outside call.

CI walks the same journey too, in its own `cloud-verify` job (`./ci.sh cloud-verify`, #1221); when it runs and what it
proves is in `docs/testing.md`, "What runs when". So a session runs `cloud:up` once, and again when a migration or the
seed changed, when it changed the worker (`worker/`) or the Plan board Add-on (`addons/plan-board/`), which start with
plain `node` and read their files once (`scripts/web.sh`) so they never take an edit on their own, or when the stack
stopped, and it walks its own change (step 3) before it pushes. It runs the fixed journey
(step 2) itself only when its change touches a screen or step the journey walks: CI walks it on every run that needs it
(Omar, 2026-12-06, #1702; one session had run `cloud:up` 15 times, 44 minutes, before this rule).

## What already happened when the session started

`.claude/settings.json` runs `scripts/cloud-session-setup.sh` at every session start. Outside a cloud session
(`CLAUDE_CODE_REMOTE` is not `true`) it does nothing. In one it starts `dockerd` in the background when no Docker daemon
answers (first removing any pid file left from before the VM restarted, see "When it does not start"), and runs `npm ci`
when `package-lock.json` changed since the last install (or `node_modules` is missing). It prints one line when it is
done, after a `Removing the stale …` line for each pid file it removed.

`.claude/settings.json` also runs `scripts/cloud-stop-hook.mjs` each time the session is about to end its turn (#2568).
In a cloud session, on a branch other than `main` with commits not on `origin/main`, it blocks the stop once while the
branch has no open pull request, only a draft, or a ready one with neither auto-merge armed nor a merge-queue entry; the
reason says to finish the pull request as `AGENTS.md` says, or to name the proof it waits on. It lets the stop through
when `stop_hook_active` is true, and whenever `git` or `gh` cannot say whether the work is handed off, so it never traps a session. It blocks once for
each state of the branch (#5098): the head commit, the pull request's state and the `check` result it blocked are kept in
`.git/cloud-stop-hook`, and a later turn that ends in the same state passes, so a session waiting on CI just ends its turn.

## 1. Bring it up: `npm run cloud:up`

One command, about a minute and a half on a warm VM:

1. waits for Docker (starting `dockerd` if the hook's start has not answered yet), installs dependencies if needed, and
   installs Chromium when the build this checkout's Playwright pins is not on the machine;
2. stops whatever an earlier `cloud:up` started;
3. rebuilds the local Supabase stack with its migrations and seed (`scripts/local-db.sh`);
4. starts the fake Engine (`scripts/cloud-hermes.mjs`, the browser suite's fake Hermes) where the app looks for the
   bundled one, so a message to an Agent gets the reply `Reply to: <message>`;
5. starts the app and its worker (`scripts/web.sh`, `next dev` on port 3000) in the background and waits until it answers.
   The worker is a self-hosted install's (`WORKER_SELF_HOSTED=true`, #925): it makes each Company's own profile on the
   fake Engine and puts Lead on it, as on an install, so a Company's apps and Agents can be read; the browser suite's
   worker keeps none, and each spec writes the profiles it needs;
6. signs the seeded Administrator in with Chromium (`node scripts/cloud-verify.mjs --sign-in`), prints the page it reached,
   opens each page the journey walks once, so `next dev` has compiled them (see "A page's first compile" below), and waits
   until every seeded Company has its own profile.

It ends by printing:

- the app: `http://127.0.0.1:3000`;
- the seeded Administrator: `omar@example.com` / `local-seed-password` (every seeded person in `supabase/seed.sql` has that
  password: `manager@`, `reviewer@`, `viewer@`, `multi@example.com`);
- the local database and the local inbox where sign-in and invite emails land: `npm run cloud:up` prints both addresses,
  and `supabase/config.toml` holds their ports;
- the sign-in screenshot: `$TMPDIR/gtmworks-cloud/screens/cloud-verify-signed-in.png`;
- the logs: `$TMPDIR/gtmworks-cloud/web.log` and `hermes.log` (`/tmp/gtmworks-cloud/` when `TMPDIR` is unset).

`npm run cloud:up -- --fresh` does the same on an empty install (no people, no Company) and prints the first-run setup
link instead of a seeded user. `npm run cloud:down` stops the app, the fake Engine and the stack (its volumes stay).
Running `cloud:up` again starts over from a freshly seeded database.

Its files live outside the checkout on purpose: `next dev` watches every file in the repo, and a log written there
makes it recompile without end.

## 2. Walk the journey: `npm run cloud:verify`

With the app up, this walks the product's main journey in Chromium, driven by Playwright, and checks each step on the
page and in the local database:

0. has the seeded Administrator open each page it walks (`journeyPages`) and ask each route a Conversation uses (`journeyRequests`), so the dev server compiles none of them mid-walk;
1. empties the install, then walks first run from the setup link: creates the Administrator and the first Company, checks
   both in `public.companies` and `public.members` (role `owner`), and waits for the worker to make the Company's own
   profile and put Lead on it;
2. signs out, signs back in with that email and password, answers "Alone" and lands in a Conversation with Lead;
3. sends Lead a message and sees the reply on the page, and again after a reload, read from the Conversation's Engine session; the row names that session and `public.conversation_messages` holds nothing of it (#883);
4. opens Numbers (the KPI dashboard) from the sidebar;
5. puts the seed back, signs in as `omar@example.com`, opens PQ Learning's Kanban board from the sidebar and finds, in
   Running, its tile named "Working on it now", the Task the fake Engine holds (`scripts/cloud-hermes.mjs`): the board
   is the Company's Engine's own Kanban board (#2154), its eight columns read from the Engine's own workflow;
6. opens PQ Learning's Settings → Apps and finds the catalogue the Company's Engine offers, none connected (#925): the
   apps are read from the Company's own profile, which the worker made again for the seed put back.
7. makes a Routine on the Company's profile in the fake Engine, runs it from Settings → Recurring tasks, and opens its
   last result's "Open the run": the run's prompt, its step and its final text are read from the Engine's session
   (#1825).

Screenshots of every step (`cloud-verify-NN-<step>.png`) go to `$TMPDIR/gtmworks-cloud/screens` (`--out DIR` puts them elsewhere); attach the ones
that show your change to the pull request. The journey always ends with the seed back, its own Owner and Company gone too, also when a step
fails; a failure leaves a `cloud-verify-NN-failed.png` beside the others. It refuses any app or database but the local stack's.

**A page's first compile.** `next dev` compiles a page the first time it is asked for, and that compile rebuilds the
client code the Company layout shares: the page the browser is on reloads itself ("[Fast Refresh] performing full
reload" in its console) and the press that asked for the new page is lost; first run's "Alone" made its Conversation and
stayed on Home. A production server never does this. So the journey compiles its pages before it walks, and
`next.config.mjs` keeps every compiled page while the server runs (by default an idle one goes after a minute, and the
rebuild reloads the page the same way). A step you add that opens another page adds it to `journeyPages`; a failure
after such a reload says so. Walking your own change, open a page once before you press what leads to it.

An API route compiles the same way, the first time it is asked for, one after another. A Conversation nobody has asks for
none, so the pages never compile the ones a Conversation uses, and on a slow runner those compiles kept the reply to the
journey's first message off the page for the 30 s it waits (#2738). So the journey asks each of them once first
(`journeyRequests`, for a Conversation and an Agent nobody has: each refuses, or is asked from another site and marks
nothing, and none writes a row; the diagnostics route logs one refused line). A step that asks the app for
a route of its own adds it there, and so does a route the page asks for only on a client navigation, which no page load
makes: `/api/install-use` (lib/install-use.tsx) compiled at the journey's first press that moved the page, and the press on
Numbers timed out behind that rebuild (#3049).

A failed walk names each rebuild the dev server made and each client error the page sent to `/api/client-errors` on the
way: a report's first request compiles that route mid-walk, and the next step waits behind the compile (#2906: a reload
that cut off a server action was reported as a fault, and the press on Numbers that followed timed out).

## 3. Walk your own change

The journey is the floor, not the ceiling. For a change a person can see or touch, sign in as the seeded person whose
role the change concerns and click through it yourself, the same way: with Playwright driving Chromium against
`http://127.0.0.1:3000`, typing and submitting as a person would, then reading the result on the page and in the
database (`npx supabase db query "<sql>" -o json --agent no`). `scripts/cloud-verify.mjs` is a starting point to copy
from. Any email goes to the local inbox; a test that must name an outside address uses `delivered@resend.dev`.

The `cloud:up` app has no email, photos or maps (no receiving domain, photo library or map tiles), and holds the port a browser spec's lane serves on: to run a spec, stop it and use `npx playwright test <file>` as `AGENTS.md`'s "Browser spec, run locally" says (#2868).

## The image and integration jobs

`./ci.sh integration` (the browser suite; `--shard=<i>/<n>` for shard i of n, as CI's matrix passes it) and `bash scripts/ci-image.sh` (the
`image` job's build and health check) run in a cloud session as they do on CI's runner, with the stack from step 1 up.
Every app image build goes through `scripts/docker-build.sh` (#562): the session's network re-signs every TLS connection
with its own CA, which the VM's Node trusts through `NODE_EXTRA_CA_CERTS` and a container does not, so the helper hands
that file to the build as the BuildKit secret `build-ca` (a bundle of the VM's own roots and that CA), and the
Dockerfile's npm steps trust it only while they run, through `NODE_EXTRA_CA_CERTS` for Node and `SSL_CERT_FILE` for
Turbopack, which fetches the Google fonts in its own code (#3641).
The work sandbox image is built the same way, and its pip step trusts the secret through `PIP_CERT` (#5623).
Nothing of it reaches the image, and where the variable names no file (CI, a release) it is the plain `docker build`. A
build you type yourself does the same with `bash scripts/docker-build.sh -t gtmworks:ci .`. `./ci.sh install <area>`
builds the app image on the VM the same way and loads it into its isolated machine, as CI's install jobs load the image
job's build, and that machine's Docker trusts the same CA for the pulls it makes, as does the update's source download,
which the lane names it to as `GTMWORKS_EXTRA_CA` (#3641); the areas that update from a fixed older commit (`update`,
`previous-archive`, `sandbox-update`, `staged-update`) build that commit's Dockerfile rewritten to trust the same CA
(#3641), but that commit's own installer downloads the update with no CA, so those areas still stop at that download. The work sandbox check needs `ssh-keygen`, which CI's runner has
and a cloud VM may not: `apt-get install -y openssh-client` first. Docker needs no proxy setting
here: the network reaches containers directly (plain HTTP, such as the sandbox image's `apt-get`, works as it is), and
the session proxy at `127.0.0.1` would be the container's own loopback.

## When it does not start

- `the Docker daemon did not answer within 90 seconds`: read `$TMPDIR/gtmworks-dockerd.log`.
- A stale pid file (#522): a restored VM keeps `/var/run/docker/containerd/containerd.pid` and `/var/run/docker.pid`
  from before it stopped, and their pid can belong to another process by now, so dockerd logs `containerd is still
  running`, then `failed to start containerd: timeout` (or `process with PID … is still running` for `docker.pid`).
  Every start (the hook's and `cloud:up`'s) removes a pid file whose pid is not a running `containerd` or `dockerd`, and
  containerd's sockets beside it, and prints `Removing the stale …`; a pid file of a daemon that really runs stays. By
  hand: `rm /var/run/docker/containerd/containerd.pid /var/run/docker.pid`, then `cloud:up` again.
- `port 3000 is taken by a process cloud:up did not start`: an app you started by hand (`npm run dev`) is still
  running; stop it and run `cloud:up` again.
- The stack fails to start: the last lines of `$TMPDIR/gtmworks-local-db.log` are printed; `npx supabase stop
  --project-id repo` then `cloud:up` again clears a half-started stack.
- The app stops while starting: the last lines of its log are printed.
