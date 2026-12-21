# Contributing to gtmworks

Thanks for helping. You do not need to be a programmer: translations, docs and bug reports are all welcome.

## Ways to help

- **Report a bug or ask for a feature.** Open an issue and say what you expected and what happened instead. Search first, a similar one may exist.
- **Pick up an issue.** [Issues labelled `good first issue`](https://github.com/growthmora/gtmworks/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and [`help wanted`](https://github.com/growthmora/gtmworks/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) are meant for outside contributions. Comment that you are taking it so two people do not build the same thing. If either list is empty, [open an issue](https://github.com/growthmora/gtmworks/issues/new/choose) with one of the two forms, or offer a small fix or docs change.
- **Fix wording.** Every interface string is English (ADR 0070), in its area's file under `lib/messages/areas/` (or, for a screen that has its own catalogue, such as the Conversation's `conversation.en.json`, in that file).
- **Improve docs.** Anything in `docs/`, `README.md` or `GLOSSARY.md`.

## How a change is made

gtmworks works spec first.

1. **Open or find an issue.** Anything larger than a small fix starts as an issue that says the problem and the shape of the fix. A decision that changes the architecture gets an ADR in `docs/adr/` (read a few to see the format).
2. **Wait for a reply** on large changes before you build them. For small fixes, go ahead.
3. **Make one pull request per issue.** Put `Closes #<number>` on its own line in the description.
4. **Fill in the pull request template.** If a person can see the change, add its entry as `lib/whats-new/<issue>.json` (see `lib/whats-new/README.md`). If the change builds a line of `ROADMAP.md`, a `## Roadmap` heading in the description says which line, in the form `docs/agents/pull-requests.md` gives; do not edit `ROADMAP.md` yourself.
5. **Strings in English.** A new interface string goes in English, in the file of the area that shows it (`lib/messages/areas/<area>.en.json`); `node scripts/add-messages.mjs <area> <file.json>` writes it. A screen with its own catalogue beside the folder (`apps`, `conversation`, `card-window`, ...) keeps its text in that file, not in an area. gtmworks is English and dark only (ADR 0070): add no other language, right-to-left rule or light theme.

Use the words in `GLOSSARY.md` (Company, Agent, Run, Engine and so on) in issues, code and docs.

## Run it and check it

Docker must be running: `npm run dev` starts a local database and the web app in containers and prints a link to sign in. Running it again on an existing local database resets it to the seed data and the committed migrations, so local data and schema changes not written as a migration are lost.

```sh
npm ci               # install dependencies from the lockfile
npm run dev          # local database and web app

npm run lint
npm run typecheck
npm test             # node tests
npm run test:components
./ci.sh fast         # what the fast CI job runs
```

`./ci.sh check` runs the checks CI runs except the image build and the Docker install proof (`./ci.sh install`). Some parts need Docker. Not every part can run on a laptop, so it is fine to open a pull request when `fast` passes and let CI run the rest. `docs/agents/checks.md` describes each job.

CI has one required check, named `check`. It must be green before a pull request can merge. Browser tests sometimes fail on a retry. Those are tracked in issues labelled `flaky`: if your run fails on a test you did not touch, say so in the pull request.

## What to expect from us

**Who replies.** First replies on new issues and pull requests are written by an AI assistant that works under the maintainer's account. Each of those comments says so at the top. A maintainer reads the thread afterwards and steps in when a decision is needed. If you want a person, say so in the issue and it will be flagged for them.

**Labels.** A maintainer reads new issues and applies a label: `needs-triage` means not yet looked at, `needs-info` means we are waiting on you, and `wontfix` means we will not do it. An issue labelled `paused` is stopped on purpose and its thread says what it is waiting on and what would unpause it; if that comment is missing, ask in the thread.

- Review comments from CodeRabbit and from maintainers must each be fixed or answered in their thread before a pull request merges.
- A maintainer arms auto-merge once the pull request is ready; it squash-merges when `check` is green and every review thread is fixed or answered and resolved. A thread that opens after the pull request is queued follows `docs/agents/pull-requests.md`.

## For AI agents

If you are an agent working a ticket, read `AGENTS.md` first. It has the agent-specific rules, and `docs/agents/` has the details.

## Security

Do not open a public issue for a vulnerability. Report it privately to the maintainer instead, and include the version you tested and how to reproduce it.

## Conduct

Be kind. Review the work, not the person, and welcome people of every background and experience level. Harassment, personal attacks and publishing someone's private information are not welcome here.

By contributing you agree your work is released under the MIT license in `LICENSE`.
