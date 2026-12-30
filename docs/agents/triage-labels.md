# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

## Triage and starter labels

| Label | Meaning |
| --- | --- |
| `needs-triage` | Maintainer needs to evaluate this issue |
| `needs-info` | Waiting on the reporter |
| `ready-for-agent` | Fully specified, an agent can build it unattended |
| `ready-for-human` | Needs a person to build it |
| `good first issue` | Small and self-contained, a good first pull request |
| `help wanted` | Outside pull requests welcome |
| `flaky` | A browser test that passed only on its retry, recorded automatically on `main` or in the merge queue |
| `wontfix` | Will not be done |
| `effort:high` | A large ticket, set by triage or by a finding filed with `--effort high` |
| `building` | A build session is working on this ticket (decision 0194): set by the cloud dispatcher when it launches the ticket's session, or by hand for a session run by hand (then with no state, see the triage rules); `scripts/finding.mjs` never writes to a ticket that carries it |

A `good first issue` needs no deep knowledge of the Engine. Its body says the file to open, the change wanted, and a test or check that shows it works. Keep a few open at all times: when the last is taken, a newcomer sees an empty list.

`help wanted` says an outside pull request is welcome; the work may still need comfort with a hard part of the code. An issue can carry both labels. `ready-for-human` is not this: it is an internal triage role for work a person on the team must do.

## The triage rules (Omar, 2026-12-12, #2903; 2026-12-13, decision 0194, #3130)

- Every open issue but a wayfinder map and its tickets (below) carries one category (`bug`, `enhancement`, `wish`, or `flaky`) and, but for the four kinds below, one state (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` or `wontfix`), and every ticket one `area:` label. An issue opened with no state gets `needs-triage` by itself (`.github/workflows/issue-state.yml`, which reads no title and runs only when an issue is opened), so a new spec is triaged like any other issue.
- Four kinds of open issue carry no state, because every state would mislead or would let the dispatcher start a session nobody wants (the first three: Omar, 2026-12-25; the fourth: #5543):
  - **A `flaky` issue** is left to its recorder (#2902).
  - **A spec whose tickets are filed.** The dispatcher never launches a spec. The spec closes by itself when its last ticket closes (`docs/agents/issue-tracker.md`). Triage takes `needs-triage` off it once its tickets exist (#3498, #4917).
  - **An issue a hand-run session is building.** It carries `building` and no `ready-for-agent`, so the dispatcher starts no second session (#4455, #4772). When the hand-run work stops before the issue is done, triage swaps `building` for `ready-for-agent`.
  - **A wayfinder map or one of its tickets.** It carries its `wayfinder:` label alone, no category or area either: it is a decision, not build work (`docs/agents/issue-tracker.md`, "Wayfinding operations").
- The cloud dispatcher reads a ticket's area from its `area:` label, for its one-session-per-area hold and its bundling; only a ticket with no `area:` label falls back to its title's prefix. A `flaky` issue and a round of wishes carry no area.
- A `flaky` issue is opened only when its test needs a fix (#2902).
- A finding (work found in this repository, not a Weak point of a Company's Diagnosis, `GLOSSARY.md`: what a build session meets outside its ticket, a real finding of a late review, a failing test of the nightly `Disorderly Engine` run, filed in `area:tests`) is filed with `scripts/finding.mjs`, never as an issue of its own, and arrives ready to build: only a wish and Omar's calls wait for triage (decision 0194).
- **A finding is filed complete.** A fault (`--category bug` or `enhancement`) holds four headed parts in its body: **What is wrong** (naming the file), **The fix** (its shape), **Proved by** (the test) and **Home** (one of the charter's four answers). The script refuses a fault without them or without its category, and prints the form (`node scripts/finding.mjs form`). A wish (`--category wish`), or a finding marked `--needs-omar` (a product choice, money, access, or anything new a person would see that no decision settles), needs only **What is wrong** and **Why**.
- **A fault goes to a ticket that is ready to build.** It is one acceptance line, and one comment holding its brief, of the area's open findings ticket of its category (an area may have one `bug` ticket and one `enhancement` ticket open): labelled `ready-for-agent`, its category and the area, titled `<area>: findings of <date>`, its charter's Home line saying each line names its own Home and its body saying the building session checks each line on `main` first (`docs/agents/issue-tracker.md`). `--effort high` on any finding adds `effort:high` to the ticket. A wish or a `--needs-omar` finding is a line of the area's one issue in `needs-triage`, titled `Findings to triage: <area>`, which triage decides and moves on (to a ticket, `needs-info`, `wontfix`, or closed); the next one of the area then opens a new one.
- **A ticket being built is never changed.** A findings ticket labelled `building` (set by the cloud dispatcher when it launches the ticket's session), or one an open pull request closes, is taken: the next fault of the area opens the area's next ticket.
- The script refuses an area that is no `area:` label, printing the list. It finds the area's issue of either kind by its labels and the hidden mark it writes in each one it opens, whatever its title, so an ordinary report or a ticket written by hand is never taken for it (#2927). A finding whose title is already a line is a comment there, not a second line; one whose line would pass GitHub's 65,536 characters of a body is filed as its comment alone, which says the list is full.
- Triage groups an area's issues into one ticket that lists each one's ask as an acceptance line, and closes the others as duplicates of it (`gh issue close <n> --duplicate-of <ticket>`; a cloud session, whose `gh issue` fails, uses `gh api --method PATCH repos/growthmora/gtmworks/issues/<n> -f state=closed -f state_reason=duplicate`, which names no ticket, then links it with a comment: `gh api --method POST repos/growthmora/gtmworks/issues/<n>/comments -f body="Duplicate of #<ticket>"`). The ticket gets its category, and its Hermes charter's Home line is filled in before it gets `ready-for-agent`.
- The person who triages sets `effort:high` on a large ticket and leaves a medium one unlabelled.
- The labels `accessibility`, `invalid`, `question`, `documentation` and `duplicate` were removed on 2026-12-12; a duplicate is GitHub's close reason.

## The areas

An area is one of these labels (Omar, decision 0178, 2026-12-12). A new area is a new label, made at triage; `node scripts/finding.mjs areas` prints the labels as GitHub holds them, with each one's open triage issue.

| Label | What it covers |
| --- | --- |
| `area:account` | Sign-in, Members and the install's ownership |
| `area:activity-log` | The Activity log |
| `area:agents` | An Agent's page and details, and the ready-made gallery |
| `area:apps` | Settings › Apps, Connect apps, own tools (MCP) and Token Apps |
| `area:ci` | Workflows, `check`, CI scripts, flaky tooling, build and release pipeline |
| `area:conversation` | A Conversation, All conversations and the sidebar |
| `area:docs` | ROADMAP and the docs |
| `area:install` | The install, updates, images and the release to a live copy |
| `area:kanban-board` | The Kanban board: Tasks and their Runs |
| `area:layout` | The app's frame: its shell, tabs and what every page loads |
| `area:outside-assistant` | The outside assistant |
| `area:plan-board` | The Plan board Add-on |
| `area:providers` | Settings › Providers: keys and models |
| `area:screen-notes` | Screen notes: the mode, the list and its tools |
| `area:settings` | Every other Settings section |
| `area:team-chat` | The Team chat |
| `area:tests` | Test helpers and specs |
| `area:whiteboard` | Whiteboards: their list, the map and what is on it |
