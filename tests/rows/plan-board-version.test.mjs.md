file: `plan-board-version.test.mjs`
promise: A pull request that changes the Plan board contract raises the Add-on's version before it merges: one step of `check`, on a pull request and in a group of the merge queue (against the group's base, so a tag published while it waits is read again), before the verdict, fails a diff touching `addons/plan-board/contract.mjs` while `addons/plan-board/package.json`'s version is not past the newest `plan-board-v*` tag (that tag's, an older tag's or an untagged lower one), naming the two files to raise, while a raised version, a rollback to the contract its version's tag published, a diff that leaves the contract alone and an install with no tag yet pass; the file it watches is the one the Release pair gate compares, a tag list it cannot read fails rather than passing blind, and the Release's pair gate stays as it is (#2892).
runtime: 1.5 s
also guarded by: release.test.mjs
decision: new
