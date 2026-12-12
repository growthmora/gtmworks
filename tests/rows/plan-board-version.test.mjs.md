file: `plan-board-version.test.mjs`
promise: A pull request that changes the Plan board contract raises the Add-on's version before it merges: one step of `check`, on a pull request only and before the verdict, fails a diff touching `addons/plan-board/contract.mjs` while `addons/plan-board/package.json`'s version is still the newest `plan-board-v*` tag's, naming the two files to raise, while a raised version, a diff that leaves the contract alone and an install with no tag yet pass; the newest tag is the highest version, a tag list it cannot read fails rather than passing blind, and the Release's pair gate stays as it is (#2892).
runtime: 1.5 s
also guarded by: release.test.mjs
decision: new
