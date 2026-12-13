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
| `effort:high` | A large ticket, set by triage |

A `good first issue` needs no deep knowledge of the Engine. Its body says the file to open, the change wanted, and a test or check that shows it works. Keep a few open at all times: when the last is taken, a newcomer sees an empty list.

`help wanted` says an outside pull request is welcome; the work may still need comfort with a hard part of the code. An issue can carry both labels. `ready-for-human` is not this: it is an internal triage role for work a person on the team must do.

## The triage rules (Omar, 2026-12-12, #2903)

- Every open issue carries one category (`bug`, `enhancement`, `wish`, or `flaky`) and one state (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` or `wontfix`), and every ticket one `area:` label. An issue opened with no state gets `needs-triage` by itself (`.github/workflows/issue-state.yml`, which reads no title); a `flaky` issue is left to its recorder (#2902).
- The cloud dispatcher reads a ticket's area from its `area:` label, for its one-session-per-area hold and its bundling; only a ticket with no `area:` label falls back to its title's prefix. A `flaky` issue and a round of wishes carry no area.
- A `flaky` issue is opened only when its test needs a fix (#2902).
- Each area has at most one issue in `needs-triage`, made by `scripts/finding.mjs` (a finding here is work found in this repository, not a Weak point of a Company's Diagnosis, `GLOSSARY.md`): every finding of the area (what a build session meets outside its ticket, a real finding of a late review, a failing test of the nightly `Disorderly Engine` run, filed in `area:tests`) is one line of its acceptance list and one comment, never an issue of its own. The script refuses an area that is no `area:` label, printing the list, and finds the area's issue by `needs-triage`, that label and the hidden mark it writes in each issue it opens, whatever its title, so an ordinary report triage labels with an area while it waits is never taken for it (#2927); a finding whose line would pass GitHub's 65,536 characters of a body is filed as its comment alone, which says the list is full; the issue it opens is titled `Findings to triage: <area>`. A finding may name its category (`--category bug`, `enhancement` or `wish`), which the issue it opens carries; triage sets the category of one opened without. Once triage moves the issue on (to `ready-for-agent`, `needs-info`, `wontfix`, or closed), the next finding of the area opens a new one, and the one being built is never changed under its session.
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
| `area:docs` | `ROADMAP.md` and the docs |
| `area:install` | The install, updates, images and the release to a live copy |
| `area:kanban-board` | The Kanban board: Tasks and their Runs |
| `area:outside-assistant` | The outside assistant |
| `area:plan-board` | The Plan board Add-on |
| `area:providers` | Settings › Providers: keys and models |
| `area:settings` | Every other Settings section |
| `area:team-chat` | The Team chat |
| `area:tests` | Test helpers and specs |
