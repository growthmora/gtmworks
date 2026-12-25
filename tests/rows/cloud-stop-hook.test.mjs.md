file: `cloud-stop-hook.test.mjs`
promise: A cloud session cannot end its turn with pushed work and no ready pull request (#2568).
promise, with a real git repo and a stand-in `gh`: the Stop hook `scripts/cloud-stop-hook.mjs` passes on `main`, with no commit ahead of `origin/main`, outside a cloud session and when `stop_hook_active` is true (it blocks at most once); it blocks with the reason (`Closes #<n>`, ready, auto-merge armed, or name the proof it waits on) when commits are ahead and the branch has no open pull request, only a draft, or a ready one with neither auto-merge armed nor a merge-queue entry (the newest queue event on its timeline decides); it passes for a ready pull request with auto-merge armed or in the merge queue, and for a branch squash-merged at its current head
promise; it passes whenever the state cannot be read (`gh` failing or missing, no `origin/main`, an answer that is not JSON, no input), so it never traps a session; `.claude/settings.json` runs it at `Stop` beside the SessionStart hook, and AGENTS.md names it where it says a session opens one pull request
promise; it reads a timeline of more than 1000 events to its last page, and passes when its time budget cannot finish the read rather than take the pages read for the whole; a pull-request answer that is not JSON (or not a list) passes with `gh` and `origin/main` in place, and no `gh` and no `origin/main` are each a test of their own (#2577)
promise; it blocks once for each state of the branch, recorded in `.git/cloud-stop-hook`: a later stop with the same head, pull request state and `check` result passes; a new commit, a `check` that turned successful while the pull request is a draft or unarmed, and a second removal from the merge queue each block again; an unreadable `check` is a state of its own; a record that cannot be read or written leaves every stop blocked (#5098)
runtime: 4 s
decision: new (#2568)
decision, extended (#2577)
decision, extended (#5098)
