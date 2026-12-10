file: `repository.test.mjs`
promise: The repository names its owner in one place (#1217): `lib/repository.json`, which names `growthmora` and no owner to move to since the move (#1218, #1222)
promise, and nowhere else in code or tests (Markdown and `docs/` aside; the issue chooser's `.github/ISSUE_TEMPLATE/config.yml` writes its two links itself and the test holds them to the one place)
promise; `scripts/get.sh`'s copy is the one `node scripts/repository.mjs write` makes and names another owner when the one place does; and a source checkout's update downloads from the owner the one place names.
runtime: 0.1 s
also guarded by: none
decision: new
