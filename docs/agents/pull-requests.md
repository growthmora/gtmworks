# Pull requests

Rules that apply to some pull requests only. `AGENTS.md` points here by case.

## A change a person can see

Add its entry to `lib/whats-new.json` in the same pull request: its issue, the merge date, and a bold title with one
sentence in English and Egyptian Arabic, newest first. An Owner reads it in Update ready and What's new (#442).

## A change that builds a line of `ROADMAP.md`

Mark the line ✅ in the same pull request, and its line in the README's Roadmap list if it has one. A feature found on
the way goes in as ⚪.

## GitHub refuses to arm auto-merge

GitHub refuses when the pull request is already in clean status (every requirement met). Read `mergeStateStatus`
`CLEAN` (or `mergeable_state` `clean` over REST) yourself, then merge it: squash, never `--admin`. `gh` does not enforce
the check: `gh pr merge <n> --squash`. In a cloud session, where `gh` cannot reach GraphQL, use the GitHub MCP merge
tool with the head SHA pinned. A green pull request left waiting stalls everything behind it.
