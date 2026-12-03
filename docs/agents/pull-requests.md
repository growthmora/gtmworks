# Pull requests

Rules that apply to some pull requests only. `AGENTS.md` points here by case.

## A change a person can see

Add its entry as a file of its own in the same pull request, `lib/whats-new/<issue>.json`: its issue, the merge date,
and a title with one sentence in English and Egyptian Arabic (`lib/whats-new/README.md` shows one). Two pull requests
never write the same file to add their entries, so neither puts the other in conflict (#1231). Never add to
`lib/whats-new.json`: it is closed at #1231's own entry, the one an install from before #1231 reads to find the build
that reads the folder. An Owner reads the entry in Update ready and
What's new (#442).

## A change that builds a line of `ROADMAP.md`

Mark the line ✅ in the same pull request, and its line in the README's Roadmap list if it has one. A feature found on
the way goes in as ⚪.

## GitHub refuses to arm auto-merge

GitHub refuses when the pull request is already in clean status (every requirement met). Read `mergeStateStatus`
`CLEAN` (or `mergeable_state` `clean` over REST) yourself, then merge it: squash, never `--admin`. `gh` does not enforce
the check: `gh pr merge <n> --squash`. In a cloud session, where `gh` cannot reach GraphQL, use the GitHub MCP merge
tool with the head SHA pinned. A green pull request left waiting stalls everything behind it. Once the merge queue is
required (#1219), a clean pull request is added to the queue instead of merged: never merge around it.

## A pull request leaves the merge queue

Once the `main` ruleset requires the merge queue (#1219, `docs/testing.md`), an armed pull request enters it when its requirements are
met, and GitHub removes it when its group's `check` fails. Read the failed run of the group. A failure in what the pull
request changed, or in how it meets another pull request of the group (two migrations with one version, #1071), is
fixed on its branch. A failure in a test it did not touch is an unstable test: queue the pull request again by
re-arming auto-merge, and open a `flaky` issue for the test unless one is open (`docs/testing.md`, Setting a test aside).
