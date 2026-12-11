# gtmworks

An open-source, self-hosted marketing operating system whose aim is marketing run by Agents end to end. gtmworks is an interface and a gatekeeper over Hermes: Hermes keeps what Agents do, gtmworks stores only what is about people (ADR 0033). A new thing about Agents' work that Hermes lacks is built inside the Engine, in gtmworks's plugin, never in gtmworks's database (ADR 0039). Agents get Hermes's full power first; a limit is added only after a real problem Omar names (ADR 0020). English-first UI with a complete Egyptian Arabic translation worded as in `design-reference/`: every new interface string goes in both languages, in its area's pair of files (`lib/messages/areas/<area>.en.json` and `<area>.ar.json`).

## How work is done

Each ticket is built by its own session with Matt's `/implement` and Ponytail, and opens one pull request that says `Closes #<n>` (the `Stop` hook `scripts/cloud-stop-hook.mjs` stops a cloud session once without a ready one). The ticket and its spec are the scope: open an issue for anything else you find. A ticket carries the Hermes charter (`docs/agents/issue-tracker.md`); a pull request is opened only when every line of its ticket's acceptance list is ticked in the pull request's body with where it was proved, and `check` fails a body with an unticked box. Every review thread, from CodeRabbit, `code-review`, or a Codex or Claude review comment, is fixed or answered in its thread.

Architecture (Omar, 2026-11-19): judge a design choice by the right shape for the product, not the quickest fix. Replace a wrong old shape inside the scope; outside it, open an issue.

Merge (Omar, 2026-11-15): arm GitHub auto-merge once the PR is ready: `gh pr merge <n> --auto --squash`. It merges when the required check `check` is green and every review thread is fixed or answered and resolved. Do not wait for CodeRabbit to post; answer its findings in their threads before the merge. The queue does not check threads again once a pull request is in it: a thread opened later is handled as `docs/agents/pull-requests.md` says (#1346). Never `--admin`, never bypass the ruleset or weaken a test to go green.

Pull request titles (Omar, 2026-12-09) follow Conventional Commits, because the squash merge makes the title the commit on `main`: `<type>: <sentence>` or `<type>(<area>): <sentence>`, the sentence written as before (what a person sees). The types: `feat` (something new a person can do or see), `fix` (a fault fixed), `test` (a test only, a flaky-test fix included), `docs`, `refactor`, `perf`, `ci` (the workflows and CI scripts), `build` (the image, the install, dependencies) and `chore`. A change that breaks an install, a stored format or the engine contract adds `!` after the type. Why: the history can then be counted and filtered by kind (features against fixes per day, every fix in one area), and the types tell a release whether it raises the minor or the patch number. Example: `fix(plan-board): a card's redraw keeps the focus off a popover's search box (#2326)`.

Money, secrets, release tags and repo settings stay with Omar: write an `ASK-HERMES:` line in your thread and carry on; a cloud session asks as "Cloud sessions" says. Deleting inside your PR or worktree is normal work; ask first only before deleting what git cannot bring back: production data, files outside the repo, branches, tags, releases, cloud resources (Omar, 2026-11-19).

## Cloud sessions

A session starts with only `/implement issue #<n>: <title>` (Omar, 2026-11-26):

- Use only local or test credentials: no production keys, every email to `delivered@resend.dev`, Paymob in test mode.
- `gh pr` and `gh issue` fail (the proxy blocks GraphQL): use `gh api repos/...` REST calls or the GitHub MCP tools.
- Bring the app up once with `npm run cloud:up` (again when a migration, the seed, the worker or the Plan board Add-on changed, or the stack stopped) and use your own change in it before you push; CI walks the fixed journey (`npm run cloud:verify`): `docs/agents/cloud-verify.md` (#1702). A pull request's CI run is the light stage only and the merge queue is the full gate (#2494, `docs/testing.md`); for a change likely to break only there, get the whole suite's verdict first with `gh workflow run ci.yml --ref <branch> -f full=true`. Follow your PR's CI and review activity until it merges, and fix each review round's findings together in one push (`docs/agents/pull-requests.md`).
- Nobody reads the session chat. A question or a request for Hermes (a repository setting, a branch to delete, a fact from production) goes as a comment on the session's own issue whose first words are `ASK-HERMES:`, with your default ("if nobody answers I will …"); it is read within about 6 minutes.
- Hermes answers on the same issue, in a comment that starts "Hermes, answering the `ASK-HERMES:` comment above:". An answer can take an hour: carry on with what does not wait for it, and read the issue's comments before finishing.
- A decision only Omar can make goes as one short comment on the issue; Hermes passes it to him.

## Read when

- Adding interface text (#2523): the area's pair of files under `lib/messages/areas/`, named after the screen or feature that shows it, never a neighbour's and never `common` (only the words every screen says); a new area is a new pair with its two lines in `lib/messages/areas.mjs`. `node scripts/add-messages.mjs <area> <file.json>` does both languages at once and refuses a key another area defines; `check-i18n` fails a key two areas define. A component's own catalogue (`lib/messages/<name>.en.json`, kept out of the bundle every route loads) stays as it is.
- Naming anything: `GLOSSARY.md` («براند» in Omar's words is a **Company** here) and `docs/adr/`.
- Changing the Conversation (its Engine side, its page and styles, or its tests): `docs/conversation-code.md` names the file of each concern; add to that file, not to a neighbour's (#1753).
- Building a screen: `DESIGN.md`, `design/`, the approved prototype named in the issue; `PRODUCT.md`. A screen's own design rules and tokens live in its own part, never in `DESIGN.md` (Omar, 2026-12-10, #2524, ADR 0054): the Plan board's are in `addons/plan-board/DESIGN.md` and `addons/plan-board/design/` (its `pb-` tokens, `plan-board-` components and rules, a file per area), written into `addons/plan-board/public/tokens.css` by `node scripts/plan-board-tokens.mjs write`; `DESIGN.md`'s "Parts" lists them and says how a new screen gets one. A change to a Plan board look edits its area's file, its generator and its stylesheet only.
- A table, policy or grant: `supabase/schema.sql`, generated by `node scripts/schema-snapshot.mjs write`; never edit it by hand (#780). A new table or worker loop gets its line on `supabase/register.json`, then `node scripts/register.mjs write` (#1033); an Add-on's table gets its reason as `comment on table` in its own migration instead (#1821).
- Adding a migration: name it with `node scripts/migration-version.mjs <ticket> <name>`; the rule, and what a migration that must follow another pull request's does, are in that script's header (ADR 0047).
- Tests, CI, `ci.sh` (`./ci.sh fast` is the quick loop): `docs/agents/checks.md`; which check runs when: `docs/testing.md`.
- Reviewing a PR: `docs/agents/code-review-rules.md`.
- A change a person can see, a `ROADMAP.md` line, GitHub refusing to arm auto-merge, a pull request leaving the merge queue, or a review that lands after it is queued: `docs/agents/pull-requests.md`.
- Issues and labels (GitHub Issues on `growthmora/gtmworks`): `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md`. Matt's skills, vendored in `.claude/skills/`: `docs/agents/matt-pocock-skills.md`.
