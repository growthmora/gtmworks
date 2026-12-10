file: `pr-title-conventional.test.mjs`
promise: A pull request's title follows Conventional Commits, because the squash merge makes it the commit on `main`: one step of `check`, on a pull request only and before the verdict, fails a title off the form and names it — one of `feat`, `fix`, `test`, `docs`, `refactor`, `perf`, `ci`, `build` or `chore`, an area in parentheses, `!` for a breaking change, then `: ` and a sentence — while a title with a type and a subject passes with and without an area and a `!`, a title edited to the form passes, and a missing title fails rather than passing blind; it reads the title from the event and asks for no `pull-requests` permission.
promise: (#2407)
runtime: 0.5 s
also guarded by: —
decision: new
