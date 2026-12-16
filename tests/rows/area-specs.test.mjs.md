file: `area-specs.test.mjs`
promise: A pull request's changed files under `app/c/[slug]/<area>/`, `app/api/<area>/` and `lib/<area>*` map to that area's browser specs from one map, `scripts/area-specs.mjs`: a change touching only `app/c/[slug]/numbers/page.tsx` selects `tests/numbers-board.spec.ts` (#3536).
promise: An area's specs are `tests/<area>*.spec.ts` unless the map names others, a `lib/` file belongs to an area only when its name ends there at a `-`, a `.` or a `/`, and the specs the pull request changes itself and the measured and alone ones are left out (#3536).
promise: Past the time budget written beside the map, the first shard that fits runs and the rest are named as left to `Full suite after merge`; `plan` writes the run flag, the list and what it left (#3536).
runtime: 0.3 s
also guarded by: ci-draft.test.mjs, ci-verdict.test.mjs
decision: new (#3536)
